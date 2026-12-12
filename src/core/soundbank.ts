// Synthesised sound bank, rendered sample by sample once at start-up (no audio files).
// Gunshots are built from the parts a real report has: the supersonic crack (an N-shaped pressure
// wave), the muzzle blast (a broadband burst), the low "chest" thump of the propellant gas, mechanical
// noise and a rumbling tail; distant versions lose the crack and the highs and gain a long rumble.
// Explosions scale those layers with size and add debris and falling earth. Impulse responses give the
// open field, forest, town and interior their reverberation. Several variations of each sound avoid the
// machine-gun effect of one sample repeated.

export type GunKind = 'rifle' | 'pistol' | 'smg' | 'mg' | 'atRifle' | 'aircraftGun' | 'cannon' | 'tankGun';
export type ImpactKind = 'dirt' | 'wood' | 'metal' | 'masonry' | 'water' | 'flesh' | 'sand' | 'glass';
export type BlastKind = 'grenade' | 'shell' | 'heavy' | 'bomb';
export type Space = 'field' | 'forest' | 'urban' | 'interior';

export const SOUND_BANK_RATE = 44100;
const SR = SOUND_BANK_RATE;

// ------------------------------------------------------------------------------------------------
// Small DSP toolkit on Float32Arrays
// ------------------------------------------------------------------------------------------------
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

function noise(n: number, seed: number): Float32Array {
  const r = rng(seed);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = r();
  return a;
}

type BQ = 'lowpass' | 'highpass' | 'bandpass';

/** RBJ biquad filter, in place. */
function biquad(x: Float32Array, type: BQ, f: number, q = 0.707): Float32Array {
  const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR;
  const cs = Math.cos(w), sn = Math.sin(w), alpha = sn / (2 * q);
  let b0 = 0, b1 = 0, b2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2;
  } else if (type === 'highpass') {
    b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2;
  } else {
    b0 = alpha; b1 = 0; b2 = -alpha;
  }
  const a0 = 1 + alpha, a1 = -2 * cs, a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = xi; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/** Multiplies by an exponential decay with time constant tau (s), after an attack (s). */
function env(x: Float32Array, tau: number, attack = 0.0005, start = 0): Float32Array {
  const s0 = Math.floor(start * SR);
  for (let i = 0; i < x.length; i++) {
    const t = (i - s0) / SR;
    x[i] *= t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / tau);
  }
  return x;
}

function mixInto(dst: Float32Array, src: Float32Array, gain: number, offset = 0): void {
  const o = Math.floor(offset * SR);
  for (let i = 0; i < src.length && i + o < dst.length; i++) dst[i + o] += src[i] * gain;
}

/** N-wave: the pressure signature of a supersonic shock (sharp rise, linear fall, sharp return). */
function nwave(len: number, ms: number, amp: number, at = 0): Float32Array {
  const a = new Float32Array(len);
  const n = Math.max(2, Math.floor((ms / 1000) * SR));
  const s = Math.floor(at * SR);
  for (let i = 0; i < n && s + i < len; i++) a[s + i] = amp * (1 - (2 * i) / n);
  return a;
}

/** Sine sweep with decay (thumps, pings). */
function tone(len: number, f0: number, f1: number, tau: number, amp: number, at = 0): Float32Array {
  const a = new Float32Array(len);
  let ph = 0;
  const s = Math.floor(at * SR);
  for (let i = s; i < len; i++) {
    const t = (i - s) / SR;
    const f = f1 + (f0 - f1) * Math.exp(-t / (tau * 0.6));
    ph += (2 * Math.PI * f) / SR;
    a[i] = Math.sin(ph) * amp * Math.exp(-t / tau);
  }
  return a;
}

function normalize(a: Float32Array, peak = 0.95): Float32Array {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i] *= peak / m;
  return a;
}

/** Sparse random clicks with decaying density (debris, falling earth, rattles). */
function debris(len: number, seed: number, from: number, to: number, density: number, f: number, amp: number): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(len);
  const n = Math.floor(density * (to - from));
  for (let k = 0; k < n; k++) {
    const u = (r() + 1) / 2;
    const t = from + (to - from) * u * u;
    const ln = Math.floor(SR * (0.004 + 0.01 * ((r() + 1) / 2)));
    const g = amp * (0.3 + 0.7 * ((r() + 1) / 2)) * (1 - (t - from) / (to - from));
    const burst = env(noise(ln, seed + k * 7), ln / SR / 3, 0.0003);
    biquad(burst, 'bandpass', f * (0.6 + 0.8 * ((r() + 1) / 2)), 1.2);
    mixInto(out, burst, g, t);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------
// Sounds
// ------------------------------------------------------------------------------------------------
interface GunParams {
  len: number; crack: number; blastF: number; blastTau: number; blast: number; boomF: number; boomTau: number; boom: number;
  thump: [number, number, number, number]; tail: number; tailTau: number; mech: number;
}

const GUN: Record<GunKind, GunParams> = {
  rifle: { len: 1.4, crack: 1.0, blastF: 2600, blastTau: 0.012, blast: 0.9, boomF: 500, boomTau: 0.07, boom: 1.0, thump: [95, 42, 0.11, 0.8], tail: 0.22, tailTau: 0.35, mech: 0 },
  pistol: { len: 0.8, crack: 0.5, blastF: 3200, blastTau: 0.008, blast: 0.9, boomF: 700, boomTau: 0.04, boom: 0.6, thump: [140, 70, 0.05, 0.4], tail: 0.12, tailTau: 0.2, mech: 0.15 },
  smg: { len: 0.55, crack: 0.4, blastF: 3000, blastTau: 0.007, blast: 0.85, boomF: 650, boomTau: 0.035, boom: 0.6, thump: [130, 60, 0.04, 0.45], tail: 0.08, tailTau: 0.12, mech: 0.25 },
  mg: { len: 0.6, crack: 0.9, blastF: 2400, blastTau: 0.009, blast: 0.9, boomF: 480, boomTau: 0.045, boom: 0.9, thump: [100, 45, 0.06, 0.7], tail: 0.1, tailTau: 0.14, mech: 0.2 },
  atRifle: { len: 1.8, crack: 1.0, blastF: 2000, blastTau: 0.02, blast: 1.0, boomF: 380, boomTau: 0.12, boom: 1.0, thump: [75, 32, 0.16, 1.0], tail: 0.3, tailTau: 0.5, mech: 0 },
  aircraftGun: { len: 0.5, crack: 0.8, blastF: 2200, blastTau: 0.008, blast: 0.8, boomF: 450, boomTau: 0.04, boom: 0.8, thump: [90, 45, 0.05, 0.6], tail: 0.08, tailTau: 0.1, mech: 0.1 },
  cannon: { len: 1.6, crack: 0.9, blastF: 1600, blastTau: 0.025, blast: 1.0, boomF: 300, boomTau: 0.14, boom: 1.0, thump: [70, 28, 0.18, 1.0], tail: 0.3, tailTau: 0.6, mech: 0.1 },
  tankGun: { len: 2.6, crack: 1.0, blastF: 1200, blastTau: 0.04, blast: 1.0, boomF: 220, boomTau: 0.25, boom: 1.0, thump: [55, 22, 0.35, 1.0], tail: 0.45, tailTau: 1.0, mech: 0 },
};

function gunshot(kind: GunKind, seed: number): Float32Array {
  const p = GUN[kind];
  const n = Math.floor(p.len * SR);
  const out = new Float32Array(n);
  mixInto(out, nwave(n, kind === 'pistol' || kind === 'smg' ? 0.25 : 0.5, p.crack), 1);
  mixInto(out, env(biquad(biquad(noise(n, seed), 'bandpass', p.blastF, 0.6), 'highpass', 400), p.blastTau, 0.0003), p.blast * 2.2);
  mixInto(out, env(biquad(noise(n, seed + 1), 'lowpass', p.boomF, 0.8), p.boomTau, 0.001), p.boom * 2.4);
  mixInto(out, tone(n, p.thump[0], p.thump[1], p.thump[2], p.thump[3]), 1);
  // Ground reflection a few milliseconds later
  const refl = new Float32Array(n);
  mixInto(refl, out.slice(0, Math.floor(0.05 * SR)), 0.35, 0.006 + 0.003 * ((seed % 5) / 5));
  biquad(refl, 'lowpass', 3500);
  mixInto(out, refl, 1);
  mixInto(out, env(biquad(noise(n, seed + 2), 'lowpass', 300, 0.6), p.tailTau, 0.02, 0.01), p.tail * 1.5);
  if (p.mech > 0) mixInto(out, debris(n, seed + 3, 0.02, 0.07, 120, 3000, p.mech), 1);
  return normalize(out);
}

/** The same report heard from hundreds of metres: no crack, highs gone, a long rolling rumble. */
function distantShot(kind: GunKind, seed: number): Float32Array {
  const p = GUN[kind];
  const n = Math.floor((p.len + 1.6) * SR);
  const out = new Float32Array(n);
  mixInto(out, env(biquad(noise(n, seed + 11), 'lowpass', p.boomF * 1.2, 0.7), p.boomTau * 2.2, 0.004), 1.6);
  mixInto(out, tone(n, p.thump[0] * 0.8, p.thump[1], p.thump[2] * 1.8, p.thump[3] * 0.8), 1);
  // Rolling echoes off tree lines and buildings
  const r = rng(seed + 5);
  for (let k = 0; k < 5; k++) {
    const echo = env(biquad(noise(Math.floor(0.6 * SR), seed + 20 + k), 'lowpass', 400, 0.7), 0.18, 0.02);
    mixInto(out, echo, 0.5 * Math.exp(-k * 0.45), 0.15 + k * 0.22 + 0.08 * r());
  }
  return normalize(out, 0.9);
}

/** Bullet passing close: supersonic crack (N-wave), plus a short whiz for close or slow rounds. */
function crack(seed: number): Float32Array {
  const n = Math.floor(0.12 * SR);
  const out = nwave(n, 0.35, 1);
  const r = new Float32Array(n);
  mixInto(r, nwave(n, 0.35, 0.3), 1, 0.004);
  biquad(r, 'lowpass', 5000);
  mixInto(out, r, 1);
  mixInto(out, env(biquad(noise(n, seed), 'highpass', 3000), 0.006, 0.0002), 0.5);
  return normalize(out);
}

function whiz(seed: number): Float32Array {
  const n = Math.floor(0.25 * SR);
  const out = new Float32Array(n);
  const nz = noise(n, seed);
  // Band of noise sweeping down (Doppler), loudest at the closest point
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const f = 4200 - 2600 * t;
    const w = (2 * Math.PI * f) / SR, alpha = Math.sin(w) / (2 * 6);
    const a0 = 1 + alpha;
    const y = (alpha * nz[i] - alpha * x2 + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
    x2 = x1; x1 = nz[i]; y2 = y1; y1 = y;
    out[i] = y * Math.exp(-((t - 0.35) ** 2) / 0.02);
  }
  return normalize(out, 0.7);
}

function ricochet(seed: number): Float32Array {
  const n = Math.floor(0.5 * SR);
  const out = tone(n, 3600 + (seed % 7) * 150, 1100, 0.18, 0.6);
  mixInto(out, env(biquad(noise(n, seed), 'bandpass', 2500, 2), 0.01, 0.0002), 0.6);
  return normalize(out, 0.8);
}

function impact(kind: ImpactKind, seed: number): Float32Array {
  const n = Math.floor((kind === 'metal' ? 0.45 : kind === 'glass' ? 0.9 : 0.3) * SR);
  const out = new Float32Array(n);
  switch (kind) {
    case 'dirt':
      mixInto(out, env(biquad(noise(n, seed), 'lowpass', 900), 0.03, 0.0005), 1.4);
      mixInto(out, debris(n, seed + 1, 0.02, 0.25, 50, 1800, 0.25), 1);
      break;
    case 'sand':
      mixInto(out, env(biquad(noise(n, seed), 'bandpass', 2500, 0.5), 0.05, 0.001), 1);
      break;
    case 'wood':
      mixInto(out, env(biquad(noise(n, seed), 'bandpass', 1400, 1.5), 0.02, 0.0002), 1.6);
      mixInto(out, tone(n, 380, 300, 0.05, 0.5), 1);
      break;
    case 'metal':
      mixInto(out, env(biquad(noise(n, seed), 'highpass', 2500), 0.004, 0.0001), 1);
      for (const [f, a] of [[1840, 0.5], [2930, 0.35], [4310, 0.25], [6120, 0.15]]) mixInto(out, tone(n, f * (0.95 + (seed % 5) * 0.02), f, 0.12, a), 1);
      break;
    case 'masonry':
      mixInto(out, env(biquad(noise(n, seed), 'bandpass', 3200, 0.9), 0.008, 0.0001), 1.6);
      mixInto(out, debris(n, seed + 2, 0.01, 0.2, 90, 2600, 0.35), 1);
      break;
    case 'water':
      mixInto(out, env(biquad(noise(n, seed), 'bandpass', 1500, 0.7), 0.06, 0.004), 1.2);
      mixInto(out, tone(n, 900, 400, 0.05, 0.3, 0.01), 1);
      break;
    case 'flesh':
      mixInto(out, env(biquad(noise(n, seed), 'lowpass', 450), 0.025, 0.001), 1.6);
      break;
    case 'glass': {
      // the pane cracks, then shards tinkle down: short high pings scattered over most of a second
      mixInto(out, env(biquad(noise(n, seed), 'highpass', 3000), 0.012, 0.0002), 1.4);
      const r = rng(seed + 3);
      for (let k = 0; k < 16; k++) {
        const at = 0.03 + ((r() + 1) / 2) ** 1.6 * 0.7;
        const f = 3200 + ((r() + 1) / 2) * 4800;
        mixInto(out, tone(n, f, f * 0.98, 0.02 + ((r() + 1) / 2) * 0.03, 0.25 * Math.exp(-k * 0.08), at), 1);
      }
      break;
    }
  }
  return normalize(out, 0.85);
}

function blast(kind: BlastKind, seed: number, distant: boolean): Float32Array {
  const size = { grenade: 0.35, shell: 0.7, heavy: 1.0, bomb: 1.4 }[kind];
  const len = (distant ? 3.5 : 2.6) * size + 0.8;
  const n = Math.floor(len * SR);
  const out = new Float32Array(n);
  if (!distant) {
    mixInto(out, nwave(n, 0.8 + size, 1), 1);
    mixInto(out, env(biquad(noise(n, seed), 'bandpass', 1800, 0.5), 0.02 * size + 0.01, 0.0005), 1.8);
  }
  mixInto(out, env(biquad(noise(n, seed + 1), 'lowpass', distant ? 220 : 520, 0.7), 0.18 * size + 0.05, 0.003), 2.6);
  mixInto(out, tone(n, 60, 18, 0.45 * size + 0.1, 1.2), 1);
  if (!distant) {
    // Debris and falling earth
    mixInto(out, debris(n, seed + 2, 0.15, 0.4 + 1.6 * size, 70 + 60 * size, 1400, 0.25), 1);
    mixInto(out, env(biquad(noise(n, seed + 3), 'bandpass', 900, 0.4), 0.5 * size, 0.2, 0.25), 0.2);
  } else {
    const r = rng(seed);
    for (let k = 0; k < 6; k++) mixInto(out, env(biquad(noise(Math.floor(1.2 * SR), seed + 9 + k), 'lowpass', 160, 0.7), 0.35, 0.03), 0.7 * Math.exp(-k * 0.35), 0.2 + k * 0.35 + 0.1 * r());
  }
  return normalize(out, 0.98);
}

/** Stereo impulse response for a space. */
function impulse(space: Space, seed: number): [Float32Array, Float32Array] {
  const t60 = { field: 1.4, forest: 1.8, urban: 2.2, interior: 0.6 }[space];
  const n = Math.floor(t60 * SR);
  const ch: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 2; c++) {
    const r = rng(seed + c * 101);
    const dens = space === 'field' ? 0.12 : 1;
    const tail = noise(n, seed + c * 7);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const sparse = space === 'field' && r() > 1 - dens ? 1 : space === 'field' ? 0.15 : 1;
      tail[i] *= Math.exp((-6.9 * t) / t60) * sparse;
    }
    biquad(tail, 'lowpass', space === 'interior' ? 6000 : space === 'forest' ? 3500 : space === 'urban' ? 4500 : 2500);
    mixInto(ch[c], tail, space === 'field' ? 0.35 : 0.6);
    // Early reflections: ground and nearby surfaces; strong slap-back between buildings
    const early = space === 'urban' ? [0.035, 0.06, 0.09, 0.13, 0.18] : space === 'interior' ? [0.006, 0.011, 0.017, 0.024] : space === 'forest' ? [0.04, 0.07, 0.11] : [0.02, 0.33, 0.55];
    early.forEach((e, k) => {
      const g = (space === 'urban' ? 0.7 : space === 'field' ? 0.45 : 0.5) * Math.exp(-k * 0.4) * (0.8 + 0.4 * ((r() + 1) / 2));
      const i = Math.floor((e + 0.004 * c) * SR);
      if (i < n) ch[c][i] += g;
    });
  }
  return ch;
}

// ------------------------------------------------------------------------------------------------
export interface SoundBank {
  gun: Record<GunKind, AudioBuffer[]>;
  gunFar: Record<GunKind, AudioBuffer[]>;
  crack: AudioBuffer[];
  whiz: AudioBuffer[];
  ricochet: AudioBuffer[];
  impact: Record<ImpactKind, AudioBuffer[]>;
  blast: Record<BlastKind, AudioBuffer[]>;
  blastFar: Record<BlastKind, AudioBuffer[]>;
  space: Record<Space, AudioBuffer>;
}

/** Fades the last 5 ms of a one-shot to exactly zero (a sample cut off mid-wave, like a ricochet's ring, ends in a click). */
export function fadeTail(a: Float32Array, ms = 5): Float32Array {
  const n = Math.min(a.length, Math.round((SR * ms) / 1000));
  for (let i = 0; i < n; i++) a[a.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
  return a;
}

export function buildSoundBank(ctx: BaseAudioContext): SoundBank {
  const buf = (a: Float32Array): AudioBuffer => {
    fadeTail(a);
    const b = ctx.createBuffer(1, a.length, SR);
    b.copyToChannel(a as Float32Array<ArrayBuffer>, 0);
    return b;
  };
  const kinds: GunKind[] = ['rifle', 'pistol', 'smg', 'mg', 'atRifle', 'aircraftGun', 'cannon', 'tankGun'];
  const gun = {} as SoundBank['gun'];
  const gunFar = {} as SoundBank['gunFar'];
  kinds.forEach((k, i) => {
    gun[k] = [0, 1, 2].map((v) => buf(gunshot(k, 100 + i * 10 + v)));
    gunFar[k] = [0, 1].map((v) => buf(distantShot(k, 300 + i * 10 + v)));
  });
  const impacts = {} as SoundBank['impact'];
  (['dirt', 'wood', 'metal', 'masonry', 'water', 'flesh', 'sand', 'glass'] as ImpactKind[]).forEach((k, i) => {
    impacts[k] = [0, 1, 2].map((v) => buf(impact(k, 500 + i * 10 + v)));
  });
  const blasts = {} as SoundBank['blast'];
  const blastsFar = {} as SoundBank['blastFar'];
  (['grenade', 'shell', 'heavy', 'bomb'] as BlastKind[]).forEach((k, i) => {
    blasts[k] = [0, 1].map((v) => buf(blast(k, 700 + i * 10 + v, false)));
    blastsFar[k] = [0].map((v) => buf(blast(k, 800 + i * 10 + v, true)));
  });
  const space = {} as SoundBank['space'];
  (['field', 'forest', 'urban', 'interior'] as Space[]).forEach((k, i) => {
    const [l, r] = impulse(k, 900 + i);
    const b = ctx.createBuffer(2, l.length, SR);
    b.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    space[k] = b;
  });
  return {
    gun, gunFar, impact: impacts, blast: blasts, blastFar: blastsFar, space,
    crack: [0, 1, 2].map((v) => buf(crack(1000 + v))),
    whiz: [0, 1].map((v) => buf(whiz(1100 + v))),
    ricochet: [0, 1, 2].map((v) => buf(ricochet(1200 + v))),
  };
}
