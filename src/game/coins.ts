// Coins: the currency the player earns in battle and will later spend in the shop (uniforms and kit
// for their own soldier, per country). The balance lives in the local profile (profile.coins, with
// profile.lifetimeCoins counting everything ever earned) and syncs with the rest of the profile.
//
// Earning rules (pure functions below, unit-tested):
//   kill 10 (headshot +5), tank 50, aircraft 50; battle played to the end 25; victory +100.
// Anti-farming: no coins for killing your own side (the battle hook only fires for enemies, and the
// rules check it again), nothing at all from a battle shorter than MIN_BATTLE_S (kill coins earned in
// the first minute are held and only banked once the battle has run that long), and a hard cap of
// MAX_PER_BATTLE per battle, so a modified client cannot quietly grant itself a fortune.
import { MAX_COIN_BALANCE, migrateProfileCoins, profile, sanitizeCoins } from '../core/settings';

export { sanitizeCoins };

export const COIN_RULES = {
  kill: 10,
  headshotBonus: 5,
  tank: 50,
  aircraft: 50,
  battleFinished: 25,
  victory: 100,
  capture: 20,
} as const;

/** A battle has to run at least this long (seconds) to pay anything. */
export const MIN_BATTLE_S = 60;
/** The most one battle can pay. */
export const MAX_PER_BATTLE = 2000;
/** Sanity ceiling for a stored balance (protects against corrupt or edited saves). */
export const MAX_BALANCE = MAX_COIN_BALANCE;

export interface CoinTally {
  /** Coins banked into the profile from this battle. */
  earned: number;
  /** Kill coins earned before MIN_BATTLE_S, banked once the battle has lasted long enough. */
  pending: number;
  kills: number;
  headshots: number;
  tanks: number;
  aircraft: number;
  captures: number;
  finished: boolean;
  victory: boolean;
  /** True once the per-battle cap was reached. */
  capped: boolean;
  /** The battle ended before MIN_BATTLE_S: nothing was paid. */
  tooShort: boolean;
}

export const newTally = (): CoinTally => ({
  earned: 0, pending: 0, kills: 0, headshots: 0, tanks: 0, aircraft: 0, captures: 0, finished: false, victory: false, capped: false, tooShort: false,
});

/** Coins for one kill. Zero for a friendly or self kill. */
export function killValue(victimKind: string, how: string, friendly = false): number {
  if (friendly) return 0;
  if (victimKind === 'tank') return COIN_RULES.tank;
  if (victimKind === 'aircraft') return COIN_RULES.aircraft;
  return COIN_RULES.kill + (how === 'headshot' ? COIN_RULES.headshotBonus : 0);
}

/** Coins at the end of a battle (before the per-battle cap). Zero for a battle shorter than MIN_BATTLE_S. */
export function battleEndValue(won: boolean, elapsedS: number): number {
  if (!(elapsedS >= MIN_BATTLE_S)) return 0;
  return COIN_RULES.battleFinished + (won ? COIN_RULES.victory : 0);
}

/** How much of `amount` still fits under the per-battle cap. */
export function clampToCap(alreadyEarned: number, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.max(0, Math.min(Math.floor(amount), MAX_PER_BATTLE - Math.max(0, alreadyEarned)));
}

/** Older saves have no coins: start at zero; lifetime is never below the balance (see settings.ts). */
export function migrateCoins(p: { coins?: unknown; lifetimeCoins?: unknown }): { coins: number; lifetimeCoins: number } {
  const q = { coins: p.coins, lifetimeCoins: p.lifetimeCoins };
  migrateProfileCoins(q);
  return { coins: q.coins as number, lifetimeCoins: q.lifetimeCoins as number };
}

// ---------------------------------------------------------------------------------------------
// Per-battle tallies, keyed by the battle object (no import of Battle, so no import cycle).
// ---------------------------------------------------------------------------------------------
type Wallet = { coins: number; lifetimeCoins: number };
const tallies = new WeakMap<object, CoinTally>();

export function tallyFor(battle: object): CoinTally {
  let t = tallies.get(battle);
  if (!t) tallies.set(battle, (t = newTally()));
  return t;
}

/** The tally of a battle for the end screen, or null if it earned nothing yet. */
export const coinTally = (battle: object): CoinTally | null => tallies.get(battle) ?? null;

/** Banks coins into the wallet under the per-battle cap; returns what was actually added. */
export function bank(t: CoinTally, amount: number, wallet: Wallet = profile): number {
  const add = clampToCap(t.earned, amount);
  if (add < amount) t.capped = true;
  if (add <= 0) return 0;
  t.earned += add;
  wallet.coins = Math.min(MAX_BALANCE, sanitizeCoins(wallet.coins) + add);
  wallet.lifetimeCoins = Math.min(MAX_BALANCE, sanitizeCoins(wallet.lifetimeCoins) + add);
  return add;
}

/** Battle hook: the player killed an enemy. The caller saves the profile. */
export function awardKill(battle: object, victimKind: string, how: string, elapsedS: number, friendly = false, wallet: Wallet = profile): number {
  const t = tallyFor(battle);
  if (t.finished) return 0;
  const v = killValue(victimKind, how, friendly);
  if (v <= 0) return 0;
  if (victimKind === 'tank') t.tanks++;
  else if (victimKind === 'aircraft') t.aircraft++;
  else {
    t.kills++;
    if (how === 'headshot') t.headshots++;
  }
  if (elapsedS < MIN_BATTLE_S) {
    t.pending += v;
    return 0;
  }
  const pending = t.pending;
  t.pending = 0;
  return bank(t, pending + v, wallet);
}

/** Battle hook: a zone was taken by the player's side while the player was in it. */
export function awardCapture(battle: object, elapsedS: number, wallet: Wallet = profile): number {
  const t = tallyFor(battle);
  if (t.finished) return 0;
  t.captures++;
  if (elapsedS < MIN_BATTLE_S) {
    t.pending += COIN_RULES.capture;
    return 0;
  }
  const pending = t.pending;
  t.pending = 0;
  return bank(t, pending + COIN_RULES.capture, wallet);
}

/** Battle hook: the battle has a result. Banks held coins and the end bonus. The caller saves. */
export function awardBattleEnd(battle: object, won: boolean, elapsedS: number, wallet: Wallet = profile): number {
  const t = tallyFor(battle);
  if (t.finished) return 0;
  t.finished = true;
  t.victory = won;
  const pending = t.pending;
  t.pending = 0;
  if (!(elapsedS >= MIN_BATTLE_S)) {
    t.tooShort = true;
    return 0;
  } // too short: held kill coins are dropped too
  return bank(t, pending + battleEndValue(won, elapsedS), wallet);
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** '+180 coins: 12 kills, 1 tank, victory' */
export function tallySummary(t: CoinTally | null): string {
  if (!t) return '+0 coins';
  const parts: string[] = [];
  if (t.kills) parts.push(plural(t.kills, 'kill'));
  if (t.headshots) parts.push(plural(t.headshots, 'headshot'));
  if (t.tanks) parts.push(plural(t.tanks, 'tank'));
  if (t.aircraft) parts.push(plural(t.aircraft, 'aircraft', 'aircraft'));
  if (t.captures) parts.push(plural(t.captures, 'capture'));
  if (t.finished) parts.push(t.victory ? 'victory' : 'battle finished');
  const head = `+${formatCoins(t.earned)} ${t.earned === 1 ? 'coin' : 'coins'}`;
  return parts.length ? `${head}: ${parts.join(', ')}${t.capped ? ' (battle limit reached)' : ''}${t.tooShort ? ' (battle too short to pay)' : ''}` : head;
}

/** 1240 -> '1,240' */
export const formatCoins = (n: number): string => Math.floor(sanitizeCoins(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
