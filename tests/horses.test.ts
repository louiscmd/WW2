import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Faction, findMunition } from '../src/sim/ballistics';
import { InfantryClass } from '../src/sim/infantry';
import {
  canFireMounted, effectiveGait, GAIT_SPEED, Gait, gaitForSpeed, HORSE_PL, horsesOnMap, horsesWanted, horseZone, newHorseDrive, shiftGait, slopeFactor, stepHorse, turnRadius,
} from '../src/sim/horses';
import { Horse, parseHorseHitBoxes, RIDER_HIP } from '../src/entities/horse';
import { Soldier } from '../src/entities/soldier';
import { isThreat } from '../src/ai/soldierAI';
import type { BattleContext } from '../src/entities/types';

function run(gait: Gait, seconds: number, gallop = false, slope = 0) {
  const d = newHorseDrive();
  for (let t = 0; t < seconds; t += 0.05) stepHorse(HORSE_PL, d, { gait, turn: 0, gallop }, 'road', slope, 0.05);
  return d;
}

describe('horse drive', () => {
  it('settles at the speed of each gait', () => {
    expect(run('walk', 6).speed).toBeCloseTo(GAIT_SPEED.walk, 1);
    expect(run('trot', 6).speed).toBeCloseTo(GAIT_SPEED.trot, 1);
    expect(run('canter', 8).speed).toBeCloseTo(GAIT_SPEED.canter, 1);
    expect(run('canter', 8, true).speed).toBeCloseTo(GAIT_SPEED.gallop, 1);
    expect(GAIT_SPEED).toMatchObject({ walk: 1.7, trot: 4, canter: 7, gallop: 12 });
  });

  it('picks up speed over seconds, not at once', () => {
    const d = run('canter', 1, true);
    expect(d.speed).toBeGreaterThan(1.5);
    expect(d.speed).toBeLessThan(5);
  });

  it('tires at the gallop, drops to the canter when blown and recovers at a walk', () => {
    const d = run('canter', HORSE_PL.gallopS + 10, true);
    expect(d.blown).toBe(true);
    expect(effectiveGait(d, { gait: 'canter', turn: 0, gallop: true })).toBe('canter');
    expect(d.speed).toBeLessThan(GAIT_SPEED.canter + 0.5);
    for (let t = 0; t < 40; t += 0.05) stepHorse(HORSE_PL, d, { gait: 'walk', turn: 0, gallop: false }, 'road', 0, 0.05);
    expect(d.stamina).toBeGreaterThan(0.5);
    expect(d.blown).toBe(false);
  });

  it('a lame horse goes no faster than a trot', () => {
    const d = newHorseDrive();
    d.lame = true;
    for (let t = 0; t < 10; t += 0.05) stepHorse(HORSE_PL, d, { gait: 'canter', turn: 0, gallop: true }, 'road', 0, 0.05);
    expect(d.speed).toBeCloseTo(GAIT_SPEED.trot, 1);
  });

  it('turns without strafing, on a radius that grows with speed', () => {
    expect(turnRadius(GAIT_SPEED.walk)).toBeLessThan(turnRadius(GAIT_SPEED.trot));
    expect(turnRadius(GAIT_SPEED.trot)).toBeLessThan(turnRadius(GAIT_SPEED.canter));
    expect(turnRadius(GAIT_SPEED.canter)).toBeLessThan(turnRadius(GAIT_SPEED.gallop));
    expect(turnRadius(GAIT_SPEED.gallop)).toBeGreaterThan(15);
    expect(turnRadius(GAIT_SPEED.gallop)).toBeLessThan(40);
    // right rein: clockwise from above (yaw decreasing)
    const d = newHorseDrive();
    for (let t = 0; t < 2; t += 0.05) stepHorse(HORSE_PL, d, { gait: 'trot', turn: 1, gallop: false }, 'road', 0, 0.05);
    expect(d.yawRate).toBeLessThan(0);
  });

  it('slows on steep slopes and soft going', () => {
    expect(slopeFactor(0)).toBe(1);
    expect(slopeFactor(0.4)).toBeLessThan(0.5);
    expect(slopeFactor(0.8)).toBe(0);
    expect(run('canter', 8, false, 0.4).speed).toBeLessThan(4);
    const d = newHorseDrive();
    for (let t = 0; t < 8; t += 0.05) stepHorse(HORSE_PL, d, { gait: 'canter', turn: 0, gallop: false }, 'mud', 0, 0.05);
    expect(d.speed).toBeLessThan(5);
  });

  it('W / S step through the gaits', () => {
    expect(shiftGait('idle', 1)).toBe('walk');
    expect(shiftGait('canter', 1)).toBe('gallop');
    expect(shiftGait('gallop', 1)).toBe('gallop');
    expect(shiftGait('walk', -1)).toBe('idle');
    expect(shiftGait('idle', -1)).toBe('idle');
  });
});

describe('cavalry rules', () => {
  it('horses for the Poles only, on the cavalry maps of infantry battles', () => {
    for (const m of ['mokra', 'bzura', 'kock', 'wizna', 'countryside'] as const) expect(horsesOnMap(m, 'infantry')).toBe(true);
    expect(horsesOnMap('westerplatte', 'infantry')).toBe(false);
    expect(horsesOnMap('warsaw', 'infantry')).toBe(false);
    expect(horsesOnMap('mokra', 'tank')).toBe(false);
    expect(horsesWanted(Faction.Germany, 'base')).toBe(0);
    expect(horsesWanted(Faction.Poland, 'position')).toBe(2);
    expect(horsesWanted(Faction.Poland, 'base')).toBe(6); // two plus the hitching line
    expect(horsesWanted(Faction.Poland, 'airfield')).toBe(0);
  });

  it('pistol, sub-machine gun and carbine from the saddle; no machine gun, AT rifle or scope', () => {
    expect(canFireMounted('pistol')).toBe(true);
    expect(canFireMounted('smg')).toBe(true);
    expect(canFireMounted('rifle')).toBe(true);
    expect(canFireMounted('lmg')).toBe(false);
    expect(canFireMounted('atRifle')).toBe(false);
    expect(canFireMounted('rifle', true)).toBe(false);
  });

  it('hit zones from the model names', () => {
    expect(horseZone('leg_FL')).toBe('leg');
    expect(horseZone('legs')).toBe('leg');
    expect(horseZone('head')).toBe('head');
    expect(horseZone('neck')).toBe('neck');
    expect(horseZone('body')).toBe('body');
  });

  it('reads the model hit boxes (half extents or full sizes)', () => {
    const a = parseHorseHitBoxes(JSON.stringify([{ zone: 'body', c: [0, 1.2, 0], h: [0.3, 0.3, 0.8] }]));
    expect(a?.[0].h.z).toBeCloseTo(0.8);
    const b = parseHorseHitBoxes([{ zone: 'head', c: [0, 1.7, -1.2], size: [0.2, 0.3, 0.6] }]);
    expect(b?.[0].h.y).toBeCloseTo(0.15);
    expect(parseHorseHitBoxes('nonsense')).toBeNull();
  });
});

describe('the horse and its rider', () => {
  const ground = { heightAt: () => 0, groundAt: () => 0, overlapsFootprint: () => null };
  const ctx = {
    time: 0, realism: 'standard', world: { col: ground, terrain: { waterLevel: -5, minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000, surface: () => 'road' }, insideBuilding: () => false },
    effects: { blood() {}, sparks() {} }, rng: { next: () => 0.5 }, combatants: () => [], reportKill() {}, reportHit() {}, isPlayer: () => false,
  } as unknown as BattleContext;

  it('puts the rider in the saddle and moves him with the horse', () => {
    const h = new Horse();
    h.place(0, 0, 0, ctx);
    const s = new Soldier(Faction.Poland, InfantryClass.Rifleman);
    expect(h.mount(s)).toBe(true);
    expect(s.mount).toBe(h);
    expect(s.pos.y + RIDER_HIP).toBeCloseTo(h.point('SADDLE').y, 3);
    // the rider's eye is about 2.3 m up, like the model's CAMERA_FP
    expect(s.eye().y).toBeGreaterThan(2.1);
    expect(s.eye().y).toBeLessThan(2.5);
    h.input.gait = 'trot';
    for (let i = 0; i < 100; i++) h.update(0.05, ctx);
    expect(h.pos.z).toBeLessThan(-5); // forward is -Z
    expect(Math.hypot(s.pos.x - h.pos.x, s.pos.z - h.pos.z)).toBeLessThan(0.2);
    expect(h.dismount(ctx)).toBe(true);
    expect(s.mount).toBeNull();
    expect(h.rider).toBeNull();
  });

  it('is no target for the AI itself, and dies with a shot to the head, throwing its rider', () => {
    const h = new Horse();
    h.place(0, 0, 0, ctx);
    expect(isThreat(h)).toBe(false);
    const s = new Soldier(Faction.Poland, InfantryClass.Rifleman);
    h.mount(s);
    const origin = new Vector3(-10, 1.72, -1.2);
    const dir = new Vector3(1, 0, 0);
    const hit = h.raycast(origin, dir, 50);
    expect(hit?.zone).toBe('head');
    const m = findMunition('792_ss');
    for (let i = 0; i < 3 && h.alive; i++) h.onProjectile(hit!, m, dir.clone().multiplyScalar(800), null, ctx);
    expect(h.alive).toBe(false);
    expect(s.mount).toBeNull();
    expect(h.rider).toBeNull();
    expect(h.raycast(origin, dir, 50)).toBeNull();
  });
});

describe('gait shown by the legs', () => {
  it('shows the gait ridden in heavy going and the nearest gait while changing speed', () => {
    expect(gaitForSpeed('trot', GAIT_SPEED.trot * 0.55)).toBe('trot'); // a trot in mud stays a trot
    expect(gaitForSpeed('gallop', 12)).toBe('gallop');
    expect(gaitForSpeed('gallop', 1.6)).toBe('walk'); // just off a standstill
    expect(gaitForSpeed('idle', 6.5)).toBe('canter'); // pulling up from the canter
    expect(gaitForSpeed('walk', 0.1, 'idle')).toBe('idle');
  });

  it('a gallop in mud tires the horse though it is slower', () => {
    const d = newHorseDrive();
    for (let t = 0; t < 20; t += 0.05) stepHorse(HORSE_PL, d, { gait: 'canter', turn: 0, gallop: true }, 'mud', 0, 0.05);
    expect(d.speed).toBeLessThan(7.5);
    expect(d.stamina).toBeLessThan(0.8);
  });
});
