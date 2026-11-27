import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { bankDeg, compassHeadingDeg, pitchDeg } from '../src/core/math';
import {
  aeroFor, AIRCRAFT, AircraftControls, AircraftState, ASSISTS_REALISTIC, findAircraft, GroundSample, makeAirStart, makeGroundStart,
  neutralControls, stepAircraft,
} from '../src/sim/flight';
import { autopilot, headingAltitudeDir, leadPoint } from '../src/sim/autopilot';

const NO_GROUND: GroundSample = { height: -10000, normal: new Vector3(0, 1, 0), friction: 0.05 };
const FLAT: GroundSample = { height: 0, normal: new Vector3(0, 1, 0), friction: 0.05 };
const fwd = (s: AircraftState): Vector3 => new Vector3(0, 0, -1).applyQuaternion(s.quat);

function fly(id: string, s: AircraftState, seconds: number, control: (s: AircraftState) => AircraftControls, ground = NO_GROUND): void {
  const a = findAircraft(id);
  const aero = aeroFor(a);
  for (let t = 0; t < seconds; t += 1 / 60) stepAircraft(a, aero, s, control(s), ground, ASSISTS_REALISTIC, 1 / 60);
}

function levelFlight(id: string, alt: number, speed: number, seconds: number, throttle = 1): AircraftState {
  const a = findAircraft(id);
  const aero = aeroFor(a);
  const s = makeAirStart(a, aero, new Vector3(0, alt, 0), 0, speed);
  fly(id, s, seconds, (st) => {
    const c = autopilot(a, aero, st, headingAltitudeDir(0, st.pos.y, alt), -10000, { speed: 999, minAgl: 100, aggression: 0.5 });
    c.throttle = throttle;
    return c;
  });
  return s;
}

describe('flight model: calibration', () => {
  it('derives sane coefficients for all nine aircraft', () => {
    expect(AIRCRAFT.length).toBe(9);
    for (const a of AIRCRAFT) {
      const m = aeroFor(a);
      expect(m.cd0).toBeGreaterThan(0.012);
      expect(m.cd0).toBeLessThan(0.08);
      expect(m.clMax).toBeGreaterThan(1.0);
      expect(m.clMax).toBeLessThan(2.0);
      expect(m.alphaStall).toBeGreaterThan(0.15);
    }
  });
});

describe('flight model: control signs', () => {
  it('stick back raises the nose, right stick banks right, right rudder yaws right', () => {
    const a = findAircraft('pzl_p11c');
    const aero = aeroFor(a);
    const s1 = makeAirStart(a, aero, new Vector3(0, 2000, 0), 0, 90);
    fly('pzl_p11c', s1, 1.0, () => ({ ...neutralControls(), pitch: 1 }));
    expect(pitchDeg(fwd(s1))).toBeGreaterThan(5);

    const s2 = makeAirStart(a, aero, new Vector3(0, 2000, 0), 0, 90);
    fly('pzl_p11c', s2, 0.8, () => ({ ...neutralControls(), roll: 1 }));
    expect(bankDeg(s2.quat)).toBeGreaterThan(20);

    const s3 = makeAirStart(a, aero, new Vector3(0, 2000, 0), 0, 90);
    fly('pzl_p11c', s3, 1.0, () => ({ ...neutralControls(), yaw: 1 }));
    const h = compassHeadingDeg(fwd(s3));
    expect(h).toBeGreaterThan(1);
    expect(h).toBeLessThan(90);
  });
});

describe('flight model: performance', () => {
  it('Bf 109 E reaches its historical top speed (550 km/h at 4400 m) within 6 %', () => {
    const s = levelFlight('bf109e1', 4400, 130, 240);
    expect(Math.abs(s.tasKmh - 550) / 550).toBeLessThan(0.06);
    expect(Math.abs(s.pos.y - 4400)).toBeLessThan(150);
  });
  it('PZL P.11c reaches its historical top speed (375 km/h at 5000 m) within 6 %', () => {
    const s = levelFlight('pzl_p11c', 5000, 90, 240);
    expect(Math.abs(s.tasKmh - 375) / 375).toBeLessThan(0.06);
  });
  it('the Bf 109 is much faster than the P.11c at 4000 m', () => {
    const bf = levelFlight('bf109e1', 4000, 130, 180).tasKmh;
    const p11 = levelFlight('pzl_p11c', 4000, 90, 180).tasKmh;
    expect(bf - p11).toBeGreaterThan(120);
  });
  it('the He 111 holds altitude at cruise power', () => {
    const s = levelFlight('he111p2', 3000, 100, 60, 0.8);
    expect(Math.abs(s.pos.y - 3000)).toBeLessThan(150);
    expect(s.crashed).toBe(false);
  });
});

describe('flight model: stall, ground handling and damage', () => {
  it('pulling full back at low speed stalls the wing', () => {
    const a = findAircraft('pzl_p11c');
    const s = makeAirStart(a, aeroFor(a), new Vector3(0, 2000, 0), 0, 45);
    let stalled = false;
    fly('pzl_p11c', s, 4, (st) => {
      stalled = stalled || st.stalled;
      return { ...neutralControls(), pitch: 1, throttle: 0 };
    });
    expect(stalled).toBe(true);
  });
  it('sits still on the ground with brakes on', () => {
    const a = findAircraft('pzl_p11c');
    const s = makeGroundStart(a, aeroFor(a), new Vector3(0, 0, 0), 0);
    fly('pzl_p11c', s, 5, () => ({ ...neutralControls(), throttle: 0, brakes: 1 }), FLAT);
    expect(s.crashed).toBe(false);
    expect(s.onGround).toBe(true);
    expect(s.vel.length()).toBeLessThan(0.3);
    expect(pitchDeg(fwd(s))).toBeGreaterThan(6);
  });
  it('takes off from a grass strip at full throttle', () => {
    const a = findAircraft('pzl_p11c');
    const aero = aeroFor(a);
    const s = makeGroundStart(a, aero, new Vector3(0, 0, 0), 0);
    let liftoffDistance = 0;
    fly('pzl_p11c', s, 40, (st) => {
      if (st.onGround) liftoffDistance = -st.pos.z;
      const c = neutralControls();
      c.throttle = 1;
      const v = st.vel.length();
      c.pitch = v < 25 ? -0.3 : v < 38 ? 0 : 0.25;
      if (!st.onGround) return { ...autopilot(a, aero, st, headingAltitudeDir(0, st.pos.y, 400), 0), throttle: 1 };
      return c;
    }, FLAT);
    expect(s.crashed).toBe(false);
    expect(s.pos.y).toBeGreaterThan(50);
    expect(liftoffDistance).toBeGreaterThan(80);
    expect(liftoffDistance).toBeLessThan(500);
  });
  it('diving into the ground crashes', () => {
    const a = findAircraft('bf109e1');
    const s = makeAirStart(a, aeroFor(a), new Vector3(0, 300, 0), 0, 120);
    fly('bf109e1', s, 20, () => ({ ...neutralControls(), pitch: -1 }), FLAT);
    expect(s.crashed).toBe(true);
  });
  it('a dead engine turns the fighter into a glider', () => {
    const a = findAircraft('bf109e1');
    const aero = aeroFor(a);
    const s = makeAirStart(a, aero, new Vector3(0, 3000, 0), 0, 120);
    s.damage.engine = 0;
    const energyHeight = (st: AircraftState): number => st.pos.y + st.vel.lengthSq() / (2 * 9.81);
    const e0 = energyHeight(s);
    fly('bf109e1', s, 30, (st) => autopilot(a, aero, st, headingAltitudeDir(0, st.pos.y, 3000), -10000, { speed: 90, minAgl: 100, aggression: 0.4 }));
    expect(s.engineRunning).toBe(false);
    expect(e0 - energyHeight(s)).toBeGreaterThan(200);
  });
  it('fuel burns at a realistic rate (~5 kg/min for a P.11c at full power)', () => {
    const a = findAircraft('pzl_p11c');
    const s = levelFlight('pzl_p11c', 1000, 90, 60);
    const used = a.fuelKg - s.fuelKg;
    expect(used).toBeGreaterThan(1.5);
    expect(used).toBeLessThan(5);
  });
});

describe('AI autopilot', () => {
  it('turns toward and reaches a waypoint behind it', () => {
    const a = findAircraft('pzl_p11c');
    const aero = aeroFor(a);
    const s = makeAirStart(a, aero, new Vector3(0, 1500, 0), 0, 90);
    const target = new Vector3(2000, 1500, 1500);
    let closest = Infinity;
    fly('pzl_p11c', s, 90, (st) => {
      closest = Math.min(closest, st.pos.distanceTo(target));
      return autopilot(a, aero, st, target.clone().sub(st.pos), 0);
    }, FLAT);
    expect(s.crashed).toBe(false);
    expect(closest).toBeLessThan(250);
  });
  it('a P.11c catches an He 111 cruising at 55 % power from behind', () => {
    const p = findAircraft('pzl_p11c');
    const he = findAircraft('he111p2');
    const pa = aeroFor(p), ha = aeroFor(he);
    const hunter = makeAirStart(p, pa, new Vector3(0, 2000, 1500), 0, 95);
    const bomber = makeAirStart(he, ha, new Vector3(0, 2000, 0), 0, 85);
    let closest = Infinity;
    for (let t = 0; t < 120; t += 1 / 60) {
      const aim = leadPoint(hunter.pos, hunter.vel, bomber.pos, bomber.vel, 845);
      stepAircraft(p, pa, hunter, autopilot(p, pa, hunter, aim.sub(hunter.pos), -10000, { speed: 200, minAgl: 100, aggression: 0.8 }), NO_GROUND, ASSISTS_REALISTIC, 1 / 60);
      stepAircraft(he, ha, bomber, { ...autopilot(he, ha, bomber, headingAltitudeDir(0, bomber.pos.y, 2000), -10000), throttle: 0.55 }, NO_GROUND, ASSISTS_REALISTIC, 1 / 60);
      closest = Math.min(closest, hunter.pos.distanceTo(bomber.pos));
    }
    expect(closest).toBeLessThan(300);
  });
});
