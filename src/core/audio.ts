// Procedural audio (Web Audio API): no sound files needed. Gunshots, explosions, impacts, near misses,
// aircraft and tank engines, wind and distant artillery. Distant sounds arrive late (speed of sound) and
// lose their high frequencies, which sells the scale of the battlefield.
import { Vector3 } from 'three';

export type ShotKind = 'rifle' | 'pistol' | 'smg' | 'mg' | 'atRifle' | 'aircraftGun' | 'cannon' | 'tankGun';

export interface EngineHandle {
  set(pos: Vector3, rpm: number, load: number): void;
  stop(): void;
}

const SPEED_OF_SOUND = 343;

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private readonly listener = new Vector3();
  private volume = 0.8;
  private ambienceStarted = false;
  /** Low-pass on everything heard from inside a vehicle (0 = outside, 1 = closed tank). */
  private interior!: BiquadFilterNode;
  private interiorAmount = 0;
  /** Returns true when something solid stands between the listener and a sound source. */
  private occluder: ((listener: Vector3, src: Vector3) => boolean) | null = null;

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture (click) because of browser autoplay rules. */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.interior = this.ctx.createBiquadFilter();
    this.interior.type = 'lowpass';
    this.interior.frequency.value = 20000;
    this.sfx.connect(this.interior).connect(this.master);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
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
    this.listener.copy(pos);
    if (!this.ctx) return;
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
    p.positionX.value = pos.x;
    p.positionY.value = pos.y;
    p.positionZ.value = pos.z;
    return p;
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
      lp.connect(g).connect(p).connect(this.sfx);
    } else lp.connect(p).connect(this.sfx);
    lp.frequency.value = freq;
    return [lp, ctx.currentTime + delay + 0.005];
  }

  /** One footstep: the sound depends on the ground (grass, road, sand, wood, mud). */
  footstep(surface: string, pos: Vector3, gain: number): void {
    if (!this.ctx || pos.distanceTo(this.listener) > 35) return;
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

  shot(kind: ShotKind, pos: Vector3): void {
    if (!this.ctx) return;
    const dist = pos.distanceTo(this.listener);
    if (dist > 4000) return;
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

  explosion(pos: Vector3, kg: number): void {
    if (!this.ctx) return;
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
    if (!this.ctx) return;
    const [out, t] = this.chain(pos, 8);
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(60, t - 2.5);
    o.frequency.linearRampToValueAtTime(380, t - 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, Math.max(ctx.currentTime, t - 2.5));
    g.gain.exponentialRampToValueAtTime(0.12, t - 1.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(out);
    o.start(Math.max(ctx.currentTime, t - 2.5));
    o.stop(t + 0.3);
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
      set: (pos: Vector3, rpm: number, load: number) => {
        if (stopped) return;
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
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.15);
        for (const s of [o1, o2, lfo, n]) s.stop(now + 0.8);
      },
    };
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
