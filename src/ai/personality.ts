// Randomness for the infantry AI, so no two battles play alike.
// - One injectable random source for every AI decision (Math.random by default; tests set a seeded one).
// - Per battle and side, a temperament drawn when the battle's first soldier thinks: how aggressive the
//   side is, how good its men are on the day, which approaches its squads favour.
// - Per soldier, a personality: accuracy, reaction time, courage (tolerance of suppression), aggression.
// - Per squad, an approach to each objective: straight in, round a flank, wait and then assault, or hold
//   back as a base of fire.
import { clamp } from '../core/math';
import type { Faction } from '../sim/ballistics';

export type RandomSource = () => number;

let source: RandomSource = Math.random;

/** Replaces the AI's random source (tests); null restores Math.random. */
export function setAIRandom(r: RandomSource | null): void {
  source = r ?? Math.random;
}

/** Uniform in [0, 1). */
export const aiRand = (): number => source();
/** Uniform in [lo, hi). */
export const aiRange = (lo: number, hi: number): number => lo + (hi - lo) * source();
/** Roughly bell-shaped in [lo, hi] (mean of three draws), most values near the middle. */
export const aiBell = (lo: number, hi: number): number => lo + (hi - lo) * ((source() + source() + source()) / 3);
/** Picks one entry by weight. */
export function aiPick<T>(items: readonly T[], weights: readonly number[]): T {
  let r = source() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/** A small seeded generator (mulberry32) for reproducible tests. */
export function seededRandom(seed: number): RandomSource {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Side temperament (per battle)
// ---------------------------------------------------------------------------------------------
export type Approach = 'direct' | 'left' | 'right' | 'wait' | 'base';
export const APPROACHES: readonly Approach[] = ['direct', 'left', 'right', 'wait', 'base'];

export interface SideTemper {
  /** >1 pushes harder (shorter holds, earlier assaults), <1 more careful. */
  aggression: number;
  /** Added to every man's skill this battle (a good day or a bad one). */
  skillBias: number;
  /** Weights of the squad approaches (APPROACHES order). */
  approachWeights: number[];
}

export function rollTemper(): SideTemper {
  const aggression = aiBell(0.7, 1.35);
  // careful sides flank and wait more, aggressive ones go straight in
  const w = [1.6 * aggression, aiRange(0.4, 1.4), aiRange(0.4, 1.4), aiRange(0.2, 0.9) / aggression, aiRange(0.3, 1.0) / aggression];
  return { aggression, skillBias: aiRange(-0.08, 0.08), approachWeights: w };
}

const tempers = new WeakMap<object, Map<Faction, SideTemper>>();

/** The temperament of a side in this battle (drawn on first use; the battle object is the key). */
export function sideTemper(battle: object, faction: Faction): SideTemper {
  let m = tempers.get(battle);
  if (!m) tempers.set(battle, (m = new Map()));
  let t = m.get(faction);
  if (!t) m.set(faction, (t = rollTemper()));
  return t;
}

// ---------------------------------------------------------------------------------------------
// Soldier personality
// ---------------------------------------------------------------------------------------------
export interface Personality {
  /** Multiplies his aim error (0.7 a fine shot, 1.4 a poor one). */
  aimError: number;
  /** Multiplies his reaction time to a new target. */
  reaction: number;
  /** Suppression he tolerates before he looks for cover (0.3 nervous .. 0.65 steady). */
  courage: number;
  /** >1 moves sooner and holds shorter in a bounding advance, throws grenades sooner. */
  aggression: number;
  /** Turn speed of his aim (rad/s added to the base). */
  handling: number;
}

export function rollPersonality(skill: number): Personality {
  return {
    aimError: clamp(aiBell(0.65, 1.45) * (1.15 - skill * 0.3), 0.55, 1.6),
    reaction: aiBell(0.65, 1.5),
    courage: clamp(aiBell(0.28, 0.66) + (skill - 0.5) * 0.15, 0.25, 0.75),
    aggression: aiBell(0.7, 1.35),
    handling: aiRange(-0.6, 0.8),
  };
}
