import { describe, expect, it, vi } from 'vitest';
import { Soldier } from '../src/entities/soldier';
import { WeaponState } from '../src/entities/weapon';
import { Faction } from '../src/sim/ballistics';
import { findWeapon, InfantryClass } from '../src/sim/infantry';
import { readyToPress } from '../src/ai/soldierAI';
import type { BattleContext } from '../src/entities/types';

// the delayed auto-reload after the last round (the AI's own reload call covers it here)
vi.stubGlobal('window', { setTimeout: () => 0 });

const ctx = {
  rng: { next: () => 0.5 },
  fire: () => undefined,
  effects: { muzzleFlash: () => undefined, dust: () => undefined },
  combatants: () => [],
} as unknown as BattleContext;

/** Drives a soldier with the AI's engage pattern (a press once shotWait runs out) and counts the shots in `secs`. */
const shotsIn = (id: string, secs: number, gated: boolean): number => {
  const s = new Soldier(Faction.Germany, InfantryClass.Rifleman);
  s.spawnAt(0, 0, 0, 0);
  s.weapons[0] = new WeaponState(findWeapon(id));
  s.weapons[0].reserve = 100;
  const w = s.weapon;
  const dt = 1 / 60;
  let shotWait = 0, shots = 0;
  for (let t = 0; t < secs; t += dt) {
    w.update(dt);
    shotWait -= dt;
    const fire = shotWait <= 0 && (!gated || readyToPress(w));
    if (s.trigger(fire, ctx)) {
      shots++;
      shotWait = 0.6; // the shortest AI pause after a bolt or single shot, well inside the bolt cycle
    }
    if (w.ammo === 0 && !w.reloading) s.reload();
  }
  return shots;
};

describe('AI trigger discipline', () => {
  it('a bolt-action rifleman keeps firing through the bolt cycle and reloads', () => {
    // Kar98k: 1.2 s bolt, 5-round clip
    expect(shotsIn('kar98k', 10, false)).toBe(1); // the old pattern: the trigger held through the bolt, never pressed again
    expect(shotsIn('kar98k', 10, true)).toBeGreaterThanOrEqual(5);
  });

  it('an anti-tank rifle and a launcher fire again after the cycle and the reload', () => {
    expect(shotsIn('ptrd41', 20, true)).toBeGreaterThanOrEqual(2);
    expect(shotsIn('bazooka', 20, true)).toBeGreaterThanOrEqual(2);
  });

  it('is ready to press an empty gun that is not yet reloading, never one mid-reload', () => {
    const w = new WeaponState(findWeapon('kar98k'));
    w.reserve = 10;
    expect(readyToPress(w)).toBe(true);
    w.fire();
    expect(readyToPress(w)).toBe(false); // bolt cycling
    w.ammo = 0;
    w.update(5);
    expect(readyToPress(w)).toBe(true); // empty: the press starts the reload
    w.startReload();
    expect(readyToPress(w)).toBe(false);
  });
});

describe('reload progress', () => {
  it('starts at zero for a partial bolt reload', () => {
    const w = new WeaponState(findWeapon('kar98k'));
    w.reserve = 10;
    w.ammo = 4;
    expect(w.startReload()).toBe(true);
    expect(w.reloadProgress).toBeCloseTo(0, 5);
    w.update(w.reloadTotal / 2);
    expect(w.reloadProgress).toBeCloseTo(0.5, 2);
  });
});
