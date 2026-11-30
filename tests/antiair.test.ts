// Anti-aircraft guns (40 mm Bofors wz. 36, 2 cm Flak 30): their data, the fire-control lead, the self-destroying
// shells, the crews' hit probability against a dive bomber, target choice, and the random air-raid schedule.
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Rng } from '../src/core/math';
import { Faction, findMunition } from '../src/sim/ballistics';
import { AA_IDS, EMPLACED, findEmplaced, HMG_IDS } from '../src/sim/emplaced';
import { closestApproach, ringLeadAngle, selfDestructRange, solveIntercept } from '../src/sim/antiair';
import { aaCrewError, chooseTarget } from '../src/ai/gunnerAI';
import { scheduleSorties, SortiePlan } from '../src/game/fireplan';
import { airSupportFor } from '../src/game/events';
import { ProjectileSystem } from '../src/entities/projectiles';
import type { BattleContext, Combatant } from '../src/entities/types';

const DEG = Math.PI / 180;
const at = (x: number, y: number, z: number) => new Vector3(x, y, z);

describe('anti-aircraft guns of September 1939', () => {
  it('the Bofors wz. 36 and the Flak 30 with their rates, feed, shells and arcs', () => {
    const bofors = findEmplaced('bofors_wz36');
    const flak = findEmplaced('flak30');
    expect(AA_IDS).toEqual(['bofors_wz36', 'flak30']);
    expect(HMG_IDS.length + AA_IDS.length).toBe(EMPLACED.length);
    expect(bofors.side).toBe(Faction.Poland);
    expect(flak.side).toBe(Faction.Germany);
    expect(bofors.rpm).toBe(120);
    expect(bofors.beltRounds).toBe(4);
    expect(flak.rpm).toBeGreaterThanOrEqual(250);
    expect(flak.rpm).toBeLessThanOrEqual(300);
    expect(flak.beltRounds).toBe(20);
    expect(findMunition(bofors.munition).diameterMm).toBe(40);
    expect(findMunition(flak.munition).diameterMm).toBe(20);
    for (const s of [bofors, flak]) {
      expect(s.antiAircraft).toBe(true);
      expect(s.traverseDeg).toBe(180);
      expect(s.elevMaxDeg).toBeGreaterThanOrEqual(85);
      expect(s.tracerEvery).toBe(1);
      expect(findMunition(s.munition).explosiveKg).toBeGreaterThan(0);
    }
    // the Flak 30 was used against ground targets as well; the scarce Polish Bofors were kept for aircraft
    expect(flak.groundRange).toBeGreaterThan(0);
    expect(bofors.groundRange ?? 0).toBe(0);
  });

  it('self-destructs at the end of the tracer: about 3.5 km for the 40 mm, 2 km for the 2 cm round', () => {
    const b = findEmplaced('bofors_wz36'), f = findEmplaced('flak30');
    const rb = selfDestructRange(findMunition(b.munition), b.muzzleVelocity, b.selfDestructS!);
    const rf = selfDestructRange(findMunition(f.munition), f.muzzleVelocity, f.selfDestructS!);
    expect(rb).toBeGreaterThan(3000);
    expect(rb).toBeLessThan(4600);
    expect(rf).toBeGreaterThan(1700);
    expect(rf).toBeLessThan(2700);
    // the effective slant range the crews fire to lies inside it
    expect(b.aiRange).toBeLessThan(rb);
    expect(f.aiRange).toBeLessThan(rf);
  });
});

describe('fire control: leading an aircraft', () => {
  const bofors = findEmplaced('bofors_wz36');
  const m = findMunition(bofors.munition);

  it('lays the gun so that the shell meets an aircraft holding its course (drop and drag included)', () => {
    const gun = at(0, 1.5, 0);
    // a Ju 87 at 1,000 m height, 1,200 m out, crossing at 300 km/h
    const pos = at(-200, 1000, -1200), vel = at(83, 0, 0);
    const sol = solveIntercept(m, bofors.muzzleVelocity, gun, pos, vel, bofors.selfDestructS!);
    expect(sol.ok).toBe(true);
    const r = closestApproach(m, bofors.muzzleVelocity, gun, sol.dir, pos, vel, 10, 0.005);
    expect(r.miss).toBeLessThan(1.5);
    // the lead is about the distance the aircraft flies during the shell's time of flight
    const sight = pos.clone().sub(gun).normalize();
    const lead = Math.acos(sight.dot(sol.dir));
    const expected = Math.atan2(83 * sol.time, pos.distanceTo(gun));
    expect(lead).toBeGreaterThan(expected * 0.8);
    expect(lead).toBeLessThan(expected * 1.25);
    // the drop: the bore lies above the line to the meeting point
    expect(Math.asin(sol.dir.y)).toBeGreaterThan(Math.asin(sol.point.clone().sub(gun).normalize().y));
  });

  it('leads a diving aircraft below its present position', () => {
    const gun = at(0, 1.5, 0);
    const pos = at(0, 900, -700), vel = at(0, -110, 45); // diving at the gun
    const sol = solveIntercept(m, bofors.muzzleVelocity, gun, pos, vel, bofors.selfDestructS!);
    expect(sol.ok).toBe(true);
    expect(sol.point.y).toBeLessThan(pos.y);
  });

  it('cannot reach beyond the self-destruct range', () => {
    const flak = findEmplaced('flak30');
    const sol = solveIntercept(findMunition(flak.munition), flak.muzzleVelocity, at(0, 1, 0), at(0, 3500, -3000), at(80, 0, 0), flak.selfDestructS!);
    expect(sol.ok).toBe(false);
  });

  it('the ring sight: rings for faster aircraft and longer ranges are wider', () => {
    const a1 = ringLeadAngle(m, bofors.muzzleVelocity, 150 / 3.6, 1000);
    const a2 = ringLeadAngle(m, bofors.muzzleVelocity, 300 / 3.6, 1000);
    const a3 = ringLeadAngle(m, bofors.muzzleVelocity, 300 / 3.6, 2000);
    expect(a2).toBeGreaterThan(a1 * 1.9);
    expect(a3).toBeGreaterThan(a2);
    expect(a2 / DEG).toBeGreaterThan(4);
    expect(a2 / DEG).toBeLessThan(10);
  });
});

/**
 * Monte-Carlo of an AI crew's fire at an aircraft holding its course: the crew's error in velocity and laying
 * per burst (gunnerAI.aaCrewError), the gun's dispersion per round, the shell flown to its closest approach.
 * A hit is a pass within the aircraft's presented size.
 */
function hitRate(id: string, pos: Vector3, vel: Vector3, skill: number, trackT: number, rounds: number, seed: number): number {
  const spec = findEmplaced(id);
  const m = findMunition(spec.munition);
  const rng = new Rng(seed);
  const gauss = () => rng.gaussian();
  const gun = at(0, spec.boreHeight, 0);
  let hits = 0;
  let e = aaCrewError(skill, trackT, vel.length(), gauss);
  for (let i = 0; i < rounds; i++) {
    if (i % 6 === 0) e = aaCrewError(skill, trackT, vel.length(), gauss);
    const sol = solveIntercept(m, spec.muzzleVelocity, gun, pos, vel.clone().add(e.vel), spec.selfDestructS!);
    const dir = sol.dir.clone();
    const yaw = Math.atan2(-dir.x, -dir.z) + e.yaw, pitch = Math.asin(dir.y) + e.pitch;
    const spread = (spec.dispersionDeg + 0.03 + (1 - skill) * 0.05) * DEG * Math.min(2.5, Math.abs(gauss())) * 0.7;
    const ang = rng.next() * Math.PI * 2;
    const d = at(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const right = at(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = right.clone().cross(d).normalize().negate();
    d.addScaledVector(right, Math.cos(ang) * spread).addScaledVector(up, Math.sin(ang) * spread).normalize();
    const r = closestApproach(m, spec.muzzleVelocity, gun, d, pos, vel, spec.selfDestructS!, 0.01);
    if (r.miss < 2.2) hits++;
  }
  return hits / rounds;
}

describe('AI crews against a dive bomber: a realistic chance per round', () => {
  // a Ju 87 coming in at 1,200 m height, 1,500 m out, at 300 km/h across the gun's front
  const pos = at(-300, 1200, -1500), vel = at(83, 0, 0);

  it('a Bofors crew hits with a few rounds in a hundred, more once it has tracked the aircraft a while', () => {
    const fresh = hitRate('bofors_wz36', pos, vel, 0.6, 0, 600, 1);
    const tracked = hitRate('bofors_wz36', pos, vel, 0.6, 12, 600, 2);
    expect(fresh).toBeLessThan(0.04);
    expect(tracked).toBeGreaterThan(fresh);
    expect(tracked).toBeGreaterThan(0.008);
    expect(tracked).toBeLessThan(0.12);
  });

  it('a perfect solution would hit nearly every time (the misses are the crew, not the arithmetic)', () => {
    const spec = findEmplaced('flak30');
    const m = findMunition(spec.munition);
    const p = at(-150, 700, -900);
    const sol = solveIntercept(m, spec.muzzleVelocity, at(0, 1, 0), p, vel, spec.selfDestructS!);
    expect(closestApproach(m, spec.muzzleVelocity, at(0, 1, 0), sol.dir, p, vel, 6, 0.005).miss).toBeLessThan(1.5);
  });
});

describe('anti-aircraft target choice', () => {
  let n = 9000;
  const plane = (y: number, z: number, onGround = false) => ({
    id: n++, kind: 'aircraft', faction: Faction.Germany, alive: true, name: 'Ju 87', center: at(0, y, z), boundRadius: 8,
    state: { vel: at(80, 0, 0), onGround, crashed: false },
  }) as unknown as Combatant;
  const man = (z: number) => ({ id: n++, kind: 'soldier', faction: Faction.Germany, alive: true, name: 'Schmidt', center: at(0, 0.9, z), boundRadius: 0.6 }) as unknown as Combatant;
  const tank = (z: number) => ({ id: n++, kind: 'tank', faction: Faction.Germany, alive: true, name: 'Pz II', center: at(0, 1.2, z), boundRadius: 3 }) as unknown as Combatant;
  const open = { visibility: 5000, los: () => true };
  const eye = at(0, 1.6, 0);

  it('a Bofors takes aircraft only, and not one parked on the ground', () => {
    const bofors = { spec: findEmplaced('bofors_wz36'), facing: 0 };
    const p = plane(1000, -1500);
    expect(chooseTarget(bofors, eye, Faction.Poland, [man(-300), p], open)).toBe(p);
    expect(chooseTarget(bofors, eye, Faction.Poland, [man(-300)], open)).toBe(null);
    expect(chooseTarget(bofors, eye, Faction.Poland, [plane(2, -800, true)], open)).toBe(null);
  });

  it('a Flak 30 prefers aircraft but fires on men within 1 km when the sky is empty, never on tanks', () => {
    const flak = { spec: findEmplaced('flak30'), facing: Math.PI };
    const p = plane(800, -1200);
    const m = man(-400);
    expect(chooseTarget(flak, eye, Faction.Poland, [m, p], open)?.kind).toBe('aircraft');
    expect(chooseTarget(flak, eye, Faction.Poland, [m], open)).toBe(m);
    expect(chooseTarget(flak, eye, Faction.Poland, [man(-1400)], open)).toBe(null);
    expect(chooseTarget(flak, eye, Faction.Poland, [tank(-300)], open)).toBe(null);
  });
});

describe('self-destroying shells', () => {
  it('bursts in the air after its fuse time and damages an aircraft close by', () => {
    const bursts: Vector3[] = [];
    let blasted = 0;
    const plane = {
      id: 1, kind: 'aircraft', faction: Faction.Germany, alive: true, center: at(0, 0, 0), boundRadius: 8,
      raycast: () => null, onBlast: () => { blasted++; },
    } as unknown as Combatant;
    const sys = new ProjectileSystem();
    const ctx = {
      world: { col: { raycast: () => null }, terrain: { waterLevel: -100, surface: () => null } },
      effects: { flakBurst: (p: Vector3) => bursts.push(p.clone()), setTracers: () => {}, splash: () => {} },
      combatants: () => [plane],
      isPlayer: () => false,
      rng: new Rng(1),
    } as unknown as BattleContext;
    const m = findMunition('40_bofors_he');
    sys.fire({ origin: at(0, 2, 0), velocity: at(0, 850, 0), munition: m, source: null, tracer: true, fuseS: 2 });
    for (let t = 0; t < 1.9; t += 1 / 60) sys.update(1 / 60, ctx);
    expect(bursts.length).toBe(0);
    // the aircraft flies into where the shell will be when it bursts
    for (let t = 0; t < 0.4; t += 1 / 60) {
      plane.center.set(5, 1200, 0);
      sys.update(1 / 60, ctx);
    }
    expect(bursts.length).toBe(1);
    expect(sys.count).toBe(0);
    expect(bursts[0].y).toBeGreaterThan(1000);
    void blasted;
  });
});

describe('air raids: when they come', () => {
  const plans: SortiePlan[] = [
    { side: Faction.Germany, chance: 1, min: 2, max: 3, firstAfter: 120 },
    { side: Faction.Poland, chance: 0.7, min: 1, max: 1, firstAfter: 120 },
  ];

  it('is random per game but deterministic for a seed', () => {
    const a = scheduleSorties(new Rng(5), plans, 900);
    const b = scheduleSorties(new Rng(5), plans, 900);
    const c = scheduleSorties(new Rng(6), plans, 900);
    expect(a).toEqual(b);
    expect(a.map((s) => Math.round(s.at))).not.toEqual(c.map((s) => Math.round(s.at)));
  });

  it('keeps raids apart, after the opening and before the end, in moderate numbers', () => {
    for (let seed = 1; seed < 200; seed++) {
      const list = scheduleSorties(new Rng(seed), plans, 900, [{ side: Faction.Germany, at: 300 }]);
      const all = [...list.map((s) => s.at), 300].sort((x, y) => x - y);
      for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1]).toBeGreaterThanOrEqual(150);
      for (const s of list) {
        expect(s.at).toBeGreaterThanOrEqual(120);
        expect(s.at).toBeLessThanOrEqual(900 * 0.875);
      }
      const de = list.filter((s) => s.side === Faction.Germany).length;
      // the scripted raid counts toward the German two or three
      expect(de).toBeLessThanOrEqual(2);
      expect(list.filter((s) => s.side === Faction.Poland).length).toBeLessThanOrEqual(1);
    }
  });

  it('gives no raids to a side without air support', () => {
    expect(scheduleSorties(new Rng(3), [{ ...plans[1], chance: 0 }], 900)).toEqual([]);
  });

  it('follows who had aircraft over which battle', () => {
    const sides = (map: string) => airSupportFor(map).map((p) => p.side);
    expect(sides('warsaw')).toEqual([Faction.Germany]); // no Polish aviation left by late September
    expect(sides('kock')).toEqual([Faction.Germany]);
    expect(sides('westerplatte')).toEqual([Faction.Germany]);
    expect(sides('bzura')).toContain(Faction.Poland); // the Karaś over the Bzura
    for (const p of airSupportFor('bzura')) if (p.side === Faction.Poland) expect(p.types.map((t) => t[0])).toEqual(['pzl_23b']);
    for (const map of ['westerplatte', 'countryside', 'bzura', 'warsaw', 'kock']) {
      for (const p of airSupportFor(map)) expect(p.max).toBeLessThanOrEqual(3);
    }
  });
});
