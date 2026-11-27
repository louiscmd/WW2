import { describe, expect, it } from 'vitest';
import { GroundKind, newWheeledDamage, newWheeledDrive, repairWheeled, stepWheeled, WHEELED } from '../src/sim/vehicles';

const run = (id: string, seconds: number, ground: GroundKind, throttle = 1, steer = 0) => {
  const s = WHEELED.find((v) => v.id === id)!;
  const d = newWheeledDrive(s);
  d.engineOn = true;
  d.fuel = s.fuelL;
  const dmg = newWheeledDamage();
  let dist = 0;
  let heading = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    dist += stepWheeled(s, d, dmg, { throttle, steer, brake: false }, ground, 0, 1 / 60);
    heading += d.yawRate / 60;
  }
  return { s, d, dmg, dist, heading };
};

describe('wheeled vehicles', () => {
  for (const s of WHEELED) {
    it(`${s.name} reaches its road speed and is slower off-road`, () => {
      const road = run(s.id, 120, 'road');
      expect(road.d.speed * 3.6).toBeGreaterThan(s.maxRoadKmh * 0.93);
      expect(road.d.speed * 3.6).toBeLessThan(s.maxRoadKmh * 1.03);
      const field = run(s.id, 120, 'field');
      expect(field.d.speed).toBeLessThan(road.d.speed * 0.85);
      expect(run(s.id, 120, 'sand').d.speed).toBeLessThan(field.d.speed);
    });
  }

  it('uses roughly the rated fuel on the road at moderate speed', () => {
    const s = WHEELED.find((v) => v.id === 'pf621')!;
    const d = newWheeledDrive(s);
    d.engineOn = true;
    d.fuel = s.fuelL;
    const dmg = newWheeledDamage();
    let dist = 0;
    for (let t = 0; t < 600; t += 1 / 30) {
      const throttle = d.speed < 15 ? 1 : 0.35; // hold about 54 km/h
      dist += stepWheeled(s, d, dmg, { throttle, steer: 0, brake: false }, 'road', 0, 1 / 30);
    }
    const per100 = ((s.fuelL - d.fuel) / dist) * 100000;
    expect(per100).toBeGreaterThan(s.litresPer100 * 0.5);
    expect(per100).toBeLessThan(s.litresPer100 * 1.6);
  });

  it('turns on about its turning circle at walking pace', () => {
    const s = WHEELED.find((v) => v.id === 'pf508')!;
    const d = newWheeledDrive(s);
    d.engineOn = true;
    const dmg = newWheeledDamage();
    for (let t = 0; t < 20; t += 1 / 60) stepWheeled(s, d, dmg, { throttle: d.speed < 1.4 ? 0.5 : 0, steer: 1, brake: false }, 'road', 0, 1 / 60);
    const radius = Math.abs(d.speed / d.yawRate);
    expect(radius).toBeGreaterThan(s.turnRadius * 0.8);
    expect(radius).toBeLessThan(s.turnRadius * 1.5);
  });

  it('brakes to a stop and does not roll back on level ground', () => {
    const s = WHEELED.find((v) => v.id === 'opelblitz')!;
    const d = newWheeledDrive(s);
    d.engineOn = true;
    d.speed = 15;
    const dmg = newWheeledDamage();
    let dist = 0;
    for (let t = 0; t < 10; t += 1 / 60) dist += stepWheeled(s, d, dmg, { throttle: 0, steer: 0, brake: true }, 'road', 0, 1 / 60);
    expect(d.speed).toBe(0);
    expect(dist).toBeGreaterThan(10);
    expect(dist).toBeLessThan(40);
  });

  it('stops when the engine is wrecked or out of fuel; field repair restores it', () => {
    const s = WHEELED.find((v) => v.id === 'horch901')!;
    const d = newWheeledDrive(s);
    d.engineOn = true;
    const dmg = newWheeledDamage();
    dmg.engine = 0;
    for (let t = 0; t < 5; t += 1 / 60) stepWheeled(s, d, dmg, { throttle: 1, steer: 0, brake: false }, 'road', 0, 1 / 60);
    expect(d.speed).toBe(0);
    expect(repairWheeled(dmg, 0.5)).toBe(true);
    for (let t = 0; t < 5; t += 1 / 60) stepWheeled(s, d, dmg, { throttle: 1, steer: 0, brake: false }, 'road', 0, 1 / 60);
    expect(d.speed).toBeGreaterThan(3);
    d.fuel = 0;
    d.speed = 0;
    for (let t = 0; t < 5; t += 1 / 60) stepWheeled(s, d, dmg, { throttle: 1, steer: 0, brake: false }, 'road', 0, 1 / 60);
    expect(d.speed).toBe(0);
  });

  it('a flat tyre slows the vehicle', () => {
    const good = run('pf621', 60, 'road');
    const s = good.s;
    const d = newWheeledDrive(s);
    d.engineOn = true;
    const dmg = newWheeledDamage();
    dmg.tyres[2] = 0;
    for (let t = 0; t < 60; t += 1 / 60) stepWheeled(s, d, dmg, { throttle: 1, steer: 0, brake: false }, 'road', 0, 1 / 60);
    expect(d.speed).toBeLessThan(good.d.speed);
  });
});
