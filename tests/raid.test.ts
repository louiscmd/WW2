// Air raids on the infantry battles: the Ju 87's dive attack and the light bombers' level attack flown
// through the game's flight model, the effect of flak on their aim, and the random raid schedule.
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { aeroFor, ASSISTS_REALISTIC, findAircraft, GroundSample, makeAirStart, stepAircraft } from '../src/sim/flight';
import { findMunition, ProjectileState, stepProjectile } from '../src/sim/ballistics';
import { DIVE, LEVEL_LOW, LEVEL_MEDIUM, newRaidState, predictImpact, RaidPlan, raidControls } from '../src/ai/raidPilot';

const FLAT: GroundSample = { height: 0, normal: new Vector3(0, 1, 0), friction: 0.05 };
const DT = 1 / 60;

/** Flies one attack on a target at the origin and returns where the (first) bomb strikes. */
function fly(id: string, plan: RaidPlan, start: Vector3, heading: number, pressure = 0) {
  const a = findAircraft(id);
  const aero = aeroFor(a);
  const s = makeAirStart(a, aero, start, heading, 85);
  const st = newRaidState(heading + 40);
  const goal = new Vector3(0, 0, 0);
  const bomb = findMunition(a.bombs[0].munition);
  let strike: Vector3 | null = null;
  let maxSpeed = 0;
  for (let t = 0; t < 140 && !s.crashed; t += DT) {
    const r = raidControls(a, aero, s, plan, st, goal, 0, bomb, pressure, t);
    if (r.release && !strike) {
      const p: ProjectileState = { pos: s.pos.clone(), vel: s.vel.clone(), time: 0, distance: 0 };
      while (p.pos.y > 0) stepProjectile(p, bomb, 0.01);
      strike = p.pos.clone();
    }
    stepAircraft(a, aero, s, r.c, FLAT, ASSISTS_REALISTIC, DT);
    s.events.length = 0;
    maxSpeed = Math.max(maxSpeed, s.vel.length());
    if (st.released && st.phase === 'egress' && s.pos.y > 400) break;
  }
  return { s, st, strike, maxSpeed };
}

describe('dive bomber attack (Ju 87 B)', () => {
  it('rolls into a steep dive, lets go at a few hundred metres, pulls out and leaves', () => {
    const r = fly('ju87b1', DIVE, new Vector3(0, 1800, 3500), 0);
    expect(r.s.crashed).toBe(false);
    expect(r.st.released).toBe(true);
    expect(r.st.diveAngle).toBeGreaterThan(55);
    expect(r.st.releasedAt).toBeGreaterThan(450);
    expect(r.st.releasedAt).toBeLessThan(900);
    expect(r.st.minAgl).toBeGreaterThan(60);
    expect(r.maxSpeed / 0.2778).toBeLessThan(600); // never-exceed speed of the Ju 87 B
    expect(r.strike).not.toBeNull();
    // a steep dive bomb lands close to the aiming point
    expect(Math.hypot(r.strike!.x, r.strike!.z)).toBeLessThan(40);
  });

  it('under flak lets go higher', () => {
    const calm = fly('ju87b1', DIVE, new Vector3(0, 1800, 3500), 0);
    const flak = fly('ju87b1', DIVE, new Vector3(0, 1800, 3500), 0, 1.5);
    expect(flak.s.crashed).toBe(false);
    expect(flak.st.releasedAt).toBeGreaterThan(calm.st.releasedAt + 150);
  });

  it('predicts the bomb strike the way the projectile model flies it', () => {
    const m = findMunition('bomb_sc250');
    const pos = new Vector3(0, 700, 0), vel = new Vector3(0, -130, -60);
    const hit = predictImpact(m, pos, vel, 0);
    const p: ProjectileState = { pos: pos.clone(), vel: vel.clone(), time: 0, distance: 0 };
    while (p.pos.y > 0) stepProjectile(p, m, 0.005);
    expect(hit.distanceTo(p.pos)).toBeLessThan(3);
  });
});

describe('level attack (light bombers)', () => {
  for (const [id, plan] of [['pzl_23b', LEVEL_LOW], ['do17z', LEVEL_MEDIUM]] as const) {
    it(`${id} bombs the target from a level run`, () => {
      const r = fly(id, plan, new Vector3(0, plan.cruiseAgl, 4000), 0);
      expect(r.s.crashed).toBe(false);
      expect(r.st.released).toBe(true);
      expect(Math.hypot(r.strike!.x, r.strike!.z)).toBeLessThan(90);
    });
  }
});

