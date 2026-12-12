// Procedural audio (Web Audio API): no sound files needed. Gunshots, explosions, impacts, near misses,
// aircraft and tank engines, wind and distant artillery. Distant sounds arrive late (speed of sound) and
// lose their high frequencies, which sells the scale of the battlefield.
import { Vector3 } from 'three';
import { buildSoundBank, ImpactKind, SOUND_BANK_RATE, SoundBank, Space } from './soundbank';

export type ShotKind = 'rifle' | 'pistol' | 'smg' | 'mg' | 'atRifle' | 'aircraftGun' | 'cannon' | 'tankGun';

export interface EngineHandle {
  set(pos: Vector3, rpm: number, load: number): void;
  stop(): void;
}

const SPEED_OF_SOUND = 343;

/**
 * Voice classes of the pre-rendered one-shots, each with its own cap on voices playing at once (a crowded beach
 * fires hundreds of rounds a second: past these caps the quietest voice gives way to a louder newcomer, or the
 * newcomer is dropped and only feeds the distant-battle bed).
 */
type VoiceCat = 'gun' | 'far' | 'farMg' | 'impact' | 'crack' | 'blast' | 'blastFar' | 'naval';
/**
 * 'farMg' is the distant report of the machine guns that define a battle (emplaced MG 34s and 42s, the scripted
 * nest bursts at Omaha): a class of their own, so their fast tearing bursts are not crowded out by distant rifles.
 */
const VOICE_CAPS: Record<VoiceCat, number> = { gun: 14, far: 6, farMg: 16, impact: 8, crack: 6, blast: 8, blastFar: 4, naval: 8 };
/** Most one-shot voices at once, all classes together. */
export const MAX_VOICES = 48;
/** A voice quieter than this at the listener (after distance) is not worth its nodes. */
const INAUDIBLE = 0.003;

interface Voice {
  /** Context time it starts (later than when it was scheduled: sound takes a second to come 340 m). */
  start: number;
  /** Context time it ends. */
  end: number;
  /** Estimated level at the listener (gain over distance), the priority. */
  lvl: number;
  cat: VoiceCat;
  src: AudioBufferSourceNode;
  g: GainNode;
}

/** One gun (or a gun position) as heard: for telling a burst from single shots, and caching its occlusion. */
interface Emitter {
  t: number;
  n: number;
  occT: number;
  occ: boolean;
}

interface PlayOpts {
  send?: number;
  delay?: boolean;
  rate?: number;
  lp?: number;
  hrtf?: boolean;
  /** Voice class (default 'impact'). */
  cat?: VoiceCat;
  /** Cut the sample after this many seconds (a short fade): the rounds of a burst, not each with its full tail. */
  dur?: number;
  /** The listener's own weapon: never culled, wins every voice contest. */
  own?: boolean;
  /** Emitter whose occlusion result is reused for a moment (a machine gun's burst costs one ray, not twenty). */
  em?: Emitter;
  /** Extra start delay in seconds (a few ms of jitter so repeats never phase). */
  jitter?: number;
  /** Weight of the voice in the contest for a place (not its loudness): a key gun's report holds its place. */
  prio?: number;
}

/** Who fired a shot, as far as the mix cares. */
export interface ShotOpts {
  /** The listener's own weapon (the player's rifle, his tank's gun, the MG he mans): ducks the battle, never culled. */
  own?: boolean;
  /** A gun that defines the battle (an emplaced machine gun, a scripted nest's burst): every round of a burst is
   * heard at any range, and its voices hold their places against ordinary distant fire. */
  key?: boolean;
}

/**
 * Voice admission (exported for tests): may a voice of `cat` at level `lvl` play, given the voices playing? Returns
 * 'play', 'drop', or the index of the voice it should take the place of (the quietest of its class, or of all).
 */
export function admitVoice(voices: readonly { lvl: number; cat: string }[], cat: VoiceCat, lvl: number, caps = VOICE_CAPS, max = MAX_VOICES): 'play' | 'drop' | number {
  let nCat = 0, minCat = -1, minAll = -1;
  for (let i = 0; i < voices.length; i++) {
    const v = voices[i];
    if (v.cat === cat) {
      nCat++;
      if (minCat < 0 || v.lvl < voices[minCat].lvl) minCat = i;
    }
    if (minAll < 0 || v.lvl < voices[minAll].lvl) minAll = i;
  }
  if (nCat >= caps[cat]) return minCat >= 0 && lvl > voices[minCat].lvl * 1.25 ? minCat : 'drop';
  if (voices.length >= max) return minAll >= 0 && lvl > voices[minAll].lvl * 1.25 ? minAll : 'drop';
  return 'play';
}

/** Gain of the distant-battle bed for an activity level (sum of recent far reports, decaying over seconds). */
export function bedLevel(activity: number): number {
  // a soft ceiling: a heavy battle still swells and ebbs under the guns instead of sitting pinned at the top
  return 0.18 * Math.tanh((0.025 * Math.sqrt(Math.max(0, activity))) / 0.18);
}

let soundErrors = 0;
/** Runs a sound call so that a Web Audio error can never stop a game frame (it is logged a few times, then dropped). */
export function safeSound(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (soundErrors++ < 5) console.warn('[audio] sound call failed:', e);
  }
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private readonly listener = new Vector3();
  /** Where the listener (the camera) faces, flat or not (the soldiers' level of detail reads it). */
  readonly listenerFwd = new Vector3(0, 0, -1);
  private volume = 0.8;
  /** Time of the last loud nearby sound (birds fall silent). */
  private lastLoud = -1e9;
  private ambienceStarted = false;
  /** Low-pass on everything heard from inside a vehicle (0 = outside, 1 = closed tank). */
  private interior!: BiquadFilterNode;
  private interiorAmount = 0;
  /** Returns true when something solid stands between the listener and a sound source. */
  private occluder: ((listener: Vector3, src: Vector3) => boolean) | null = null;
  /** Pre-rendered sounds (gunshots, cracks, impacts, explosions, reverb). */
  private bank: SoundBank | null = null;
  private reverb!: ConvolverNode;
  private reverbIn!: GainNode;
  private space: Space | null = null;
  /** Milliseconds it took to render the bank (for profiling). */
  bankMs = 0;
  /** Everything not the listener's own (ducked under his own weapon). */
  private world!: GainNode;
  /** The final output after the limiter (also where a level meter listens). */
  out!: GainNode;
  /** One-shot voices playing (or scheduled to). */
  private voices: Voice[] = [];
  private readonly emitters = new Map<string, Emitter>();
  private emitterSweep = 0;
  /** Distant battle: one looped bed whose level follows how much far fire there is (instead of hundreds of far one-shots). */
  private bedGain: GainNode | null = null;
  private activity = 0;
  private activityT = 0;
  private bedSet = -1;
  private readonly lastPick = new WeakMap<object, number>();
  /** Footsteps allowed now (token bucket: a column of men on a road is not a hundred footsteps a second). */
  private stepTokens = 8;
  private stepT = 0;
  /** End times of the ramp chains running (a dozen boats grounding at once would be thousands of nodes). */
  private ramps: number[] = [];
  /** No sound at all (the hidden warm-up run of a battle while loading). */
  quiet = false;
  /** Counters for profiling: voices played, dropped (cap or inaudible), stolen. */
  readonly stats = { played: 0, dropped: 0, stolen: 0 };

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture (click) because of browser autoplay rules. */
  init(): void {
    if (this.ctx) {
      let off = false;
      try {
        off = localStorage.getItem('ww2-mute') === '1';
      } catch {
        off = false;
      }
      if (!off) void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    // The sound bank (and the reverb impulses) are rendered at 44.1 kHz, and a ConvolverNode refuses
    // a buffer whose rate differs from its context's. Most Windows devices run at 48 kHz, so ask for
    // 44.1 kHz explicitly; the browser resamples to the device.
    try {
      this.ctx = new Ctx({ sampleRate: SOUND_BANK_RATE });
    } catch {
      this.ctx = new Ctx();
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    // Development switch: localStorage 'ww2-mute' = '1' silences every tab of this origin (used while
    // automated test tabs run battles in the background).
    const muted = (): boolean => {
      try {
        return localStorage.getItem('ww2-mute') === '1';
      } catch {
        return false;
      }
    };
    // Silent whenever the game's tab is not visible (background tabs, minimised window, hidden panes).
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden || muted()) void this.ctx.suspend();
      else void this.ctx.resume();
    });
    window.setInterval(() => {
      if (this.ctx && muted() && this.ctx.state === 'running') void this.ctx.suspend();
    }, 300);
    if (document.hidden || muted()) void this.ctx.suspend();
    // Master chain: a gentle glue compressor, a fast limiter, then a soft clipper as the last safety, so a
    // beach full of guns gets louder up to a point and never hard-clips into distortion.
    const ctx = this.ctx;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20;
    glue.knee.value = 10;
    glue.ratio.value = 3;
    glue.attack.value = 0.004;
    glue.release.value = 0.25;
    const trim = ctx.createGain();
    trim.gain.value = 0.85;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.001;
    lim.release.value = 0.08;
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(1.5 * x) / Math.tanh(1.5);
    }
    clip.curve = curve;
    this.out = ctx.createGain();
    this.master.connect(glue).connect(trim).connect(lim).connect(clip).connect(this.out).connect(ctx.destination);
    this.sfx = this.ctx.createGain();
    this.world = this.ctx.createGain();
    this.interior = this.ctx.createBiquadFilter();
    this.interior.type = 'lowpass';
    this.interior.frequency.value = 20000;
    this.sfx.connect(this.interior).connect(this.master);
    this.world.connect(this.sfx);
    const t0 = performance.now();
    this.bank = buildSoundBank(this.ctx);
    this.bankMs = performance.now() - t0;
    this.reverbIn = this.ctx.createGain();
    this.reverb = this.ctx.createConvolver();
    const wet = this.ctx.createGain();
    wet.gain.value = 0.55;
    this.reverbIn.connect(this.reverb).connect(wet).connect(this.interior);
    this.setSpace('field');
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startBed();
  }

  /**
   * The distant battle: a 10 s stereo loop of far rifle shots, machine-gun bursts and the odd shell, mixed once from
   * the bank (wrapping round the end so it loops without a seam), low-passed, its level following the activity.
   */
  private startBed(): void {
    const ctx = this.ctx!, bank = this.bank!;
    const sr = ctx.sampleRate, len = Math.floor(10 * sr);
    const buf = ctx.createBuffer(2, len, sr);
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      const mix = (b: AudioBuffer, at: number, gain: number): void => {
        const src = b.getChannelData(0);
        const o = Math.floor(at * sr);
        for (let i = 0; i < src.length; i++) out[(o + i) % len] += src[i] * gain;
      };
      for (let k = 0; k < 34; k++) {
        const at = rnd() * 10, r = rnd();
        if (r < 0.5) mix(bank.gunFar.rifle[k % 2], at, 0.2 + rnd() * 0.35);
        else if (r < 0.8) {
          const n = 4 + Math.floor(rnd() * 9), gap = 0.05 + rnd() * 0.04, g = 0.12 + rnd() * 0.2;
          for (let i = 0; i < n; i++) mix(bank.gunFar.mg[i % 2], at + i * gap, g);
        } else if (r < 0.92) mix(bank.gunFar.smg[k % 2], at, 0.15 + rnd() * 0.2);
        else mix(bank.blastFar.shell[0], at, 0.25 + rnd() * 0.3);
      }
      let m = 0;
      for (let i = 0; i < len; i++) m = Math.max(m, Math.abs(out[i]));
      if (m > 0) for (let i = 0; i < len; i++) out[i] *= 0.9 / m;
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    this.bedGain = ctx.createGain();
    this.bedGain.gain.value = 0;
    lp.connect(this.bedGain).connect(this.world);
    // two plays of the loop at slightly different speeds (and, the second, with its sides swapped and out of step):
    // the 10 s and 12.2 s cycles only line up again after minutes, so no pattern repeats under the battle
    for (const [rate, offset, swap] of [[1, 0, false], [0.82, 4.3, true]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = 0.72;
      if (swap) {
        const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
        src.connect(split);
        split.connect(merge, 0, 1);
        split.connect(merge, 1, 0);
        merge.connect(g);
      } else src.connect(g);
      g.connect(lp);
      src.start(ctx.currentTime, offset);
    }
  }

  /** Far fire adds to the activity the bed follows (decays with a 4 s time constant). */
  private feed(amount: number): void {
    const now = performance.now() / 1000;
    this.activity = this.activity * Math.exp(-(now - this.activityT) / 4) + amount;
    this.activityT = now;
  }

  /** Brings the bed to the activity (called every frame with the listener). */
  private updateBed(): void {
    if (!this.ctx || !this.bedGain) return;
    const now = performance.now() / 1000;
    const a = this.activity * Math.exp(-(now - this.activityT) / 4);
    // a slow, irregular swell (two unrelated periods), so even a battle at full pitch ebbs and surges
    const g = bedLevel(a) * (0.82 + 0.18 * Math.sin(now * 0.41) * Math.sin(now * 0.157 + 1.3));
    if (Math.abs(g - this.bedSet) > 0.004) {
      this.bedSet = g;
      this.bedGain.gain.setTargetAtTime(g, this.ctx.currentTime, 0.8);
    }
  }

  /** The listener's own weapon fired: the battle around dips for a moment so his shot stays clear. */
  private duck(depth: number): void {
    const now = this.ctx!.currentTime;
    const p = this.world.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(depth, now, 0.006);
    p.setTargetAtTime(1, now + 0.09, 0.22);
  }

  /** Drops the voices that have ended. */
  private prune(now: number): void {
    const v = this.voices;
    let j = 0;
    for (let i = 0; i < v.length; i++) if (v[i].end > now) v[j++] = v[i];
    v.length = j;
  }

  /** A gun or position heard from about here (4 m cells) firing `kind`. */
  private emitter(kind: string, pos: Vector3): Emitter {
    const key = `${kind}:${Math.round(pos.x / 4)}:${Math.round(pos.y / 4)}:${Math.round(pos.z / 4)}`;
    let e = this.emitters.get(key);
    if (!e) {
      e = { t: -1e9, n: 0, occT: -1e9, occ: false };
      this.emitters.set(key, e);
    }
    return e;
  }

  /** Reverberation of the surroundings (open field, forest, town, inside a building). */
  setSpace(space: Space): void {
    if (!this.ctx || !this.bank || this.space === space) return;
    this.space = space;
    try {
      this.reverb.buffer = this.bank.space[space];
    } catch (e) {
      // Only if the browser ignored the 44.1 kHz request: play dry rather than break the game.
      console.warn('Reverb disabled:', e);
    }
  }

  /**
   * Plays a bank sample at a position: speed-of-sound delay, distance low-pass, occlusion, panning, and a
   * send into the reverb that grows with distance (far sounds are mostly reflections).
   */
  /** Where the listener (camera) is. */
  get listenerPos(): Vector3 {
    return this.listener;
  }

  private play(buf: AudioBuffer, pos: Vector3, gain: number, ref: number, opts: PlayOpts = {}): boolean {
    const ctx = this.ctx!;
    if (!Number.isFinite(gain) || gain <= 0) return false;
    const dist = pos.distanceTo(this.listener);
    // level at the listener (the panner's inverse law), the voice's priority; the listener's own gun always wins
    const heard = gain * Math.min(1, ref / Math.max(ref, dist));
    const lvl = heard * (opts.own ? 8 : opts.prio ?? 1);
    if (heard < INAUDIBLE) {
      this.stats.dropped++;
      return false;
    }
    const now = ctx.currentTime;
    this.prune(now);
    const cat = opts.cat ?? 'impact';
    const t = this.at(now + (opts.delay === false ? 0 : Math.min(3, dist / SPEED_OF_SOUND)) + 0.005 + (opts.jitter ?? 0));
    const rate = opts.rate ?? 1;
    const full = buf.duration / rate;
    // the contest is with the voices sounding when this one starts (a report still on its way from a far gun does not
    // take a near one's place, nor the other way round)
    const rivals = this.voices.filter((v) => v.start <= t + 0.02 && v.end > t);
    const a = admitVoice(rivals, cat, lvl);
    if (a === 'drop') {
      this.stats.dropped++;
      return false;
    }
    if (typeof a === 'number') {
      const v = rivals[a];
      this.voices.splice(this.voices.indexOf(v), 1);
      this.stats.stolen++;
      try {
        v.g.gain.cancelScheduledValues(now);
        if (v.start > now) v.src.stop(now); // not started yet: it never sounds
        else {
          v.g.gain.setTargetAtTime(0, now, 0.008);
          v.src.stop(now + 0.05);
        }
      } catch {
        // already stopped
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    let f = opts.lp ?? Math.max(700, 18000 / (1 + dist / 150));
    const g = ctx.createGain();
    let level = gain;
    if (this.occluder && dist > 3 && dist < 700) {
      // one ray per emitter per 0.3 s (a machine gun's burst, a mortar pit), one per sound otherwise
      const em = opts.em;
      let occ: boolean;
      if (em && now - em.occT < 0.3) occ = em.occ;
      else {
        occ = this.occluder(this.listener, pos);
        if (em) {
          em.occT = now;
          em.occ = occ;
        }
      }
      if (occ) {
        f = Math.max(300, f * 0.2);
        level *= 0.5;
      }
    }
    lp.frequency.value = f;
    let end = t + full;
    if (opts.dur && opts.dur < full) {
      end = t + opts.dur;
      g.gain.setValueAtTime(level, t);
      g.gain.setValueAtTime(level, Math.max(t, end - 0.03));
      g.gain.linearRampToValueAtTime(0.0001, end);
    } else g.gain.value = level;
    const p = this.panner(pos, ref);
    if (opts.hrtf) p.panningModel = 'HRTF';
    src.connect(lp).connect(g).connect(p).connect(opts.own ? this.sfx : this.world);
    const send = ctx.createGain();
    send.gain.value = (opts.send ?? 0.25) * Math.min(1, 0.35 + dist / 300);
    g.connect(send).connect(this.reverbIn);
    src.start(t);
    if (opts.dur) src.stop(end + 0.01);
    this.voices.push({ start: t, end, lvl, cat, src, g });
    this.stats.played++;
    return true;
  }

  /** Voices playing now (profiling). */
  get voiceCount(): number {
    if (!this.ctx) return 0;
    const now = this.ctx.currentTime;
    this.prune(now);
    let n = 0;
    for (const v of this.voices) if (v.start <= now) n++;
    return n;
  }

  /** A variation at random, never the one played last from this list (one sample twice in a row sounds canned). */
  private pick<T>(list: T[]): T {
    if (list.length < 2) return list[0];
    const last = this.lastPick.get(list) ?? -1;
    let i = Math.floor(Math.random() * (list.length - 1));
    if (i >= last && last >= 0) i++;
    this.lastPick.set(list, i);
    return list[i];
  }

  /** A bullet passing the listener: supersonic crack (above about 343 m/s) and a whiz when very close or slow. */
  bulletPass(point: Vector3, miss: number, speed: number): void {
    if (!this.ctx || !this.bank) return;
    if (speed > 360 && miss < 12) this.play(this.pick(this.bank.crack), point, Math.min(1.2, 1.1 / (0.6 + miss * 0.35)), 1, { delay: false, send: 0.15, rate: 0.95 + Math.random() * 0.1, lp: 20000, hrtf: true, cat: 'crack' });
    if (miss < 1.8 || speed < 360) this.play(this.pick(this.bank.whiz), point, Math.min(0.6, 0.5 / (0.4 + miss)), 1, { delay: false, send: 0.05, rate: 0.85 + Math.random() * 0.3, lp: 20000, hrtf: true, cat: 'crack' });
  }

  /** Bullet striking a surface: a sound per material. */
  impactOn(pos: Vector3, material: ImpactKind): void {
    if (!this.ctx || !this.bank || pos.distanceTo(this.listener) > 120) return;
    this.play(this.pick(this.bank.impact[material]), pos, material === 'metal' ? 0.5 : 0.7, 1.5, { send: 0.12, rate: 0.9 + Math.random() * 0.2, cat: 'impact' });
  }

  ricochet(pos: Vector3): void {
    if (!this.ctx || !this.bank || pos.distanceTo(this.listener) > 150) return;
    this.play(this.pick(this.bank.ricochet), pos, 0.6, 2, { send: 0.2, rate: 0.85 + Math.random() * 0.3, cat: 'impact' });
  }

  /** Battle sets this so shots and explosions behind walls and hills sound muffled. */
  setOccluder(fn: ((listener: Vector3, src: Vector3) => boolean) | null): void {
    this.occluder = fn;
  }

  /** Muffling inside a vehicle: 0 outside, about 0.3 in an open cockpit, 0.8 inside a tank. */
  setInterior(amount: number): void {
    if (!this.ctx || Math.abs(amount - this.interiorAmount) < 0.01) return;
    this.interiorAmount = amount;
    this.interior.frequency.setTargetAtTime(20000 * Math.pow(0.06, amount), this.ctx.currentTime, 0.15);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  setListener(pos: Vector3, forward: Vector3): void {
    if (!Number.isFinite(pos.x + pos.y + pos.z + forward.x + forward.y + forward.z)) return;
    this.listener.copy(pos);
    this.listenerFwd.copy(forward);
    if (!this.ctx) return;
    this.updateBed();
    // forget guns not heard for a few seconds
    const now = this.ctx.currentTime;
    if (now - this.emitterSweep > 2) {
      this.emitterSweep = now;
      for (const [k, e] of this.emitters) if (now - e.t > 3 && now - e.occT > 3) this.emitters.delete(k);
    }
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  private panner(pos: Vector3, ref = 4): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = 1;
    p.maxDistance = 20000;
    // a non-finite AudioParam value throws; a sound from a broken position plays at the origin instead
    p.positionX.value = Number.isFinite(pos.x) ? pos.x : 0;
    p.positionY.value = Number.isFinite(pos.y) ? pos.y : 0;
    p.positionZ.value = Number.isFinite(pos.z) ? pos.z : 0;
    return p;
  }

  /** A schedule time that Web Audio accepts: finite and never before the context's current time (a young or
   *  suspended context, or a time computed backwards from a delayed start, would otherwise throw). */
  private at(t: number): number {
    const now = this.ctx ? this.ctx.currentTime : 0;
    return Number.isFinite(t) ? Math.max(now, t) : now;
  }

  private noiseSource(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  /** Envelope-shaped noise burst through a filter. */
  private burst(out: AudioNode, t: number, type: BiquadFilterType, freq: number, q: number, gain: number, attack: number, decay: number): void {
    const ctx = this.ctx!;
    t = this.at(t);
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    src.stop(t + attack + decay + 0.05);
  }

  private thump(out: AudioNode, t: number, f0: number, f1: number, gain: number, decay: number): void {
    const ctx = this.ctx!;
    t = this.at(t);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  /** Distance-shaped output chain: panner + low-pass that darkens with range. Returns [input, startTime]. */
  private chain(pos: Vector3, ref: number): [AudioNode, number] {
    const ctx = this.ctx!;
    const dist = pos.distanceTo(this.listener);
    const delay = Math.min(3, dist / SPEED_OF_SOUND);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    let freq = Math.max(500, 16000 / (1 + dist / 120));
    const p = this.panner(pos, ref);
    // Occlusion: a wall or a hill in between takes the edge off and lowers the level.
    if (this.occluder && dist > 3 && dist < 700 && this.occluder(this.listener, pos)) {
      freq = Math.max(280, freq * 0.22);
      const g = ctx.createGain();
      g.gain.value = 0.55;
      lp.connect(g).connect(p).connect(this.world);
    } else lp.connect(p).connect(dist < 2.5 ? this.sfx : this.world);
    lp.frequency.value = freq;
    return [lp, ctx.currentTime + delay + 0.005];
  }

  /** One footstep: the sound depends on the ground (grass, road, sand, wood, mud). */
  footstep(surface: string, pos: Vector3, gain: number): void {
    if (!this.ctx) return;
    const d = pos.distanceTo(this.listener);
    if (d > 35) return;
    if (d > 2.5) {
      const now = this.ctx.currentTime;
      this.stepTokens = Math.min(8, this.stepTokens + (now - this.stepT) * 24);
      this.stepT = now;
      if (this.stepTokens < 1) return;
      this.stepTokens--;
    }
    const [out, t] = this.chain(pos, 1.2);
    const g = gain * (0.85 + Math.random() * 0.3);
    if (surface === 'road' || surface === 'concrete') {
      this.burst(out, t, 'bandpass', 2400 + Math.random() * 600, 2.5, 0.22 * g, 0.001, 0.045);
      this.thump(out, t, 160, 80, 0.12 * g, 0.05);
    } else if (surface === 'wood') {
      this.thump(out, t, 120, 60, 0.3 * g, 0.09);
      this.burst(out, t, 'bandpass', 900, 2, 0.12 * g, 0.002, 0.06);
    } else if (surface === 'sand') {
      this.burst(out, t, 'highpass', 2500, 0.5, 0.12 * g, 0.01, 0.14);
    } else if (surface === 'mud') {
      this.burst(out, t, 'lowpass', 600, 1.5, 0.25 * g, 0.01, 0.16);
      this.thump(out, t, 90, 50, 0.15 * g, 0.08);
    } else {
      // grass, fields, forest floor
      this.burst(out, t, 'bandpass', 1500 + Math.random() * 800, 0.8, 0.14 * g, 0.004, 0.1);
      this.burst(out, t + 0.03, 'highpass', 4000, 0.5, 0.05 * g, 0.004, 0.06);
    }
  }

  /** Field radio: a crackle and a short tone before a message. */
  radio(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(this.master, t, 'bandpass', 1800, 2.5, 0.12, 0.003, 0.18);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 1150;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.13);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
    o.connect(g).connect(this.master);
    o.start(t + 0.12);
    o.stop(t + 0.25);
  }

  shot(kind: ShotKind, pos: Vector3, who: ShotOpts = {}): void {
    if (!this.ctx) return;
    const dist = pos.distanceTo(this.listener);
    if (dist > 4000) return;
    if (this.bank) {
      // Close report (crack, blast, thump) fading into the distant rumble with range.
      const big = kind === 'tankGun' || kind === 'cannon' || kind === 'atRifle';
      const near = Math.max(0, Math.min(1, 1 - (dist - 40) / (big ? 900 : 450)));
      const far = Math.max(0, Math.min(1, (dist - 60) / 300));
      const loud = big ? 1.6 : kind === 'pistol' || kind === 'smg' ? 0.8 : 1.1;
      // who fired is told by the caller (not by distance: the third-person and chase cameras sit metres behind the
      // player's own gun, and an AI rifleman packed beside him in a landing craft is not him)
      const own = who.own === true;
      const key = !own && who.key === true;
      if (dist < 400) this.lastLoud = performance.now();
      // the rounds of one gun's burst: each report cut short (a fast tearing burst, not a smear of overlapping
      // tails), the last of every few left to ring; far off only every third round is a voice of its own
      const em = this.emitter(kind, pos);
      const now = this.ctx.currentTime;
      const gap = now - em.t;
      const rapid = gap < 0.14;
      em.n = rapid ? em.n + 1 : 0;
      em.t = now;
      if (dist > 180) this.feed(loud * far * (big ? 2 : 1));
      if (own) this.duck(big ? 0.45 : 0.62);
      if (rapid && !own && !key && dist > 200 && em.n % 3 !== 0) return;
      const dur = rapid && em.n % 4 !== 0 ? Math.min(0.16, Math.max(0.045, gap * 1.5)) : undefined;
      const rate = (rapid ? 0.97 : 0.94) + Math.random() * 0.12;
      const jitter = own ? 0 : Math.random() * 0.006;
      const prio = key ? 3 : 1;
      // a key gun's cut-short rounds far off are one voice each (the distant report carries them), so a nest's whole
      // burst fits in the voices a single smeared layer would take
      const nearLayer = near > 0.01 && !(key && dur !== undefined && dist > 150);
      if (nearLayer) this.play(this.pick(this.bank.gun[kind]), pos, loud * near, big ? 12 : 6, { send: 0.3, rate, cat: 'gun', own, em, dur, jitter, prio });
      // a key gun's distant rounds stay short (each one a crack of its own, a few voices per gun, not a smear)
      // (a little quieter each: with every round heard, a beach of nests sums several times louder than before)
      const farDur = key ? (rapid ? Math.min(0.12, Math.max(0.05, gap * 1.3)) : 0.6) : dur && dur * 3;
      if (far > 0.01) this.play(this.pick(this.bank.gunFar[kind]), pos, loud * far * (key ? 0.5 : 1), big ? 60 : 30, { send: 0.6, rate, lp: big ? 900 : 1400, cat: key ? 'farMg' : 'far', em, jitter: jitter + Math.random() * 0.02, dur: farDur, prio });
      return;
    }
    const [out, t] = this.chain(pos, kind === 'pistol' || kind === 'smg' ? 3 : 6);
    switch (kind) {
      case 'pistol':
      case 'smg':
        this.burst(out, t, 'bandpass', 2200, 0.8, 0.9, 0.002, 0.09);
        this.thump(out, t, 160, 60, 0.6, 0.08);
        this.burst(out, t + 0.02, 'lowpass', 900, 0.7, 0.25, 0.01, 0.25);
        break;
      case 'rifle':
      case 'atRifle':
        this.burst(out, t, 'bandpass', 2600, 0.6, 1.2, 0.001, 0.07);
        this.thump(out, t, 140, 45, 0.9, 0.16);
        this.burst(out, t + 0.03, 'lowpass', 700, 0.6, 0.45, 0.02, kind === 'atRifle' ? 0.9 : 0.6);
        break;
      case 'mg':
      case 'aircraftGun':
        this.burst(out, t, 'bandpass', 2000, 0.7, 0.8, 0.001, 0.05);
        this.thump(out, t, 120, 50, 0.6, 0.07);
        break;
      case 'cannon':
        this.burst(out, t, 'bandpass', 1400, 0.7, 1.0, 0.001, 0.08);
        this.thump(out, t, 110, 40, 0.9, 0.12);
        break;
      case 'tankGun':
        this.burst(out, t, 'lowpass', 2500, 0.5, 1.4, 0.002, 0.25);
        this.thump(out, t, 90, 28, 1.4, 0.45);
        this.burst(out, t + 0.05, 'lowpass', 400, 0.5, 0.6, 0.05, 1.4);
        break;
    }
  }

  /**
   * A rocket or a Panzerfaust leaving the tube: a short hard bang of the propellant with the rush of the backblast
   * (a deeper, longer whoosh for the bazooka's rocket motor burning out in the tube).
   */
  rocketLaunch(pos: Vector3, panzerfaust: boolean): void {
    if (!this.ctx) return;
    const [out, t] = this.chain(pos, 8);
    this.burst(out, t, 'bandpass', panzerfaust ? 1600 : 1200, 0.6, 1.1, 0.002, 0.10);
    this.thump(out, t, 110, 38, 1.1, 0.25);
    this.burst(out, t + 0.01, 'lowpass', panzerfaust ? 900 : 1500, 0.5, 0.7, 0.04, panzerfaust ? 0.6 : 0.9);
    if (!panzerfaust) this.burst(out, t + 0.05, 'highpass', 2500, 0.5, 0.25, 0.05, 0.5);
  }

  /** The M1 rifle's empty en-bloc clip flying out: the bright ringing "ping" of sprung steel. */
  clipPing(pos: Vector3): void {
    if (!this.ctx) return;
    const [out, t] = this.chain(pos, 2);
    const ctx = this.ctx;
    const at = this.at(t + 0.02);
    for (const [f, g, d] of [[3150, 0.16, 0.55], [4720, 0.09, 0.35], [6980, 0.05, 0.22]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f * 0.985, at + d);
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(0.0001, at);
      gn.gain.exponentialRampToValueAtTime(g, at + 0.003);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + d);
      o.connect(gn).connect(out);
      o.start(at);
      o.stop(at + d + 0.05);
    }
    this.burst(out, t + 0.02, 'highpass', 5000, 0.8, 0.12, 0.001, 0.02);
  }

  /**
   * A warship's gun (a battleship's 14-inch turret, a destroyer's 5-inch mount) heard from the beach kilometres off:
   * a deep, long boom rolling in after the flash (the far tank-gun report slowed down, under a far heavy burst).
   */
  navalGun(pos: Vector3, big: boolean): void {
    if (!this.ctx || !this.bank) return;
    const dist = pos.distanceTo(this.listener);
    this.feed(big ? 6 : 3);
    const rate = (big ? 0.55 : 0.78) + Math.random() * 0.08;
    const ref = big ? 420 : 220;
    this.play(this.pick(this.bank.gunFar.tankGun), pos, big ? 2.4 : 1.6, ref, { send: 0.8, rate, lp: big ? 500 : 800, cat: 'naval', jitter: Math.random() * 0.03, prio: 2 });
    if (big || dist < 1200) this.play(this.bank.blastFar.heavy[0], pos, big ? 1.1 : 0.6, ref, { send: 0.8, rate: rate * 1.1, lp: 400, cat: 'naval', jitter: 0.02, prio: 2 });
  }

  /**
   * A landing craft's ramp going down: the winch brake lets go and the cable and chain run out over the sheaves (a
   * rattle of steel links that speeds up as the ramp falls), then the steel ramp slams down into the surf.
   */
  rampChain(pos: Vector3, seconds: number): void {
    if (!this.ctx || pos.distanceTo(this.listener) > 300) return;
    // at most three ramps rattling at once (a wave of boats grounds together: each chain is dozens of bursts)
    const now = this.ctx.currentTime;
    this.ramps = this.ramps.filter((e) => e > now);
    if (this.ramps.length >= 3) return;
    this.ramps.push(now + seconds + 1);
    const [out, t] = this.chain(pos, 6);
    // the pawl and the first links, slowly, then faster and faster
    let at = 0;
    for (let i = 0; at < seconds - 0.1; i++) {
      const gap = Math.max(0.035, 0.16 * (1 - at / seconds) ** 1.6);
      this.burst(out, t + at, 'bandpass', 2200 + Math.random() * 2600, 9, 0.11 + Math.random() * 0.08, 0.001, 0.035);
      if (i % 3 === 0) this.burst(out, t + at + 0.01, 'bandpass', 900 + Math.random() * 500, 6, 0.06, 0.002, 0.06);
      at += gap * (0.8 + Math.random() * 0.4);
    }
    // the ramp hits the water and the sand: a heavy steel clang, a thump and the splash
    this.thump(out, t + seconds, 75, 30, 1.1, 0.5);
    this.burst(out, t + seconds, 'bandpass', 520, 3, 0.7, 0.002, 0.45);
    this.burst(out, t + seconds + 0.004, 'bandpass', 1450, 8, 0.35, 0.002, 0.7);
    this.burst(out, t + seconds + 0.03, 'lowpass', 1400, 0.6, 0.45, 0.02, 0.6);
  }

  explosion(pos: Vector3, kg: number): void {
    if (!this.ctx) return;
    if (this.bank) {
      const kind = kg < 2 ? 'grenade' : kg < 12 ? 'shell' : kg < 45 ? 'heavy' : 'bomb';
      const dist = pos.distanceTo(this.listener);
      const near = Math.max(0, Math.min(1, 1 - (dist - 60) / (500 + kg * 20)));
      const far = Math.max(0, Math.min(1, (dist - 80) / 400));
      const loud = { grenade: 1.2, shell: 1.5, heavy: 1.8, bomb: 2.2 }[kind];
      const ref = { grenade: 10, shell: 18, heavy: 28, bomb: 45 }[kind];
      if (dist < 1500) this.lastLoud = performance.now();
      if (dist > 250) this.feed(loud * 1.5);
      if (near > 0.01) this.play(this.pick(this.bank.blast[kind]), pos, loud * near, ref, { send: 0.45, rate: 0.95 + Math.random() * 0.1, cat: 'blast' });
      if (far > 0.01) this.play(this.bank.blastFar[kind][0], pos, loud * far * 1.2, ref * 4, { send: 0.7, lp: 700, rate: 0.9 + Math.random() * 0.2, cat: 'blastFar', jitter: Math.random() * 0.03 });
      return;
    }
    const size = Math.min(2.2, 0.6 + Math.cbrt(kg) * 0.5);
    const [out, t] = this.chain(pos, 10 * size);
    this.burst(out, t, 'lowpass', 1800, 0.5, 1.5 * size, 0.003, 0.35 * size);
    this.thump(out, t, 70, 22, 1.6 * size, 0.9 * size);
    this.burst(out, t + 0.04, 'lowpass', 300, 0.5, 0.8 * size, 0.08, 2.2 * size);
  }

  impact(pos: Vector3, hard: boolean): void {
    if (!this.ctx || pos.distanceTo(this.listener) > 80) return;
    const [out, t] = this.chain(pos, 1.5);
    this.burst(out, t, 'bandpass', hard ? 3500 : 900, hard ? 3 : 1, hard ? 0.4 : 0.3, 0.001, hard ? 0.05 : 0.1);
  }

  /** Supersonic crack + whiz of a bullet passing close to the listener. */
  nearMiss(pos: Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const p = this.panner(pos, 1.5);
    p.connect(this.sfx);
    this.burst(p, t, 'highpass', 4000, 0.7, 0.9, 0.001, 0.03);
    this.burst(p, t + 0.01, 'bandpass', 1800, 4, 0.25, 0.01, 0.12);
  }

  hitMarker(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t, 'bandpass', 5000, 6, 0.08, 0.001, 0.04);
  }

  /** Hit marker for a round that only struck armour: a short metallic clink, lower than the flesh-hit tick. */
  armourHit(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t, 'bandpass', 2600, 14, 0.09, 0.001, 0.07);
    this.burst(this.sfx, t + 0.004, 'bandpass', 4100, 18, 0.05, 0.001, 0.05);
  }

  click(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t, 'bandpass', 3000, 4, 0.15, 0.001, 0.03);
  }

  boltCycle(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(this.sfx, t + 0.05, 'bandpass', 2400, 5, 0.12, 0.002, 0.04);
    this.burst(this.sfx, t + 0.35, 'bandpass', 1800, 5, 0.12, 0.002, 0.05);
  }

  /** Starter whine, then the engine coughs and catches. */
  engineStart(pos: Vector3): void {
    // A suspended context has currentTime 0: scheduling there would throw (negative times) and the
    // sound would be inaudible anyway.
    if (!this.ctx || this.ctx.state !== 'running') return;
    const [out, tc] = this.chain(pos, 8);
    const ctx = this.ctx;
    const t = this.at(tc);
    // the cranking starts up to 2.5 s before the catch, but never before now
    const t0 = this.at(t - 2.5);
    const t1 = Math.max(t0 + 0.01, t - 1.5);
    const t2 = Math.max(t1 + 0.01, t - 0.3);
    const t3 = Math.max(t2 + 0.01, t + 0.2);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(60, t0);
    o.frequency.linearRampToValueAtTime(380, t2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.12, t1);
    g.gain.exponentialRampToValueAtTime(0.0001, t3);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t3 + 0.1);
    for (let i = 0; i < 4; i++) this.thump(out, t + i * 0.18 + Math.random() * 0.05, 90, 40, 0.5, 0.12);
    this.burst(out, t, 'lowpass', 800, 0.7, 0.4, 0.01, 0.4);
  }

  /** Continuous engine sound. Radial and inline aero engines, or a tank engine with track clatter. */
  engine(kind: 'radial' | 'inline' | 'tank'): EngineHandle | null {
    if (!this.ctx) return null;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const p = this.panner(new Vector3(), kind === 'tank' ? 6 : 12);
    out.connect(p).connect(this.sfx);
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const am = ctx.createGain();
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = kind === 'radial' ? 0.35 : 0.2;
    lfo.connect(lfoGain).connect(am.gain);
    am.gain.value = 0.6;
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(am).connect(out);
    const n = this.noiseSource();
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = kind === 'tank' ? 300 : 900;
    nf.Q.value = 0.6;
    const ng = ctx.createGain();
    ng.gain.value = kind === 'tank' ? 0.35 : 0.25;
    n.connect(nf).connect(ng).connect(out);
    o1.start();
    o2.start();
    lfo.start();
    n.start();
    let stopped = false;
    return {
      set: (pos: Vector3, rpm: number, load: number) => safeSound(() => {
        if (stopped || !Number.isFinite(pos.x + pos.y + pos.z + rpm + load)) return;
        const now = ctx.currentTime;
        p.positionX.setTargetAtTime(pos.x, now, 0.03);
        p.positionY.setTargetAtTime(pos.y, now, 0.03);
        p.positionZ.setTargetAtTime(pos.z, now, 0.03);
        const base = kind === 'tank' ? 28 + 55 * rpm : kind === 'radial' ? 38 + 70 * rpm : 50 + 95 * rpm;
        o1.frequency.setTargetAtTime(base, now, 0.08);
        o2.frequency.setTargetAtTime(base * 0.5, now, 0.08);
        lfo.frequency.setTargetAtTime(base / (kind === 'radial' ? 4.5 : 3), now, 0.08);
        lp.frequency.setTargetAtTime(300 + 1400 * load, now, 0.1);
        nf.frequency.setTargetAtTime((kind === 'tank' ? 200 : 600) + 900 * rpm, now, 0.1);
        out.gain.setTargetAtTime(0.12 + 0.3 * load, now, 0.1);
      }),
      stop: () => safeSound(() => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.15);
        for (const s of [o1, o2, lfo, n]) s.stop(now + 0.8);
      }),
    };
  }

  /**
   * The Ju 87's dive siren (a small wind-driven propeller siren on each undercarriage leg): a rising howl.
   * set(pos, speed 0..1, gain 0..1): the pitch climbs with the airspeed.
   */
  siren(): EngineHandle | null {
    if (!this.ctx) return null;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const p = this.panner(new Vector3(), 60);
    out.connect(p).connect(this.sfx);
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.5;
    const wob = ctx.createOscillator();
    wob.frequency.value = 7;
    const wobGain = ctx.createGain();
    wobGain.gain.value = 9;
    wob.connect(wobGain);
    wobGain.connect(o1.frequency);
    wobGain.connect(o2.frequency);
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;
    o1.connect(bp);
    o2.connect(g2).connect(bp);
    bp.connect(out);
    o1.start();
    o2.start();
    wob.start();
    let stopped = false;
    return {
      set: (pos: Vector3, speed: number, gain: number) => safeSound(() => {
        if (stopped || !Number.isFinite(pos.x + pos.y + pos.z + speed + gain)) return;
        const now = ctx.currentTime;
        p.positionX.setTargetAtTime(pos.x, now, 0.03);
        p.positionY.setTargetAtTime(pos.y, now, 0.03);
        p.positionZ.setTargetAtTime(pos.z, now, 0.03);
        const f = 380 + 720 * Math.max(0, Math.min(1, speed));
        o1.frequency.setTargetAtTime(f, now, 0.4);
        o2.frequency.setTargetAtTime(f * 1.5, now, 0.4);
        bp.frequency.setTargetAtTime(f * 1.2, now, 0.4);
        out.gain.setTargetAtTime(0.25 * gain * (0.3 + 0.7 * speed), now, 0.5);
      }),
      stop: () => safeSound(() => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.6);
        for (const s of [o1, o2, wob]) s.stop(now + 3);
      }),
    };
  }

  private rainGain: GainNode | null = null;

  /** Steady rain (0 = none, 1 = heavy): filtered noise, louder in the open than under a roof. */
  setRain(level: number): void {
    if (!this.ctx) return;
    if (!this.rainGain && level > 0) {
      const ctx = this.ctx;
      const n = this.noiseSource();
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7000;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      n.connect(hp).connect(lp).connect(this.rainGain).connect(this.master);
      n.start();
    }
    if (this.rainGain && this.ctx) this.rainGain.gain.setTargetAtTime(0.07 * level, this.ctx.currentTime, 1.5);
  }

  /** Wind bed and occasional distant artillery rumbles. */
  startAmbience(intensity = 1): void {
    if (!this.ctx || this.ambienceStarted) return;
    this.ambienceStarted = true;
    const ctx = this.ctx;
    const n = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.value = 0.05 * intensity;
    n.connect(f).connect(g).connect(this.master);
    n.start();
    // Wind: noise through a slowly wandering band-pass, with gusts.
    const wind = this.noiseSource();
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 500;
    wf.Q.value = 0.5;
    const wg = ctx.createGain();
    wg.gain.value = 0.02 * intensity;
    wind.connect(wf).connect(wg).connect(this.master);
    wind.start();
    const gust = (): void => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      wg.gain.setTargetAtTime((0.012 + Math.random() * 0.035) * intensity, t, 1.5);
      wf.frequency.setTargetAtTime(300 + Math.random() * 700, t, 2);
      window.setTimeout(gust, 2500 + Math.random() * 4000);
    };
    gust();
    // Birds sing while nothing has been fired nearby for a while.
    const bird = (): void => {
      if (!this.ctx) return;
      if (performance.now() - this.lastLoud > 20000) {
        const t = ctx.currentTime;
        const base = 2600 + Math.random() * 1800;
        const notes = 2 + Math.floor(Math.random() * 5);
        const pos = new Vector3(this.listener.x + (Math.random() - 0.5) * 60, this.listener.y + 8, this.listener.z + (Math.random() - 0.5) * 60);
        const p = this.panner(pos, 6);
        p.connect(this.sfx);
        for (let i = 0; i < notes; i++) {
          const o = ctx.createOscillator();
          o.type = 'sine';
          const t0 = t + i * (0.09 + Math.random() * 0.08);
          o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t0);
          o.frequency.exponentialRampToValueAtTime(base * (0.75 + Math.random() * 0.5), t0 + 0.07);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
          o.connect(g).connect(p);
          o.start(t0);
          o.stop(t0 + 0.1);
        }
      }
      window.setTimeout(bird, 1500 + Math.random() * 5000);
    };
    window.setTimeout(bird, 2000);
    const rumble = (): void => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      const far = new Vector3(this.listener.x + (Math.random() - 0.5) * 6000, 0, this.listener.z + (Math.random() - 0.5) * 6000);
      const [out] = this.chain(far, 400);
      this.thump(out, t, 50, 20, 1.5, 1.6);
      this.burst(out, t, 'lowpass', 200, 0.5, 0.8, 0.05, 2.5);
      window.setTimeout(rumble, 4000 + Math.random() * 14000);
    };
    window.setTimeout(rumble, 3000);
  }
}

export const audio = new AudioSystem();

// Every sound call is made from inside the game's frame (shots, impacts, engines, footsteps). A Web Audio
// exception (a schedule time the context rejects, a non-finite value) must cost at most that one sound, never the
// frame: the public sound methods are wrapped so they can not throw into their callers, whichever file calls them.
const GUARDED = ['bulletPass', 'impactOn', 'ricochet', 'setInterior', 'setListener', 'footstep', 'radio', 'shot', 'explosion',
  'impact', 'nearMiss', 'hitMarker', 'click', 'boltCycle', 'engineStart', 'setRain', 'startAmbience', 'navalGun', 'rampChain',
  'rocketLaunch', 'clipPing', 'armourHit'] as const;
/** Sounds of the battle itself: silent while the battle runs hidden during loading (audio.quiet). */
const BATTLE_SOUNDS = new Set<string>(['bulletPass', 'impactOn', 'ricochet', 'footstep', 'radio', 'shot', 'explosion', 'impact',
  'nearMiss', 'hitMarker', 'engineStart', 'navalGun', 'rampChain', 'rocketLaunch', 'clipPing', 'armourHit']);
for (const name of GUARDED) {
  const f = (audio[name] as (...a: unknown[]) => void).bind(audio);
  const battle = BATTLE_SOUNDS.has(name);
  (audio as unknown as Record<string, (...a: unknown[]) => void>)[name] = (...a: unknown[]) => {
    if (battle && audio.quiet) return;
    safeSound(() => f(...a));
  };
}
{
  const f = audio.engine.bind(audio);
  audio.engine = (kind) => {
    try {
      return f(kind);
    } catch (e) {
      safeSound(() => { throw e; });
      return null;
    }
  };
}
