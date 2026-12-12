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
