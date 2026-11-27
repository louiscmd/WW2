import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { bankDeg, compassHeadingDeg, pitchDeg, quatFromHeading, Rng } from '../src/core/math';
import {
  blastDamage, Faction, findMunition, impactDamage, MUNITIONS, penetrateMaterial, simulateToRange, zeroElevation,
} from '../src/sim/ballistics';
import { applyHit, bandage, findLoadout, findWeapon, INFANTRY_CLASSES, LOADOUTS, medicTreat, newInjuryState, tickInjury, WEAPONS } from '../src/sim/infantry';
import {
  applyNonPenetration, applyPenetration, canDrive, DriveState, evaluateArmorHit, findTank, newTankDamage, stepDrive, TANKS, traverse,
} from '../src/sim/armor';
import { Mission } from '../src/sim/objectives';
import { BZURA, COUNTRYSIDE, TERRAINS, WESTERPLATTE, westerplatteTerrain } from '../src/sim/terrain';

describe('orientation helpers', () => {
  it('heading east points the nose along +X', () => {
    const q = quatFromHeading(90);
    const f = new Vector3(0, 0, -1).applyQuaternion(q);
    expect(f.x).toBeCloseTo(1, 5);
    expect(compassHeadingDeg(f)).toBeCloseTo(90, 5);
  });
  it('pitch and bank have pilot signs', () => {
    const q = quatFromHeading(0, 10, 30);
    expect(pitchDeg(new Vector3(0, 0, -1).applyQuaternion(q))).toBeCloseTo(10, 4);
    expect(bankDeg(q)).toBeCloseTo(30, 4);
  });
});

describe('ballistics', () => {
  it('7.92 s.S. slows and drops plausibly at 300 m', () => {
    const m = findMunition('792_ss');
    const p = simulateToRange(m, 760, 0, 300);
    expect(p.vel.length()).toBeGreaterThan(540);
    expect(p.vel.length()).toBeLessThan(700);
    expect(p.time).toBeGreaterThan(0.38);
    expect(p.time).toBeLessThan(0.5);
    expect(p.pos.y).toBeLessThan(-0.6); // falls below the bore line without elevation
  });
  it('a pistol bullet loses relatively more energy and drops much more than a rifle bullet', () => {
    const pistol = simulateToRange(findMunition('9x19'), 345, 0, 100);
    const rifle = simulateToRange(findMunition('792_s_pl'), 845, 0, 100);
    expect(pistol.pos.y).toBeLessThan(rifle.pos.y * 4);
  });
  it('zeroing makes the bullet cross the line of sight at the zero range', () => {
    const m = findMunition('792_s_pl');
    const e = zeroElevation(m, 845, 300);
    const p = simulateToRange(m, 845, e, 300);
    expect(Math.abs(p.pos.y)).toBeLessThan(0.02);
  });
  it('rifle bullets pass through wood planks but not a concrete bunker wall', () => {
    const m = findMunition('792_ss');
    expect(penetrateMaterial(m, 740, 'wood', 4).penetrated).toBe(true);
    expect(penetrateMaterial(m, 740, 'concrete', 40).penetrated).toBe(false);
    expect(penetrateMaterial(m, 740, 'sandbag', 60).penetrated).toBe(false);
  });
  it('impact damage keeps rifle hits serious at range', () => {
    const m = findMunition('792_ss');
    expect(impactDamage(m, 760)).toBeCloseTo(110, 3);
    expect(impactDamage(m, 400)).toBeGreaterThan(55);
  });
  it('blast damage falls off with distance', () => {
    expect(blastDamage(25, 2)).toBeGreaterThan(blastDamage(25, 12));
    expect(blastDamage(25, 200)).toBe(0);
  });
  it('every munition has sane data', () => {
    for (const m of MUNITIONS) {
      expect(m.massKg).toBeGreaterThan(0);
      expect(m.muzzleVelocity).toBeGreaterThan(0);
    }
  });
});

describe('weapons and loadouts', () => {
  it('every weapon references a known munition', () => {
    for (const w of WEAPONS) expect(() => findMunition(w.munition)).not.toThrow();
  });
  it('both factions have all seven classes with valid weapons', () => {
    for (const side of [Faction.Poland, Faction.Germany]) {
      for (const cls of INFANTRY_CLASSES) {
        const l = findLoadout(side, cls);
        expect(findWeapon(l.primary).side).toBe(side);
        if (l.secondary) expect(findWeapon(l.secondary).side).toBe(side);
      }
    }
    expect(LOADOUTS.length).toBe(14);
  });
  it('the milestone rifles exist with bolt actions and 5-round clips', () => {
    for (const id of ['kbk_wz29', 'kar98k']) {
      const w = findWeapon(id);
      expect(w.mode).toBe('bolt');
      expect(w.magazine).toBe(5);
    }
  });
});

describe('injury model', () => {
  it('a head shot with a rifle kills, a leg hit wounds and bleeds', () => {
    const a = newInjuryState();
    applyHit(a, 'head', 60);
    expect(a.dead).toBe(true);
    const b = newInjuryState();
    applyHit(b, 'leg', 60);
    expect(b.dead).toBe(false);
    expect(b.legWound).toBe(true);
    expect(b.bleedPerSecond).toBeGreaterThan(0);
  });
  it('untreated bleeding kills; a bandage stops it; a medic heals', () => {
    const s = newInjuryState();
    applyHit(s, 'torso', 70);
    let died = false;
    for (let t = 0; t < 120 && !died; t += 0.1) died = tickInjury(s, 0.1);
    expect(died).toBe(true);
    const s2 = newInjuryState();
    applyHit(s2, 'torso', 70);
    bandage(s2);
    for (let t = 0; t < 60; t += 0.1) tickInjury(s2, 0.1);
    expect(s2.dead).toBe(false);
    medicTreat(s2, 100);
    expect(s2.health).toBe(100);
  });
});

describe('armour', () => {
  const ap37 = findMunition('37_bofors_ap');
  const ap20 = findMunition('20_kwk30_ap');
  const ball = findMunition('792_ss');
  const ds = findMunition('792_ds');
  it('37 mm Bofors defeats 30 mm at short range; 20 mm does not', () => {
    expect(evaluateArmorHit(ap37, 760, 30, 0, 0.99).outcome).toBe('penetrated');
    expect(evaluateArmorHit(ap20, 700, 30, 0, 0.99).outcome).toBe('blocked');
  });
  it('sloped armour increases effective thickness and steep hits ricochet', () => {
    const flat = evaluateArmorHit(ap37, 700, 20, 0, 0.99);
    const sloped = evaluateArmorHit(ap37, 700, 20, 50, 0.99);
    expect(sloped.effectiveThicknessMm).toBeGreaterThan(flat.effectiveThicknessMm * 1.4);
    expect(evaluateArmorHit(ap37, 700, 20, 80, 0.0).outcome).toBe('ricochet');
  });
  it('rifle ball cannot hurt a Panzer II but the Polish AT rifle can', () => {
    expect(evaluateArmorHit(ball, 740, 14.5, 0, 0.99).outcome).toBe('blocked');
    expect(evaluateArmorHit(ds, 1200, 14.5, 10, 0.99).outcome).toBe('penetrated');
  });
  it('penetrations damage modules and eventually knock out the tank', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    const rng = new Rng(3);
    for (let i = 0; i < 12 && !d.destroyed; i++) applyPenetration(t, d, i % 2 ? 'hullSide' : 'turretFront', ap37, 15, rng);
    expect(d.destroyed).toBe(true);
  });
  it('a 37 mm hit on the track immobilises', () => {
    const t = findTank('7tp');
    const d = newTankDamage(t);
    applyNonPenetration(d, 'trackL', ap37);
    applyNonPenetration(d, 'trackL', ap37);
    expect(canDrive(t, d)).toBe(false);
  });
  it('drive model: tanks reach but do not exceed their road speed; the Panzer III is fastest', () => {
    const top = (id: string): number => {
      const s: DriveState = { speed: 0, yawRate: 0 };
      for (let i = 0; i < 60 * 60; i++) stepDrive(findTank(id), s, { throttle: 1, steer: 0 }, 0, false, 1, true, 1 / 60);
      return s.speed * 3.6;
    };
    for (const t of TANKS) {
      const v = top(t.id);
      expect(v).toBeGreaterThan(t.maxRoadKmh * 0.85);
      expect(v).toBeLessThanOrEqual(t.maxRoadKmh + 0.01);
    }
    expect(top('pz3e')).toBeGreaterThan(top('7tp'));
  });
  it('uphill slows the tank', () => {
    const run = (slope: number): number => {
      const s: DriveState = { speed: 0, yawRate: 0 };
      for (let i = 0; i < 60 * 30; i++) stepDrive(findTank('7tp'), s, { throttle: 1, steer: 0 }, slope, true, 1, true, 1 / 60);
      return s.speed;
    };
    expect(run(0.25)).toBeLessThan(run(0) * 0.8);
  });
  it('turret traverse respects the rate and arc', () => {
    let y = 0;
    for (let i = 0; i < 60; i++) y = traverse(y, Math.PI / 2, 18, 1 / 60);
    expect(y).toBeCloseTo((18 * Math.PI) / 180, 4);
    expect(traverse(0, 1, 1000, 1, 12)).toBeCloseTo((12 * Math.PI) / 180, 5);
  });
});

describe('mission logic', () => {
  const zone = (id: string, x: number) => ({ id, name: id, x, z: 0, radius: 20, captureTime: 20 });
  it('sequential capture: zones unlock in order and the attacker wins', () => {
    const m = new Mission({ attacker: Faction.Germany, timeLimitS: 600, tickets: { [Faction.Poland]: 100, [Faction.Germany]: 100 }, sequential: true });
    const a = m.addCapture(zone('a', 0), Faction.Poland);
    const b = m.addCapture(zone('b', 100), Faction.Poland);
    expect(b.zone!.locked).toBe(true);
    // Two Germans in zone a: neutralise (20 s / sqrt 2) then capture.
    for (let t = 0; t < 40; t += 0.5) m.update(0.5, (z) => (z.id === 'a' ? { pl: 0, de: 2 } : { pl: 0, de: 0 }));
    expect(a.done).toBe(true);
    expect(b.zone!.locked).toBe(false);
    for (let t = 0; t < 40; t += 0.5) m.update(0.5, (z) => (z.id === 'b' ? { pl: 0, de: 2 } : { pl: 0, de: 0 }));
    expect(m.result?.winner).toBe(Faction.Germany);
  });
  it('a contested zone does not change hands', () => {
    const m = new Mission({ attacker: Faction.Germany, timeLimitS: 600, tickets: { [Faction.Poland]: 100, [Faction.Germany]: 100 }, sequential: true });
    const a = m.addCapture(zone('a', 0), Faction.Poland);
    for (let t = 0; t < 60; t += 0.5) m.update(0.5, () => ({ pl: 1, de: 3 }));
    expect(a.zone!.control).toBe(-1);
    expect(a.zone!.contested).toBe(true);
  });
  it('defenders win on time or when attackers run out of tickets', () => {
    const m = new Mission({ attacker: Faction.Germany, timeLimitS: 10, tickets: { [Faction.Poland]: 100, [Faction.Germany]: 100 }, sequential: true });
    m.addCapture(zone('a', 0), Faction.Poland);
    for (let t = 0; t < 11; t += 0.5) m.update(0.5, () => ({ pl: 0, de: 0 }));
    expect(m.result?.winner).toBe(Faction.Poland);
    const m2 = new Mission({ attacker: Faction.Germany, timeLimitS: 600, tickets: { [Faction.Poland]: 100, [Faction.Germany]: 3 }, sequential: true });
    m2.addCapture(zone('a', 0), Faction.Poland);
    for (let i = 0; i < 3; i++) m2.onLoss(Faction.Germany);
    expect(m2.result?.winner).toBe(Faction.Poland);
  });
  it('destroy objectives count enemy losses with the right tag', () => {
    const m = new Mission({ attacker: Faction.Poland, timeLimitS: 600, tickets: { [Faction.Poland]: 100, [Faction.Germany]: 100 }, sequential: false });
    const o = m.addDestroy('bombers', 'Shoot down 3 bombers', Faction.Poland, 3);
    m.onLoss(Faction.Germany, 'bombers');
    m.onLoss(Faction.Germany, 'fighters');
    m.onLoss(Faction.Germany, 'bombers');
    expect(o.done).toBe(false);
    m.onLoss(Faction.Germany, 'bombers');
    expect(m.result?.winner).toBe(Faction.Poland);
  });
});

describe('terrain', () => {
  const t = westerplatteTerrain;
  it('Westerplatte: bases and objectives are on dry land, the canal and gulf are water', () => {
    for (const p of [WESTERPLATTE.polishBase, WESTERPLATTE.germanBase, WESTERPLATTE.gate, WESTERPLATTE.guardhouse1, WESTERPLATTE.barracks, WESTERPLATTE.fort]) {
      expect(t.height(p.x, p.z)).toBeGreaterThan(0.8);
    }
    expect(t.height(-640, -60)).toBeLessThan(-3); // battleship in the canal
    expect(t.height(0, -480)).toBeLessThan(-2); // gulf
    expect(t.height(-800, 0)).toBeGreaterThan(2); // Nowy Port quay
  });
  it('Bzura: the river runs between the two bases and the village is dry', () => {
    const b = TERRAINS.bzura;
    expect(b.height(BZURA.bridge.x, BZURA.bridge.z)).toBeLessThan(0);
    expect(b.height(BZURA.village.x, BZURA.village.z)).toBeGreaterThan(3);
    expect(b.height(BZURA.polishBase.x, BZURA.polishBase.z)).toBeGreaterThan(1);
  });
  it('Countryside: the airfield is flat', () => {
    const c = TERRAINS.countryside;
    const h0 = c.height(COUNTRYSIDE.airfield.x - 400, COUNTRYSIDE.airfield.z);
    const h1 = c.height(COUNTRYSIDE.airfield.x + 400, COUNTRYSIDE.airfield.z);
    expect(Math.abs(h0 - h1)).toBeLessThan(0.5);
    expect(h0).toBeGreaterThan(c.waterLevel + 5);
  });
});
