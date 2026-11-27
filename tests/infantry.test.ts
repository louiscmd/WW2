import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { pickInteraction, InteractOption } from '../src/game/interact';
import { Soldier } from '../src/entities/soldier';
import { Faction } from '../src/sim/ballistics';
import { crateOptions, findGrenade, findWeapon, InfantryClass, INFANTRY_CLASSES } from '../src/sim/infantry';
import type { BattleContext } from '../src/entities/types';

const opt = (label: string, x: number, z: number, range = 3, extra: Partial<InteractOption> = {}): InteractOption => ({
  label, pos: new Vector3(x, 0.4, z), range, enabled: true, run: () => undefined, ...extra,
});

describe('interaction picking', () => {
  const feet = new Vector3(0, 0, 0);
  const north = new Vector3(0, 0, -1);

  it('picks the option in front, not the one behind', () => {
    const p = pickInteraction(feet, north, [opt('behind', 0, 1.8), opt('front', 0, -2)]);
    expect(p?.label).toBe('front');
  });

  it('ignores options out of range or outside the view cone', () => {
    expect(pickInteraction(feet, north, [opt('far', 0, -5)])).toBeNull();
    expect(pickInteraction(feet, north, [opt('side', 2.5, 0)])).toBeNull();
  });

  it('accepts anything right next to the player', () => {
    expect(pickInteraction(feet, north, [opt('touching', 0.3, 0.9)])?.label).toBe('touching');
  });

  it('prefers the option looked at more directly', () => {
    const p = pickInteraction(feet, north, [opt('edge', 1.3, -1.6), opt('centre', 0, -2.2)]);
    expect(p?.label).toBe('centre');
  });
});

describe('supply crate equipment', () => {
  it('only offers weapons of the soldier\'s own side', () => {
    for (const f of [Faction.Poland, Faction.Germany]) {
      for (const cls of INFANTRY_CLASSES) {
        const o = crateOptions(f, cls);
        for (const id of [...o.primary, ...o.secondary]) expect(findWeapon(id).side).toBe(f);
        for (const g of o.grenades) expect(findGrenade(g).side).toBe(f);
      }
    }
  });

  it('equip really changes the carried weapons and items', () => {
    const s = new Soldier(Faction.Germany, InfantryClass.SquadLeader);
    const o = crateOptions(Faction.Germany, InfantryClass.SquadLeader);
    expect(o.primary).toContain('kar98k');
    s.equip({ primary: 'kar98k', secondary: null, ammo: '792_ss', grenade: 'stg24', grenades: 3, bandages: 2, medKits: 0, repairKits: 0, binoculars: true });
    expect(s.weapons.length).toBe(1);
    expect(s.weapon.spec.id).toBe('kar98k');
    expect(s.weapon.ammo).toBe(s.weapon.spec.magazine);
    expect(s.grenades).toBe(3);
    expect(s.binoculars).toBe(true);
    expect(s.currentEquipment().primary).toBe('kar98k');
  });

  it('item slots block shooting and need the item', () => {
    const s = new Soldier(Faction.Poland, InfantryClass.Rifleman);
    s.grenades = 0;
    s.selectSlot(3);
    expect(s.slot).toBe(1);
    s.grenades = 2;
    s.selectSlot(3);
    expect(s.slot).toBe(3);
    expect(s.weaponInHand).toBe(false);
  });
});

describe('AI grenade throw', () => {
  it('lands near the target on level ground', () => {
    const s = new Soldier(Faction.Germany, InfantryClass.Rifleman);
    s.spawnAt(0, 0, 0, 0);
    s.grenades = 1;
    let vel = new Vector3();
    let pos = new Vector3();
    const ctx = {
      throwGrenade: (o: Vector3, v: Vector3) => {
        pos = o.clone();
        vel = v.clone();
      },
    } as unknown as BattleContext;
    const target = new Vector3(0, 0, -22);
    expect(s.throwGrenadeAt(ctx, target)).toBe(true);
    // Integrate the flight until it comes down to the ground.
    for (let i = 0; i < 2000 && (pos.y > 0 || vel.y > 0); i++) {
      vel.y -= 9.81 * 0.005;
      pos.addScaledVector(vel, 0.005);
    }
    expect(Math.hypot(pos.x - target.x, pos.z - target.z)).toBeLessThan(3);
    expect(s.grenades).toBe(0);
  });
});

describe('story mode campaign', async () => {
  const { MISSIONS, CHARACTERS } = await import('../src/game/campaign');
  it('has the seven missions in order, each playable from the Polish side', () => {
    expect(MISSIONS.map((m) => m.title)).toEqual(['First Day', 'Westerplatte', 'Railway Gate', 'Bzura', 'Retreat', 'Defend Warsaw', 'Last Resistance']);
    for (const m of MISSIONS) {
      expect(m.scenario.playable).toEqual([Faction.Poland]);
      expect(m.scenario.campaign?.mission).toBe(m.id);
      expect(m.history.length).toBeGreaterThan(80);
      expect(m.dramatised.length).toBeGreaterThan(10);
      for (const c of m.characters) expect(CHARACTERS[c]).toBeDefined();
      for (const l of m.intro) expect(CHARACTERS[l.who]).toBeDefined();
    }
  });

  it('labels invented actions as dramatised', () => {
    for (const id of ['railway-gate', 'retreat', 'warsaw', 'kock']) {
      expect(MISSIONS.find((m) => m.id === id)!.dramatised.startsWith('Dramatised')).toBe(true);
    }
  });
});
