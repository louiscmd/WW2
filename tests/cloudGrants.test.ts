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
