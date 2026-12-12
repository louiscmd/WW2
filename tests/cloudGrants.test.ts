import { describe, expect, it } from 'vitest';
import { profile } from '../src/core/settings';
import { mergeCloudGrants } from '../src/online/account';

describe('cloud grants survive a newer local save', () => {
  it('adds coins granted in the cloud and keeps uncollected rewards', () => {
    profile.coins = 50; profile.lifetimeCoins = 200; profile.rewards = []; profile.collectedRewards = ['old'];
    mergeCloudGrants({ coins: 1200, lifetimeCoins: 1200, rewards: [
      { id: 'old', title: 'a', text: '', coins: 1 }, { id: 'top', title: 'b', text: '', coins: 1000 },
    ] });
    expect(profile.coins).toBe(1050);
    expect(profile.lifetimeCoins).toBe(1200);
    expect(profile.rewards!.map((r) => r.id)).toEqual(['top']);
  });
  it('does nothing when the cloud has no extra', () => {
    profile.coins = 50; profile.lifetimeCoins = 200; profile.rewards = [];
    mergeCloudGrants({ coins: 10, lifetimeCoins: 150 });
    expect(profile.coins).toBe(50);
  });
});

describe('admin grants', () => {
  it('adds each grant once', async () => {
    const { applyGrants } = await import('../src/online/account');
    profile.coins = 305; profile.lifetimeCoins = 305; profile.grantsApplied = 0; profile.rewards = []; profile.collectedRewards = [];
    applyGrants(9920, [{ id: 'r1', title: 't', text: '', coins: 9920 }]);
    expect(profile.coins).toBe(10225);
    applyGrants(9920, [{ id: 'r1', title: 't', text: '', coins: 9920 }]);
    expect(profile.coins).toBe(10225);
    expect(profile.rewards!.length).toBe(1);
    applyGrants(10920, []);
    expect(profile.coins).toBe(11225);
  });
});

describe('grants applied on another device are not added twice', () => {
  it('mergeCloudGrants carries grantsApplied with the lifetime extra', async () => {
    const { applyGrants } = await import('../src/online/account');
    profile.coins = 100; profile.lifetimeCoins = 100; profile.grantsApplied = 0; profile.rewards = []; profile.collectedRewards = [];
    mergeCloudGrants({ lifetimeCoins: 1100, grantsApplied: 1000 });
    applyGrants(1000, []);
    expect(profile.coins).toBe(1100);
    expect(profile.lifetimeCoins).toBe(1100);
  });
});

describe('profile merge', () => {
  it('keeps the larger counters, joins lists and keeps both sides\' coins', async () => {
    const { mergeProfileData } = await import('../src/online/account');
    const local = { callsign: 'A', kills: 5, deaths: 9, aircraftKills: 0, tankKills: 1, missionsWon: 1, missionsPlayed: 3, playtimeS: 100,
      aircraftFlown: ['p11'], vehiclesUsed: [], coins: 50, lifetimeCoins: 100, grantsApplied: 0, collectedRewards: ['r1'], rewards: [] };
    const cloud = { callsign: 'A', kills: 40, deaths: 2, aircraftKills: 3, tankKills: 0, missionsWon: 7, missionsPlayed: 8, playtimeS: 900,
      aircraftFlown: ['bf109'], vehiclesUsed: ['7tp'], coins: 1000, lifetimeCoins: 1400, grantsApplied: 1000,
      rewards: [{ id: 'r1', title: '', text: '', coins: 1 }, { id: 'r2', title: '', text: '', coins: 1 }] };
    // A fresh device (local older): the cloud wins, the local copy adds nothing it lacks.
    const m = mergeProfileData(local, cloud, true);
    expect(m.kills).toBe(40);
    expect(m.deaths).toBe(9);
    expect(m.missionsWon).toBe(7);
    expect(m.aircraftFlown.sort()).toEqual(['bf109', 'p11']);
    expect(m.coins).toBe(1000);
    expect(m.lifetimeCoins).toBe(1400);
    expect(m.grantsApplied).toBe(1000);
    expect(m.rewards!.map((r) => r.id)).toEqual(['r2']);
    // Local newer: local balance plus what the cloud earned beyond it.
    const n = mergeProfileData(local, cloud, false);
    expect(n.coins).toBe(50 + 1300);
    expect(n.lifetimeCoins).toBe(1400);
    expect(n.kills).toBe(40);
  });
});
