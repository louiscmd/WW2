import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Faction, findMunition, penetrationAt } from '../src/sim/ballistics';
import { InfantryClass } from '../src/sim/infantry';
import {
  BOAT_CAP, GROUND_PAUSE_S, LCVP, lanesToLaunch, lcvpSeats, LOAD_MAX_S, LOAD_WAIT_S, WAVE_MIN, newBoatRun, RAMP_OPEN_S, rampAngle, rampRestAngle, stepBoatRun,
} from '../src/sim/boats';
import { LandingCraft } from '../src/entities/boat';
import { Soldier } from '../src/entities/soldier';
import { CollisionWorld } from '../src/world/collision';
import { omahaTerrain, OMAHA } from '../src/sim/terrains/omaha';
import type { BoatWorld } from '../src/entities/boat';

const DT = 0.05;

describe('LCVP run', () => {
  it('has places for 36 men in rows from the ramp aft', () => {
    const seats = lcvpSeats();
    expect(seats.length).toBe(36);
    expect(LCVP.capacity).toBe(36);
    for (const [x, y, z] of seats) {
      expect(Math.abs(x)).toBeLessThan(LCVP.wellHalfX);
      expect(y).toBe(LCVP.floorY);
      expect(z).toBeGreaterThan(LCVP.wellFrontZ);
      expect(z).toBeLessThan(LCVP.wellAftZ);
    }
    // front row first (the exit order)
    expect(seats[0][2]).toBeLessThan(seats[35][2]);
  });

  it('sets off at once when full, after its wait with anyone aboard, never empty', () => {
    const full = newBoatRun(15);
    stepBoatRun(full, { aboard: 36, capacity: 36, grounded: false }, DT);
    expect(full.phase).toBe('underway');
    const some = newBoatRun(15);
    let t = 0;
    while (some.phase === 'loading' && t < 60) {
      stepBoatRun(some, { aboard: 3, capacity: 36, grounded: false }, DT);
      t += DT;
    }
    expect(t).toBeGreaterThanOrEqual(15 - DT);
    expect(t).toBeLessThan(15 + 2 * DT);
    const empty = newBoatRun(15);
    for (let i = 0; i < 1200; i++) stepBoatRun(empty, { aboard: 0, capacity: 36, grounded: false }, DT);
    expect(empty.phase).toBe('loading');
    expect(LOAD_WAIT_S).toBeGreaterThanOrEqual(10);
    expect(LOAD_WAIT_S).toBeLessThanOrEqual(20);
  });

  it('a later wave waits for a boatload, but goes with anyone aboard after LOAD_MAX_S', () => {
    const run = (aboard: number): number => {
      const r = newBoatRun(15);
      let t = 0;
      while (r.phase === 'loading' && t < 200) {
        stepBoatRun(r, { aboard, capacity: 36, grounded: false, minLoad: WAVE_MIN }, DT);
        t += DT;
      }
      return t;
    };
    expect(run(WAVE_MIN)).toBeLessThan(15 + 2 * DT);
    const few = run(2);
    expect(few).toBeGreaterThanOrEqual(LOAD_MAX_S - DT);
    expect(few).toBeLessThan(LOAD_MAX_S + 2 * DT);
    expect(run(0)).toBeGreaterThanOrEqual(200);
  });

  it('drops the ramp a short pause after grounding and has it down in a few seconds', () => {
    const r = newBoatRun(0);
    stepBoatRun(r, { aboard: 10, capacity: 36, grounded: false }, DT);
    expect(r.phase).toBe('underway');
    stepBoatRun(r, { aboard: 10, capacity: 36, grounded: true }, DT);
    expect(r.phase).toBe('grounded');
    let t = 0;
    while (r.phase !== 'open' && t < 30) {
      stepBoatRun(r, { aboard: 10, capacity: 36, grounded: true }, DT);
      t += DT;
    }
    expect(r.phase).toBe('open');
    expect(r.ramp).toBe(1);
    expect(t).toBeGreaterThan(GROUND_PAUSE_S + RAMP_OPEN_S - 3 * DT);
    expect(t).toBeLessThan(GROUND_PAUSE_S + RAMP_OPEN_S + 3 * DT);
    expect(RAMP_OPEN_S).toBeGreaterThanOrEqual(2);
    expect(RAMP_OPEN_S).toBeLessThanOrEqual(5);
  });

  it('drops the ramp at once when asked (F at the ramp)', () => {
    const r = newBoatRun(0);
    stepBoatRun(r, { aboard: 1, capacity: 36, grounded: false }, DT);
    stepBoatRun(r, { aboard: 1, capacity: 36, grounded: true }, DT);
    stepBoatRun(r, { aboard: 1, capacity: 36, grounded: true, openNow: true }, DT);
    expect(r.phase).toBe('opening');
  });

  it('backs off once the well is empty, then leaves and is gone', () => {
    const r = newBoatRun(0);
    const phases = new Set<string>();
    let aboard = 5;
    for (let i = 0; i < 4000 && r.phase !== 'gone'; i++) {
      if (r.phase === 'open') aboard = 0;
      stepBoatRun(r, { aboard, capacity: 36, grounded: r.phase !== 'underway' || i > 20 }, DT);
      phases.add(r.phase);
    }
    expect([...phases]).toEqual(expect.arrayContaining(['grounded', 'opening', 'open', 'retracting', 'leaving', 'gone']));
    expect(r.ramp).toBe(0);
  });

  it('rests the ramp on the sand: past 90 degrees when the bottom is lower than the hinge', () => {
    expect(rampRestAngle(0)).toBeCloseTo(Math.PI / 2, 5);
    const a = rampRestAngle(0.35);
    expect(a).toBeGreaterThan(Math.PI / 2);
    expect(a).toBeLessThan((110 * Math.PI) / 180);
    expect(rampRestAngle(-0.3)).toBeLessThan(Math.PI / 2);
    expect(rampAngle(0, a)).toBe(0);
    expect(rampAngle(1, a)).toBeCloseTo(a, 6);
    let prev = -1;
    for (let k = 0; k <= 1; k += 0.05) {
      const v = rampAngle(k, a);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('boat waves', () => {
  const lanes = [
    { id: 'a', loading: false, sinceLaunch: 99 },
    { id: 'b', loading: false, sinceLaunch: 99 },
    { id: 'c', loading: false, sinceLaunch: 99 },
  ];
  it('launches a boat in every lane without one loading, up to the cap', () => {
    expect(lanesToLaunch(lanes, 0)).toEqual(['a', 'b', 'c']);
    expect(lanesToLaunch(lanes, BOAT_CAP - 1)).toEqual(['a']);
    expect(lanesToLaunch(lanes, BOAT_CAP)).toEqual([]);
    expect(lanesToLaunch([{ id: 'a', loading: true, sinceLaunch: 99 }, { id: 'b', loading: false, sinceLaunch: 1 }], 0)).toEqual([]);
  });
});

describe('LandingCraft on Omaha', () => {
  const col = new CollisionWorld(omahaTerrain);
  const soldiers: Soldier[] = [];
  const boats: LandingCraft[] = [];
  const ctx = {
    time: 0, realism: 'standard', world: { col, terrain: omahaTerrain, insideBuilding: () => false },
    effects: { blood() {}, sparks() {}, splash() {}, burn() {} }, rng: { next: () => 0.5 }, combatants: () => [], reportKill() {}, reportHit() {},
    isPlayer: () => false, ownsDamage: () => true, boats, soldiers,
  } as unknown as BoatWorld;

  it('runs in, grounds, drops its ramp and puts the men into knee- to waist-deep water', () => {
    const bt = new LandingCraft(Faction.Poland, 2, 7);
    boats.push(bt);
    const x = -170, z0 = OMAHA.lowWaterZ - 200;
    bt.target.x = x;
    bt.target.z = OMAHA.lowWaterZ - 18;
    bt.place(x, z0, Math.PI, 0);
    for (let i = 0; i < 12; i++) {
      const s = new Soldier(Faction.Poland, InfantryClass.Rifleman);
      soldiers.push(s);
      expect(bt.board(s)).toBe(i);
      expect(s.boat).toBe(bt);
    }
    let t = 0, grounded = -1, open = -1;
    while (t < 120 && bt.run.phase !== 'retracting') {
      bt.update(DT, ctx);
      for (const s of soldiers) if (!s.boat) s.update(DT, ctx as never);
      t += DT;
      // the men stand on the well floor while she runs in
      if (bt.run.phase === 'underway') {
        const s = soldiers[0];
        expect(s.pos.y).toBeCloseTo(bt.toWorld(new Vector3(0, LCVP.floorY, 0)).y, 0);
      }
      if (grounded < 0 && bt.grounded) grounded = t;
      if (open < 0 && bt.run.phase === 'open') open = t;
    }
    expect(grounded).toBeGreaterThan(30); // about 190 m at 9 knots
    expect(open - grounded).toBeCloseTo(GROUND_PAUSE_S + RAMP_OPEN_S, 0);
    // ran in toward the beach and stopped short of the low-water line
    expect(bt.pos.z).toBeGreaterThan(z0 + 150);
    expect(bt.pos.z).toBeLessThan(OMAHA.lowWaterZ);
    // everyone went out down the ramp, in front of the bow, into the water
    for (const s of soldiers) {
      expect(s.boat).toBeNull();
      const depth = 0 - col.heightAt(s.pos.x, s.pos.z);
      expect(depth).toBeGreaterThan(0.25);
      expect(depth).toBeLessThan(1.15);
      expect(s.pos.z).toBeGreaterThan(bt.pos.z + LCVP.length / 2);
    }
  });

  it('stops rifle and machine-gun fire on the closed ramp; it goes through the plywood stern', () => {
    const bt = new LandingCraft(Faction.Poland, 2, 9);
    bt.place(0, -700, Math.PI, 0);
    bt.update(0.01, ctx);
    const m = findMunition('792_ss');
    // from the beach (south, +z) at the ramp (the bow faces the beach)
    const from = new Vector3(0, 1.0, -600);
    const dir = new Vector3(0, 0, -1);
    const hit = bt.raycast(from, dir, 200);
    expect(hit?.zone).toBe('ramp');
    expect(bt.onProjectile(hit!, m, dir.clone().multiplyScalar(700), null, ctx).stop).toBe(true);
    expect(penetrationAt(m, m.muzzleVelocity)).toBeLessThan(LCVP.plateMm * 1.5);
    // from astern at the plywood
    const back = bt.raycast(new Vector3(0, 0.2, -780), new Vector3(0, 0, 1), 200);
    expect(back?.zone).toBe('stern');
    expect(bt.onProjectile(back!, m, new Vector3(0, 0, 700), null, ctx).stop).toBe(false);
  });

  it('a shell bursting on the boat sinks it', () => {
    const bt = new LandingCraft(Faction.Poland, 2, 11);
    bt.place(100, -700, Math.PI, 0);
    bt.update(0.01, ctx);
    bt.onBlast(bt.toWorld(new Vector3(0, 1.2, -1)), 6, null, ctx);
    expect(bt.alive).toBe(false);
    // a near miss 25 m off does not
    const b2 = new LandingCraft(Faction.Poland, 2, 12);
    b2.place(200, -700, Math.PI, 0);
    b2.update(0.01, ctx);
    b2.onBlast(new Vector3(200, 0, -725), 6, null, ctx);
    expect(b2.alive).toBe(true);
  });
});
