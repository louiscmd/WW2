// Every aircraft separately: engine start, take-off, landing, and the crash / damage model.
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { bankDeg, compassHeadingDeg } from '../src/core/math';
import {
  aeroFor, AIRCRAFT, isBomber, aircraftMass, AircraftState, ASSISTS_REALISTIC, findAircraft, GroundSample, makeAirStart, makeGroundStart,
  neutralControls, stepAircraft,
} from '../src/sim/flight';
import { autopilot, headingAltitudeDir, landingAutopilot, takeoffAutopilot } from '../src/sim/autopilot';

const FLAT: GroundSample = { height: 0, normal: new Vector3(0, 1, 0), friction: 0.05 };
const WATER: GroundSample = { height: 0, normal: new Vector3(0, 1, 0), friction: 0.05, water: true };
const NO_GROUND: GroundSample = { height: -10000, normal: new Vector3(0, 1, 0), friction: 0.05 };
const fwd = (s: AircraftState): Vector3 => new Vector3(0, 0, -1).applyQuaternion(s.quat);
const DT = 1 / 60;

describe.each(AIRCRAFT.map((a) => [a.id]))('%s', (id) => {
  const a = findAircraft(id);
  const aero = aeroFor(a);

  it('starts its engine, takes off from a grass strip and climbs away', () => {
    const s = makeGroundStart(a, aero, new Vector3(0, 0, 0), 0);
    expect(s.engineRunning).toBe(false);
    let runDistance = 0;
    let started = false;
    for (let t = 0; t < 100; t += DT) {
      const c = s.onGround || s.pos.y < 30 ? takeoffAutopilot(a, aero, s, 0, aircraftMass(a, aero, s)) : { ...autopilot(a, aero, s, headingAltitudeDir(0, s.pos.y, 400), 0), throttle: 1 };
      stepAircraft(a, aero, s, c, FLAT, ASSISTS_REALISTIC, DT);
      if (s.events.includes('engineStarted')) started = true;
      s.events.length = 0;
      if (s.onGround) runDistance = -s.pos.z;
    }
    expect(started).toBe(true);
    expect(s.crashed).toBe(false);
    // Fighters need under 1 km of grass; fully loaded bombers up to 1.8 km.
    expect(runDistance).toBeLessThan(isBomber(a) || a.engines === 2 ? 1800 : 1000);
    expect(s.pos.y).toBeGreaterThan(60);
  });

  it('flies an approach, lands on the runway and stops', () => {
    const rw = { x: 0, z: 0, y: 0, headingDeg: 0, length: 1500 };
    // 4 km out on the extended centreline, 250 m up, at approach speed.
    const s = makeAirStart(a, aero, new Vector3(0, 250, 4000), 0, 62);
    s.gearFraction = 1;
    let phase = '';
    let maxImpact = 0;
    for (let t = 0; t < 200 && phase !== 'stopped'; t += DT) {
      const r = landingAutopilot(a, aero, s, rw, aircraftMass(a, aero, s));
      phase = r.phase;
      stepAircraft(a, aero, s, r.c, FLAT, ASSISTS_REALISTIC, DT);
      maxImpact = Math.max(maxImpact, s.maxImpact);
      s.events.length = 0;
    }
    expect(s.crashed).toBe(false);
    expect(s.crashLanded).toBe(false);
    expect(s.gearCollapsed).toBe(false);
    expect(phase).toBe('stopped');
    expect(Math.abs(s.pos.x)).toBeLessThan(40);
    expect(s.pos.z).toBeLessThan(1500); // on the airfield, not in the fields short of it
  });
});

describe('component damage changes behaviour', () => {
  const a = findAircraft('pzl_p11c');
  const aero = aeroFor(a);
  const level = (setup: (s: AircraftState) => void, seconds: number, pilot = true): AircraftState => {
    const s = makeAirStart(a, aero, new Vector3(0, 2000, 0), 0, 85);
    setup(s);
    for (let t = 0; t < seconds; t += DT) {
      const c = pilot ? autopilot(a, aero, s, headingAltitudeDir(0, s.pos.y, 2000), -10000) : { ...neutralControls() };
      stepAircraft(a, aero, s, c, NO_GROUND, ASSISTS_REALISTIC, DT);
    }
    return s;
  };
  it('a badly damaged left wing rolls the aircraft left with neutral controls', () => {
    const s = level((st) => { st.damage.wingL = 0.15; }, 2, false);
    expect(bankDeg(s.quat)).toBeLessThan(-20);
  });
  it('a missing wing sends the aircraft into an uncontrollable roll and descent', () => {
    const s = level((st) => { st.damage.wingRDetached = true; }, 8);
    expect(s.pos.y).toBeLessThan(1900);
  });
  it('a shot-away rudder removes yaw control', () => {
    const turn = (rudder: number): number => {
      const s = makeAirStart(a, aero, new Vector3(0, 2000, 0), 0, 85);
      s.damage.rudder = rudder;
      for (let t = 0; t < 1.5; t += DT) stepAircraft(a, aero, s, { ...neutralControls(), yaw: 1 }, NO_GROUND, { ...ASSISTS_REALISTIC, autoCoordinate: false }, DT);
      return compassHeadingDeg(fwd(s));
    };
    expect(turn(0)).toBeLessThan(turn(1) * 0.5);
  });
  it('an oil leak eventually seizes the engine', () => {
    const s = level((st) => { st.damage.oilLeak = 0.02; }, 70);
    expect(s.engineRunning).toBe(false);
    expect(s.damage.engine).toBe(0);
  });
  it('a damaged propeller costs thrust', () => {
    const good = level(() => undefined, 40).tasKmh;
    const bad = level((st) => { st.damage.propeller = 0.2; }, 40).tasKmh;
    expect(bad).toBeLessThan(good * 0.9);
  });
});

describe('crash physics', () => {
  const a = findAircraft('bf109e1');
  const aero = aeroFor(a);
  const run = (s: AircraftState, seconds: number, c = neutralControls(), g = FLAT): string[] => {
    const ev: string[] = [];
    for (let t = 0; t < seconds && !s.crashed; t += DT) {
      stepAircraft(a, aero, s, c, g, ASSISTS_REALISTIC, DT);
      ev.push(...s.events);
      s.events.length = 0;
    }
    return ev;
  };
  it('a hard landing collapses the landing gear instead of exploding', () => {
    const s = makeAirStart(a, aero, new Vector3(0, 4, 0), 0, 45);
    s.gearFraction = 1;
    s.vel.y = -6;
    const ev = run(s, 4, { ...neutralControls(), throttle: 0 });
    expect(ev.some((e) => e.startsWith('gearCollapse'))).toBe(true);
    expect(s.crashed).toBe(false);
  });
  it('a wheels-up landing at low sink rate is a survivable belly landing with a prop strike', () => {
    const s = makeAirStart(a, aero, new Vector3(0, 2, 0), 0, 45);
    s.gearFraction = 0;
    s.vel.y = -1.5;
    const ev = run(s, 25, { ...neutralControls(), throttle: 0, gearDown: false, pitch: 0.2 });
    expect(ev).toContain('propStrike');
    expect(s.crashed).toBe(false);
    expect(s.crashLanded).toBe(true);
  });
  it('a wing tip striking the ground at speed tears the wing off', () => {
    const s = makeAirStart(a, aero, new Vector3(0, 3.5, 0), 0, 60);
    s.quat.multiply(new (s.quat.constructor as any)().setFromAxisAngle(new Vector3(0, 0, 1), -0.8));
    const ev = run(s, 2);
    expect(ev.some((e) => e.startsWith('wingDetach'))).toBe(true);
  });
  it('a steep high-speed impact breaks the aircraft up', () => {
    const s = makeAirStart(a, aero, new Vector3(0, 200, 0), 0, 120);
    const ev = run(s, 20, { ...neutralControls(), pitch: -1 });
    expect(ev).toContain('breakup');
    expect(s.crashed).toBe(true);
  });
  it('a gentle ditching floats then counts as crash-landed, not exploded', () => {
    const s = makeAirStart(a, aero, new Vector3(0, 2, 0), 0, 42);
    s.gearFraction = 0;
    s.vel.y = -1;
    const ev = run(s, 30, { ...neutralControls(), throttle: 0, gearDown: false, pitch: 0.2 }, WATER);
    expect(s.crashed).toBe(false);
    expect(ev).toContain('ditched');
  });
});
