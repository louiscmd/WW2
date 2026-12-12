import { describe, expect, it } from 'vitest';
import {
  awardBattleEnd, awardCapture, awardKill, battleEndValue, clampToCap, COIN_RULES, coinTally, formatCoins, killValue, MAX_BALANCE, MAX_PER_BATTLE,
  migrateCoins, MIN_BATTLE_S, sanitizeCoins, tallySummary,
} from '../src/game/coins';
import { NEWS } from '../src/ui/news';

const wallet = (coins = 0, lifetimeCoins = coins): { coins: number; lifetimeCoins: number } => ({ coins, lifetimeCoins });

describe('coins: earning rules', () => {
  it('pays 10 a kill, +5 for a headshot, 50 for tanks and aircraft', () => {
    expect(killValue('soldier', 'shot')).toBe(10);
    expect(killValue('soldier', 'headshot')).toBe(15);
    expect(killValue('tank', 'AP')).toBe(50);
    expect(killValue('aircraft', 'shot down')).toBe(50);
    expect(killValue('soldier', 'shot', true)).toBe(0);
  });

  it('pays 25 for a battle played to the end and 100 more for a victory', () => {
    expect(battleEndValue(false, 300)).toBe(COIN_RULES.battleFinished);
    expect(battleEndValue(true, 300)).toBe(125);
    expect(battleEndValue(true, MIN_BATTLE_S - 1)).toBe(0);
    expect(battleEndValue(true, NaN)).toBe(0);
  });

  it('banks a battle into the wallet and summarises it', () => {
    const b = {}, w = wallet(40);
    for (let i = 0; i < 11; i++) awardKill(b, 'soldier', 'shot', 120, false, w);
    awardKill(b, 'soldier', 'headshot', 130, false, w);
    awardKill(b, 'tank', 'AP', 140, false, w);
    awardBattleEnd(b, true, 600, w);
    // 11*10 + 15 + 50 + 125
    expect(coinTally(b)!.earned).toBe(300);
    expect(w.coins).toBe(340);
    expect(w.lifetimeCoins).toBe(340);
    expect(tallySummary(coinTally(b))).toBe('+300 coins: 12 kills, 1 headshot, 1 tank, victory');
  });

  it('pays nothing for friendly kills or after the battle ended', () => {
    const b = {}, w = wallet();
    expect(awardKill(b, 'soldier', 'shot', 120, true, w)).toBe(0);
    awardBattleEnd(b, false, 120, w);
    expect(awardKill(b, 'soldier', 'shot', 130, false, w)).toBe(0);
    expect(awardBattleEnd(b, true, 130, w)).toBe(0); // only once
    expect(w.coins).toBe(25);
  });

  it('holds kill coins of the first minute and drops them if the battle is too short', () => {
    const short = {}, w = wallet();
    awardKill(short, 'soldier', 'shot', 10, false, w);
    awardKill(short, 'tank', 'AP', 20, false, w);
    expect(w.coins).toBe(0);
    awardBattleEnd(short, true, 45, w);
    expect(w.coins).toBe(0);
    expect(tallySummary(coinTally(short))).toContain('too short');

    const long = {}, w2 = wallet();
    awardKill(long, 'soldier', 'shot', 10, false, w2);
    expect(w2.coins).toBe(0);
    awardKill(long, 'soldier', 'shot', 70, false, w2); // banks the held 10 too
    expect(w2.coins).toBe(20);
    awardCapture(long, 80, w2);
    expect(w2.coins).toBe(40);
  });

  it('caps what one battle can pay', () => {
    const b = {}, w = wallet();
    for (let i = 0; i < 500; i++) awardKill(b, 'tank', 'AP', 100 + i, false, w);
    awardBattleEnd(b, true, 1000, w);
    expect(w.coins).toBe(MAX_PER_BATTLE);
    expect(coinTally(b)!.capped).toBe(true);
    expect(clampToCap(MAX_PER_BATTLE - 5, 50)).toBe(5);
    expect(clampToCap(0, -10)).toBe(0);
    expect(clampToCap(0, Infinity)).toBe(0);
  });
});

describe('coins: saves', () => {
  it('migrates older saves without coins', () => {
    expect(migrateCoins({})).toEqual({ coins: 0, lifetimeCoins: 0 });
    expect(migrateCoins({ coins: 120 })).toEqual({ coins: 120, lifetimeCoins: 120 });
    expect(migrateCoins({ coins: 50, lifetimeCoins: 900 })).toEqual({ coins: 50, lifetimeCoins: 900 });
  });

  it('cleans corrupt or edited values', () => {
    expect(sanitizeCoins(-5)).toBe(0);
    expect(sanitizeCoins('abc')).toBe(0);
    expect(sanitizeCoins(null)).toBe(0);
    expect(sanitizeCoins(NaN)).toBe(0);
    expect(sanitizeCoins(12.9)).toBe(12);
    expect(sanitizeCoins('40')).toBe(40);
    expect(sanitizeCoins(1e15)).toBe(MAX_BALANCE);
  });

  it('formats balances', () => {
    expect(formatCoins(1240)).toBe('1,240');
    expect(formatCoins(0)).toBe('0');
    expect(formatCoins(1234567)).toBe('1,234,567');
  });

  it('announces coins in What\'s new', () => {
    const n = NEWS.find((x) => x.id === '2026-12-12-coins');
    expect(n?.action).toEqual({ open: 'shop' });
    expect(n?.art?.word).toBe('COINS');
  });
});
