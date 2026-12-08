import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/math';
import { findMunition } from '../src/sim/ballistics';
import {
  ArmorZone, canDrive, findTank, hitExposedCommander, newTankDamage, resolveProjectileHit, tankHealth, tankStatus, TANKS,
} from '../src/sim/armor';
import { applyChargeToTank, applyHandGrenadeToTank } from '../src/sim/atGrenade';
import { findGrenade } from '../src/sim/infantry';

const ZONES: ArmorZone[] = ['hullFront', 'hullSide', 'hullRear', 'turretFront', 'turretSide', 'turretRear', 'top', 'trackL', 'trackR'];

describe('tank health bar', () => {
  it('a fresh tank is at 100 %, a destroyed one at 0, a crew-less one knocked out', () => {
    for (const t of TANKS) expect(tankHealth(t, newTankDamage(t))).toBeCloseTo(1, 6);
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    d.structure = 0;
    d.destroyed = true;
    d.cause = 'ammunition detonation';
    expect(tankHealth(t, d)).toBe(0);
    expect(tankStatus(d)).toBe('DESTROYED');
    const k = newTankDamage(t);
    k.crew = k.crew.map(() => 0);
    k.destroyed = true;
    k.cause = 'crew knocked out';
    expect(tankHealth(t, k)).toBe(0);
    expect(tankStatus(k)).toBe('KNOCKED OUT');
  });

  it('broken modules and wounded crew lower the bar', () => {
    const t = findTank('7tp');
    const d = newTankDamage(t);
    d.engine = 0;
    d.crew[0] = 0.3;
    const h = tankHealth(t, d);
    expect(h).toBeLessThan(0.95);
    expect(h).toBeGreaterThan(0.6);
  });
});

describe('rifle and MG fire against tanks', () => {
  for (const id of ['7tp', 'tks', 'pz1b', 'pz2c']) {
    it(`250 rifle and MG hits wear the ${id} down noticeably but do not destroy it`, () => {
      const t = findTank(id);
      const d = newTankDamage(t);
      const rng = new Rng(7);
      const ball = [findMunition('792_s_pl'), findMunition('792_ss')];
      for (let i = 0; i < 250; i++) {
        const zone = ZONES[i % ZONES.length];
        resolveProjectileHit(t, d, zone, ball[i % 2], 780, rng.next() * 60, rng);
      }
      expect(d.destroyed).toBe(false);
      expect(tankHealth(t, d)).toBeGreaterThan(0.3);
      expect(tankHealth(t, d)).toBeLessThan(0.95);
      expect(canDrive(t, d)).toBe(true);
      // the tracks are only chipped, never broken by bullets
      expect(Math.min(d.trackL, d.trackR)).toBeGreaterThanOrEqual(0.6);
      expect(d.crew.every((c) => c === 1)).toBe(true);
    });
  }

  it('ordinary ball never goes through tank plate, even the TKS at point-blank range', () => {
    const t = findTank('tks');
    const d = newTankDamage(t);
    const r = resolveProjectileHit(t, d, 'hullSide', findMunition('792_s_pl'), 845, 0, new Rng(3));
    expect(r.outcome).not.toBe('penetrated');
  });

  it('bullets at the front now and then crack a vision block', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    const rng = new Rng(11);
    for (let i = 0; i < 400; i++) resolveProjectileHit(t, d, i % 2 ? 'hullFront' : 'turretFront', findMunition('792_s_pl'), 780, 5, rng);
    expect(Math.min(d.visionDriver, d.visionGunner)).toBeLessThan(1);
  });

  it('armour-piercing rifle rounds (P318, DS) still badly damage light tanks', () => {
    for (const [tank, mun] of [['pz1b', '792_ds'], ['pz2c', '792_ds'], ['7tp', '792_p318'], ['tks', '792_p318']] as const) {
      const t = findTank(tank);
      const d = newTankDamage(t);
      const rng = new Rng(5);
      let through = 0;
      for (let i = 0; i < 8 && !d.destroyed; i++) {
        if (resolveProjectileHit(t, d, i % 2 ? 'hullSide' : 'turretSide', findMunition(mun), 1150, 0, rng).outcome === 'penetrated') through++;
      }
      expect(through).toBeGreaterThan(0);
      expect(tankHealth(t, d)).toBeLessThan(0.8);
    }
  });

  it('a bullet kills or badly wounds a commander standing in his hatch', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    hitExposedCommander(t, d, true, new Rng(2));
    expect(d.crew[t.crew.indexOf('commander')]).toBeLessThanOrEqual(0.25);
  });
});

describe('hand grenades against tanks', () => {
  const avgLoss = (id: string, local: { x: number; y: number; z: number }, nade: string): number => {
    const t = findTank(id);
    const g = findGrenade(nade);
    let loss = 0;
    for (let s = 1; s <= 40; s++) {
      const d = newTankDamage(t);
      applyHandGrenadeToTank(t, d, g.explosiveKg, g.fragmentation, local, new Rng(s));
      loss += 1 - tankHealth(t, d);
    }
    return loss / 40;
  };

  it('a grenade on the engine deck does more than a burst beside the hull, and much less than a bundle', () => {
    for (const id of ['7tp', 'pz1b', 'pz2c']) {
      const t = findTank(id);
      const hullTop = Math.max(0.95, t.height - t.turret[2]);
      const deck = { x: 0, y: hullTop + 0.04, z: t.length * 0.38 };
      const beside = { x: t.width / 2 + 0.7, y: 0.05, z: 0 };
      for (const nade of ['stg24', 'wz24', 'wz33']) {
        const onDeck = avgLoss(id, deck, nade);
        const nearHull = avgLoss(id, beside, nade);
        expect(onDeck).toBeGreaterThan(nearHull);
        expect(onDeck).toBeGreaterThan(0.01);
        expect(onDeck).toBeLessThan(0.12);
      }
      // the bundle on the same spot
      let bundle = 0;
      for (let s = 1; s <= 40; s++) {
        const d = newTankDamage(t);
        applyChargeToTank(t, d, 1.2, deck, new Rng(s));
        bundle += 1 - tankHealth(t, d);
      }
      expect(bundle / 40).toBeGreaterThan(avgLoss(id, deck, 'stg24') * 3);
    }
  });

  it('a grenade under a track cracks it; several are needed to break it', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    const g = findGrenade('stg24');
    const under = { x: -t.width / 2 + 0.2, y: 0.05, z: 0 };
    applyHandGrenadeToTank(t, d, g.explosiveKg, false, under, new Rng(3));
    expect(d.trackL).toBeLessThan(1);
    expect(d.trackL).toBeGreaterThan(0.6);
  });

  it('a grenade far from the tank does nothing; splinters reach an exposed commander', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    const g = findGrenade('wz33');
    const r = applyHandGrenadeToTank(t, d, g.explosiveKg, true, { x: 6, y: 0.05, z: 0 }, new Rng(1));
    expect(r.none).toBe(true);
    expect(d).toEqual(newTankDamage(t));
    let hit = 0;
    for (let s = 1; s <= 30; s++) {
      const e = newTankDamage(t);
      applyHandGrenadeToTank(t, e, g.explosiveKg, true, { x: 1.5, y: 0.05, z: 0 }, new Rng(s), true);
      if (e.crew[t.crew.indexOf('commander')] < 1) hit++;
    }
    expect(hit).toBeGreaterThan(5);
  });
});
