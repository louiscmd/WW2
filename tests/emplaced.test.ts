import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Faction, findMunition } from '../src/sim/ballistics';
import { findWeapon } from '../src/sim/infantry';
import {
  clampAim, EMPLACED, emplacedInterval, findEmplaced, GunMechanism, inArc, newHeat, heatShot, coolHeat, BARREL_WARN_C, totalRounds, feedUnit,
} from '../src/sim/emplaced';
import { EmplacedGun, gunOf } from '../src/entities/emplacedGun';
import { chooseTarget, flanked } from '../src/ai/gunnerAI';
import { Soldier } from '../src/entities/soldier';
import { InfantryClass } from '../src/sim/infantry';
import type { Combatant } from '../src/entities/types';

const DEG = Math.PI / 180;

describe('emplaced weapon specifications (September 1939)', () => {
  it('has the three heavy machine guns with historical rates and belts', () => {
    const wz30 = findEmplaced('ckm_wz30');
    const wz08 = findEmplaced('ckm_wz08');
    const mg34 = findEmplaced('mg34_lafette');
    expect(wz30.side).toBe(Faction.Poland);
    expect(wz08.side).toBe(Faction.Poland);
    expect(mg34.side).toBe(Faction.Germany);
    expect(wz30.rpm).toBeGreaterThanOrEqual(550);
    expect(wz30.rpm).toBeLessThanOrEqual(650);
    expect(wz08.rpm).toBeGreaterThanOrEqual(450);
    expect(wz08.rpm).toBeLessThanOrEqual(550);
    expect(mg34.rpm).toBeGreaterThanOrEqual(800);
    expect(mg34.rpm).toBeLessThanOrEqual(900);
    expect(wz30.beltRounds).toBe(250);
    expect(wz08.beltRounds).toBe(250);
    // linked 50-round lengths, 250 or 300 to a belt
    expect(mg34.beltRounds % 50).toBe(0);
    expect([250, 300]).toContain(mg34.beltRounds);
    expect(wz30.cooling).toBe('water');
    expect(wz08.cooling).toBe('water');
    expect(mg34.cooling).toBe('air');
    expect(mg34.spareBarrels).toBeGreaterThan(0);
    expect(mg34.closedBolt).toBe(false);
  });

  it('fires the rifle rounds (7.92 mm, the Japanese 7.7 mm) of its side with the muzzle velocity of the same gun elsewhere in the game', () => {
    for (const e of EMPLACED.filter((x) => !x.antiAircraft)) {
      const m = findMunition(e.munition);
      // 7.92 x 57 Mauser (8.2 mm bullet), the Soviet Maxim's 7.62 x 54R (7.92 mm) or the Japanese 7.7 mm (7.9 mm)
      expect(m.diameterMm).toBeGreaterThan(7.8);
      expect(m.diameterMm).toBeLessThan(8.3);
      expect(e.shield).toBe(false);
      expect(e.crew).toBeGreaterThanOrEqual(2);
      expect(totalRounds(e)).toBeGreaterThan(1000);
    }
    expect(findEmplaced('ckm_wz30').muzzleVelocity).toBe(findWeapon('ckm_wz30').muzzleVelocity);
    expect(findEmplaced('ckm_wz30').munition).toBe(findWeapon('ckm_wz30').munition);
    expect(findEmplaced('mg34_lafette').munition).toBe(findWeapon('mg34').munition);
    expect(() => findEmplaced('nope')).toThrow();
  });

  it('feeds the Type 92 from 30-round strips of 7.7 mm Arisaka, slower than the German guns', () => {
    const t92 = findEmplaced('type92_hmg');
    expect(t92.munition).toBe('77_arisaka');
    expect(t92.beltRounds).toBe(30);
    expect(feedUnit(t92)).toBe('strip');
    expect(feedUnit(findEmplaced('mg34_lafette'))).toBe('belt');
    expect(feedUnit(findEmplaced('bofors_wz36'))).toBe('clip');
    expect(t92.rpm).toBeLessThan(findEmplaced('mg34_lafette').rpm / 1.5);
  });
});

describe('gun mechanism: rate of fire, belts, heat', () => {
  for (const [id, dt] of [['ckm_wz30', 1 / 60], ['mg34_lafette', 1 / 60], ['ckm_wz08', 1 / 23]] as const) {
    it(`${id} keeps its cyclic rate at ${Math.round(1 / dt)} fps`, () => {
      const spec = findEmplaced(id);
      const m = new GunMechanism(spec);
      let shots = 0;
      for (let t = 0; t < 10 - 1e-9; t += dt) {
        m.update(dt);
        while (m.canFire()) {
          if (!m.fire()) break;
          shots++;
        }
      }
      const expected = (spec.rpm / 60) * 10;
      expect(shots).toBeGreaterThanOrEqual(Math.floor(expected) - 1);
      expect(shots).toBeLessThanOrEqual(Math.ceil(expected) + 1);
      expect(emplacedInterval(spec)).toBeCloseTo(60 / spec.rpm);
    });
  }

  it('empties the belt, then a belt change takes its time (faster with an assistant) and keeps part belts', () => {
    const spec = findEmplaced('ckm_wz30');
    const m = new GunMechanism(spec);
    let fired = 0;
    for (let i = 0; i < 2000 && m.ammo > 0; i++) {
      m.update(0.2);
      if (m.fire()) fired++;
    }
    expect(fired).toBe(spec.beltRounds);
    expect(m.canFire()).toBe(false);
    expect(m.startReload(false)).toBe(true);
    m.update(spec.beltChangeS - 0.1);
    expect(m.ammo).toBe(0);
    m.update(0.2);
    expect(m.ammo).toBe(spec.beltRounds);
    expect(m.belts).toBe(spec.spareBelts - 1);
    // half a belt, then change with an assistant: faster, and the part belt is not thrown away
    for (let i = 0; i < 125; i++) {
      m.update(0.2);
      m.fire();
    }
    const before = m.rounds;
    expect(m.startReload(true)).toBe(true);
    m.update(spec.beltChangeS * 0.6 + 0.05);
    expect(m.busy).toBe(null);
    expect(m.ammo).toBe(spec.beltRounds);
    expect(m.rounds + m.partial).toBe(before);
  });

  it('a water jacket boils after a few hundred rounds and lasts for thousands', () => {
    const spec = findEmplaced('ckm_wz30');
    const h = newHeat(spec);
    for (let i = 0; i < 250; i++) heatShot(spec, h);
    expect(h.tempC).toBeLessThan(100);
    expect(h.waterL).toBe(spec.waterL);
    for (let i = 0; i < 750; i++) heatShot(spec, h);
    expect(h.tempC).toBe(100);
    expect(h.waterL).toBeLessThan(spec.waterL);
    expect(h.waterL).toBeGreaterThan(spec.waterL * 0.5);
    for (let i = 0; i < 3000; i++) heatShot(spec, h);
    expect(h.waterL).toBe(0);
    // dry: the barrel heats fast now
    const t = h.tempC;
    for (let i = 0; i < 50; i++) heatShot(spec, h);
    expect(h.tempC - t).toBeGreaterThan(60);
  });

  it('an MG 34 barrel needs changing after about 250 rounds of hard firing; a change brings a cool one', () => {
    const spec = findEmplaced('mg34_lafette');
    const m = new GunMechanism(spec);
    // 250 rounds in bursts of 50 with short pauses
    for (let b = 0; b < 5; b++) {
      for (let i = 0; i < 50; i++) {
        m.update(emplacedInterval(spec));
        m.fire();
      }
      m.release();
      m.update(2);
    }
    expect(m.heat.tempC).toBeGreaterThan(BARREL_WARN_C - 60);
    expect(m.heat.tempC).toBeLessThan(650);
    for (let i = 0; i < 40; i++) {
      m.update(emplacedInterval(spec));
      m.fire();
    }
    expect(m.needsService).toBe(true);
    const hot = m.heat.tempC;
    expect(m.startService()).toBe(true);
    m.update(spec.serviceS + 0.1);
    expect(m.heat.tempC).toBeLessThan(60);
    // the hot barrel lies in the case, cooling
    expect(Math.max(...m.heat.spares)).toBeGreaterThan(hot * 0.8);
    coolHeat(spec, m.heat, 300);
    expect(Math.max(...m.heat.spares)).toBeLessThan(hot * 0.1 + 20);
  });
});

describe('traverse and elevation limits', () => {
  it('clamps the lay to the mount', () => {
    const s = findEmplaced('mg34_lafette');
    expect(clampAim(s, 50 * DEG, 0).yaw).toBeCloseTo(s.traverseDeg * DEG);
    expect(clampAim(s, -50 * DEG, 0).yaw).toBeCloseTo(-s.traverseDeg * DEG);
    expect(clampAim(s, 10 * DEG, 0).yaw).toBeCloseTo(10 * DEG);
    // wraps: 350 degrees is -10
    expect(clampAim(s, 350 * DEG, 0).yaw).toBeCloseTo(-10 * DEG);
    expect(clampAim(s, 0, 40 * DEG).pitch).toBeCloseTo(s.elevMaxDeg * DEG);
    expect(clampAim(s, 0, -40 * DEG).pitch).toBeCloseTo(s.elevMinDeg * DEG);
    expect(inArc(s, 25 * DEG)).toBe(true);
    expect(inArc(s, 45 * DEG)).toBe(false);
    expect(inArc(s, 40 * DEG, 15)).toBe(true);
    const aa = { ...s, traverseDeg: 180 };
    expect(clampAim(aa, 170 * DEG, 0).yaw).toBeCloseTo(170 * DEG);
    expect(inArc(aa, Math.PI)).toBe(true);
  });

  it('the entity lays within its arc and puts the muzzle toward its facing', () => {
    const spec = findEmplaced('ckm_wz30');
    // facing east: compass 90 = game yaw -90 deg
    const g = new EmplacedGun(spec, new Vector3(10, 0, 5), -90 * DEG);
    const m = g.muzzle();
    expect(m.x).toBeGreaterThan(10.5);
    expect(Math.abs(m.z - 5)).toBeLessThan(0.1);
    expect(m.y).toBeGreaterThan(0.3);
    g.setAim(80 * DEG, 30 * DEG);
    expect(g.wantYaw).toBeCloseTo(spec.traverseDeg * DEG);
    expect(g.wantPitch).toBeCloseTo(spec.elevMaxDeg * DEG);
    // the gunner sits behind the gun (west of it when it faces east)
    expect(g.seatWorld().x).toBeLessThan(10);
  });

  it('crew register: a soldier serves one gun; the assistant takes over when the gunner leaves', () => {
    const spec = findEmplaced('ckm_wz08');
    const g = new EmplacedGun(spec, new Vector3(0, 0, 0), 0);
    const h = new EmplacedGun(spec, new Vector3(20, 0, 0), 0);
    const a = new Soldier(Faction.Poland, InfantryClass.MachineGunner);
    const b = new Soldier(Faction.Poland, InfantryClass.Rifleman);
    expect(g.man(a, 'gunner')).toBe(true);
    expect(h.man(a, 'gunner')).toBe(false);
    expect(g.man(b, 'gunner')).toBe(false);
    expect(g.man(b, 'loader')).toBe(true);
    expect(gunOf(a)).toBe(g);
    g.unman(a);
    expect(gunOf(a)).toBeUndefined();
    expect(g.gunner).toBe(b);
    expect(g.loader).toBe(null);
  });
});

describe('gunner target choice', () => {
  const at = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
  let n = 1000;
  const man = (f: Faction, p: Vector3): Combatant => ({ id: n++, kind: 'soldier', faction: f, alive: true, name: 'x', center: p, boundRadius: 1 } as unknown as Combatant);
  const tank = (f: Faction, p: Vector3): Combatant => ({ id: n++, kind: 'tank', faction: f, alive: true, name: 't', center: p, boundRadius: 3 } as unknown as Combatant);
  const lorry = (f: Faction, p: Vector3, seats: (boolean | null)[]): Combatant => ({ id: n++, kind: 'vehicle', faction: f, alive: true, name: 'v', center: p, boundRadius: 3, seats } as unknown as Combatant);
  const gun = { spec: findEmplaced('ckm_wz30'), facing: 0 }; // facing north (-Z)
  const eye = at(0, 0.6, 0);
  const open = { visibility: 2000, los: () => true };

  it('takes the nearest enemy inside the arc, ignoring friends, armour and empty vehicles', () => {
    const far = man(Faction.Germany, at(0, 0.9, -300));
    const near = man(Faction.Germany, at(10, 0.9, -120));
    const friend = man(Faction.Poland, at(0, 0.9, -30));
    const pz = tank(Faction.Germany, at(0, 1.5, -40));
    const empty = lorry(Faction.Germany, at(-5, 1, -50), [null, null]);
    expect(chooseTarget(gun, eye, Faction.Poland, [far, near, friend, pz, empty], open)).toBe(near);
  });

  it('does not engage outside its traverse or beyond what can be seen', () => {
    const behind = man(Faction.Germany, at(0, 0.9, 60));
    const side = man(Faction.Germany, at(-80, 0.9, -20)); // 76 degrees off the facing
    const hidden = man(Faction.Germany, at(0, 0.9, -50));
    const misty = man(Faction.Germany, at(0, 0.9, -400));
    const los = (_a: Vector3, b: Vector3): boolean => Math.abs(b.z + 50) > 0.01;
    expect(chooseTarget(gun, eye, Faction.Poland, [behind, side, hidden], { visibility: 2000, los })).toBe(null);
    expect(chooseTarget(gun, eye, Faction.Poland, [misty], { visibility: 300, los: () => true })).toBe(null);
    expect(chooseTarget(gun, eye, Faction.Poland, [misty], open)).toBe(misty);
  });

  it('prefers men bunched together and a manned lorry, and holds on to its target', () => {
    const lone = man(Faction.Germany, at(0, 0.9, -100));
    const group = [man(Faction.Germany, at(30, 0.9, -120)), man(Faction.Germany, at(33, 0.9, -122)), man(Faction.Germany, at(28, 0.9, -117)), man(Faction.Germany, at(31, 0.9, -125))];
    const pick = chooseTarget(gun, eye, Faction.Poland, [lone, ...group], open);
    expect(group).toContain(pick);
    const truck = lorry(Faction.Germany, at(0, 1, -110), [true, null]);
    const single = man(Faction.Germany, at(0, 0.9, -100));
    expect(chooseTarget(gun, eye, Faction.Poland, [single, truck], open)).toBe(truck);
    // current target held unless another is much closer
    const a = man(Faction.Germany, at(-20, 0.9, -200));
    const b = man(Faction.Germany, at(20, 0.9, -180));
    expect(chooseTarget(gun, eye, Faction.Poland, [a, b], { ...open, current: a })).toBe(a);
  });

  it('an anti-aircraft mount engages aircraft; a machine gun on the ground does not', () => {
    const plane = { id: n++, kind: 'aircraft', faction: Faction.Germany, alive: true, name: 'Ju 87', center: at(0, 400, -300), boundRadius: 8 } as unknown as Combatant;
    expect(chooseTarget(gun, eye, Faction.Poland, [plane], open)).toBe(null);
    const aa = { spec: { ...findEmplaced('ckm_wz30'), antiAircraft: true, traverseDeg: 180, aiRange: 1500 }, facing: 0 };
    expect(chooseTarget(aa, eye, Faction.Poland, [plane], open)).toBe(plane);
  });

  it('the crew sense being flanked: enemies close outside the arc, or right at the gun', () => {
    const pivot = at(0, 0, 0);
    expect(flanked(gun, pivot, Faction.Poland, [man(Faction.Germany, at(0, 0.9, -25))], () => true)).toBe(false);
    expect(flanked(gun, pivot, Faction.Poland, [man(Faction.Germany, at(22, 0.9, 5))], () => true)).toBe(true);
    expect(flanked(gun, pivot, Faction.Poland, [man(Faction.Germany, at(0, 0.9, -5))], () => true)).toBe(true);
    expect(flanked(gun, pivot, Faction.Poland, [man(Faction.Germany, at(22, 0.9, 5))], () => false)).toBe(false);
  });
});
