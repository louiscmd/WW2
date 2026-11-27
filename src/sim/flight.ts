// Six-degree-of-freedom flight model for propeller aircraft.
//
// Each aircraft is described by historical reference data (dimensions, mass, engine power, top speed
// at altitude, stall speed). calibrate() derives the aerodynamic coefficients from that data, so every
// type flies differently without hand-tuned magic numbers: the Bf 109 is fast with heavy controls at
// speed and gentle slat-assisted stalls, the P.11c is slow but light on the wing, bombers are sluggish.
//
// Body frame: forward = -Z, up = +Y, right = +X. Angular velocity `omega` is a body-frame vector with
// the right-hand rule, so: omega.x > 0 pitches the nose UP, omega.y > 0 yaws LEFT, omega.z > 0 rolls LEFT.
// Aerodynamic moments are computed in pilot terms (roll right +, pitch up +, yaw right +) and converted.
import { Quaternion, Vector3 } from 'three';
import {
  airDensity, clamp, clamp01, DEG, GRAVITY, integrateBody, lerp, moveToward, quatFromHeading, Rng, RAD,
  SEA_LEVEL_DENSITY, smoothstep, sq,
} from '../core/math';
import { Faction, findMunition, impactDamage, isExplosive, Munition } from './ballistics';

export type AircraftRole = 'fighter' | 'heavyFighter' | 'lightBomber' | 'diveBomber' | 'mediumBomber';

export interface FixedGun {
  weapon: string;
  /** Body-frame position (m) relative to the centre of gravity. */
  pos: [number, number, number];
  ammo: number;
}

export interface GunnerStation {
  name: string;
  weapon: string;
  pos: [number, number, number];
  /** Yaw of the centre of the firing arc: 0 = forward, 180 = rearward. */
  yawCenterDeg: number;
  yawHalfArcDeg: number;
  pitchMinDeg: number;
  pitchMaxDeg: number;
  ammo: number;
}

export interface BombBay {
  munition: string;
  count: number;
}

export interface AircraftSpec {
  id: string;
  name: string;
  note: string;
  side: Faction;
  role: AircraftRole;
  crew: number;
  wingSpan: number;
  length: number;
  height: number;
  wingArea: number;
  emptyMass: number;
  maxTakeoffMass: number;
  fuelKg: number;
  engines: number;
  powerKwPerEngine: number;
  ratedAltitude: number;
  maxSpeedKmh: number;
  maxSpeedAltitude: number;
  stallSpeedKmh: number;
  retractableGear: boolean;
  flaps: boolean;
  slats: boolean;
  diveBrakes: boolean;
  gullWing?: boolean;
  rollAuthority: number;
  pitchAuthority: number;
  yawAuthority: number;
  controlStiffeningKmh: number;
  gLimit: number;
  neverExceedKmh: number;
  guns: FixedGun[];
  gunConvergence: number;
  gunners: GunnerStation[];
  bombs: BombBay[];
  colors: { top: number; bottom: number };
}

/** Coefficients derived by calibrate(). */
export interface AeroModel {
  aspectRatio: number;
  meanChord: number;
  clAlpha: number;
  cl0: number;
  clMax: number;
  alphaStall: number;
  cd0: number;
  trimAlpha: number;
  staticThrustPerWatt: number;
  payloadFixedKg: number;
  fullBombMass: number;
  /** Inertia about body X (pitch), Y (yaw), Z (roll). */
  inertia: Vector3;
  mainGearL: Vector3;
  mainGearR: Vector3;
  tailWheel: Vector3;
  mainK: number;
  mainC: number;
  tailK: number;
  tailC: number;
  threePointPitchDeg: number;
}

export const PROP_EFFICIENCY = 0.8;
export const OSWALD = 0.78;
const SFC_KG_PER_KWH = 0.3;

export const totalPowerW = (a: AircraftSpec): number => a.engines * a.powerKwPerEngine * 1000;
export const isBomber = (a: AircraftSpec): boolean => a.role === 'lightBomber' || a.role === 'diveBomber' || a.role === 'mediumBomber';

export function enginePowerFactor(a: AircraftSpec, altitude: number): number {
  return altitude <= a.ratedAltitude ? 1 : airDensity(altitude) / airDensity(a.ratedAltitude);
}

/** Derives aerodynamic and landing-gear constants from historical data. */
export function calibrate(a: AircraftSpec): AeroModel {
  const aspectRatio = (a.wingSpan * a.wingSpan) / a.wingArea;
  const meanChord = a.wingArea / a.wingSpan;
  const clAlpha = (2 * Math.PI * aspectRatio) / (2 + Math.sqrt(aspectRatio * aspectRatio + 4));
  const cl0 = 0.1;
  let fullBombMass = 0;
  for (const b of a.bombs) fullBombMass += findMunition(b.munition).massKg * b.count;
  const payloadFixedKg = Math.max(0, a.maxTakeoffMass - a.emptyMass - a.fuelKg - fullBombMass);

  const w = 0.92 * a.maxTakeoffMass * GRAVITY;
  const vs = a.stallSpeedKmh / 3.6;
  const clMax = (2 * w) / (SEA_LEVEL_DENSITY * a.wingArea * vs * vs);
  const alphaStall = (clMax - cl0) / clAlpha;

  // Parasite drag such that thrust == drag at the historical top speed.
  const vmax = a.maxSpeedKmh / 3.6;
  const rho = airDensity(a.maxSpeedAltitude);
  const power = totalPowerW(a) * enginePowerFactor(a, a.maxSpeedAltitude);
  const thrust = (PROP_EFFICIENCY * power) / vmax;
  const qs = 0.5 * rho * vmax * vmax * a.wingArea;
  const cl = w / qs;
  const cdi = (cl * cl) / (Math.PI * OSWALD * aspectRatio);
  const cd0 = Math.max(0.012, thrust / qs - cdi);

  const vc = 0.75 * vmax;
  const clCruise = w / (0.5 * SEA_LEVEL_DENSITY * vc * vc * a.wingArea);
  const trimAlpha = (clCruise - cl0) / clAlpha;

  const mass = a.maxTakeoffMass;
  const rRoll = 0.22 * a.wingSpan, rPitch = 0.28 * a.length, rYaw = 0.33 * 0.5 * (a.wingSpan + a.length);
  const inertia = new Vector3(mass * rPitch * rPitch, mass * rYaw * rYaw, mass * rRoll * rRoll);

  // Tail-dragger gear in a three-point attitude.
  const threePointPitchDeg = 11;
  const mainFwd = 0.08 * a.length;
  const mainSide = Math.max(0.9, 0.16 * a.wingSpan);
  const mainDown = Math.max(1.1, 0.46 * a.height);
  const tailFwd = -0.62 * a.length;
  const tailDown = mainDown - Math.tan(threePointPitchDeg * DEG) * (mainFwd - tailFwd);
  const mainGearL = new Vector3(-mainSide, -mainDown, -mainFwd);
  const mainGearR = new Vector3(mainSide, -mainDown, -mainFwd);
  const tailWheel = new Vector3(0, -tailDown, -tailFwd);
  const mainShare = -tailFwd / (mainFwd - tailFwd);
  const weightN = mass * GRAVITY;
  const mainK = (weightN * mainShare * 0.5) / 0.1;
  const tailK = (weightN * (1 - mainShare)) / 0.08;
  const mainC = 2 * 0.6 * Math.sqrt(mainK * mass * mainShare * 0.5);
  const tailC = 2 * 0.6 * Math.sqrt(tailK * mass * (1 - mainShare));

  return {
    aspectRatio, meanChord, clAlpha, cl0, clMax, alphaStall, cd0, trimAlpha, staticThrustPerWatt: 0.016,
    payloadFixedKg, fullBombMass, inertia, mainGearL, mainGearR, tailWheel, mainK, mainC, tailK, tailC, threePointPitchDeg,
  };
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------
export type AircraftZone = 'engine' | 'wingL' | 'wingR' | 'tail' | 'fuselage' | 'cockpit' | 'fuel';

export interface AircraftDamage {
  engine: number;
  wingL: number;
  wingR: number;
  tail: number;
  elevator: number;
  aileron: number;
  rudder: number;
  pilot: number;
  structure: number;
  fuelLeak: number;
  onFire: boolean;
  /** 1 = intact; damaged blades lose thrust and vibrate; 0 = destroyed (bent on a prop strike). */
  propeller: number;
  /** Oil system: leaks drain oilLevel; with no oil the engine overheats and seizes. */
  oilLeak: number;
  /** Liquid-cooled engines: coolant leaks make the engine overheat. */
  coolantLeak: number;
  gearL: number;
  gearR: number;
  gearTail: number;
  /** Hydraulics (retractable gear and flaps). */
  hydraulics: number;
  /** Cockpit instruments. */
  instruments: number;
  wingLDetached: boolean;
  wingRDetached: boolean;
  tailDetached: boolean;
}

export const newDamage = (): AircraftDamage => ({
  engine: 1, wingL: 1, wingR: 1, tail: 1, elevator: 1, aileron: 1, rudder: 1, pilot: 1, structure: 1, fuelLeak: 0, onFire: false,
  propeller: 1, oilLeak: 0, coolantLeak: 0, gearL: 1, gearR: 1, gearTail: 1, hydraulics: 1, instruments: 1,
  wingLDetached: false, wingRDetached: false, tailDetached: false,
});

export interface AircraftControls {
  pitch: number;   // +1 = stick back
  roll: number;    // +1 = roll right
  yaw: number;     // +1 = right rudder
  throttle: number; // 0..1
  brakes: number;  // 0..1
  flaps: 0 | 1 | 2;
  gearDown: boolean;
  diveBrakes: boolean;
  /** Desired engine state: turning it on runs the starter sequence. */
  engineOn: boolean;
}

export const neutralControls = (): AircraftControls => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, brakes: 0, flaps: 0, gearDown: true, diveBrakes: false, engineOn: true });

export interface FlightAssists {
  autoCoordinate: boolean;
  autoTrim: boolean;
  stallProtection: boolean;
  structuralFailure: boolean;
  engineOverheat: boolean;
}

export const ASSISTS_ARCADE: FlightAssists = { autoCoordinate: true, autoTrim: true, stallProtection: true, structuralFailure: false, engineOverheat: false };
export const ASSISTS_REALISTIC: FlightAssists = { autoCoordinate: true, autoTrim: true, stallProtection: false, structuralFailure: true, engineOverheat: true };
export const ASSISTS_SIMULATOR: FlightAssists = { autoCoordinate: false, autoTrim: false, stallProtection: false, structuralFailure: true, engineOverheat: true };

export interface GroundSample {
  height: number;
  normal: Vector3;
  friction: number;
  /** The surface under the aircraft is water (height = water level). */
  water?: boolean;
}

/** Things that happened this step, consumed by the game for effects, debris and messages. */
export type FlightEvent =
  | 'engineStarted' | 'engineStopped' | 'engineSeized' | 'gearCollapseL' | 'gearCollapseR' | 'gearCollapseTail' | 'propStrike'
  | 'wingDetachL' | 'wingDetachR' | 'tailDetach' | 'bellyLanding' | 'ditched' | 'breakup' | 'touchdown' | 'hardLanding' | 'treeStrike';

export interface AircraftState {
  pos: Vector3;
  vel: Vector3;
  quat: Quaternion;
  omega: Vector3;
  throttleActual: number;
  flapsFraction: number;
  gearFraction: number;
  fuelKg: number;
  engineTemp: number;
  engineRunning: boolean;
  trimAlpha: number;
  bombsRemaining: number[];
  gunAmmo: number[];
  gunnerAmmo: number[];
  damage: AircraftDamage;
  onGround: boolean;
  crashed: boolean;
  stalled: boolean;
  gearCollapsed: boolean;
  gLoad: number;
  alphaDeg: number;
  betaDeg: number;
  iasKmh: number;
  tasKmh: number;
  time: number;
  /** Seconds left in the starter sequence (0 = not starting). */
  engineStarting: number;
  oilLevel: number;
  coolantLevel: number;
  /** Stopped after a belly landing or ditching: not flyable, crew can survive. */
  crashLanded: boolean;
  ditched: boolean;
  /** Impact speed (m/s, along the ground normal) of the hardest contact so far. */
  maxImpact: number;
  /** Speed at break-up, for choosing the crash effects. */
  breakupSpeed: number;
  events: FlightEvent[];
  /** Which gear legs were touching last step (damage is judged at the moment of touchdown). */
  legTouch: [boolean, boolean, boolean];
}

function baseState(a: AircraftSpec, aero: AeroModel): AircraftState {
  return {
    pos: new Vector3(), vel: new Vector3(), quat: new Quaternion(), omega: new Vector3(),
    throttleActual: 0, flapsFraction: 0, gearFraction: 1, fuelKg: a.fuelKg, engineTemp: 60, engineRunning: true,
    trimAlpha: aero.trimAlpha, bombsRemaining: a.bombs.map((b) => b.count), gunAmmo: a.guns.map((g) => g.ammo),
    gunnerAmmo: a.gunners.map((g) => g.ammo), damage: newDamage(), onGround: false, crashed: false, stalled: false,
    gearCollapsed: false, gLoad: 1, alphaDeg: 0, betaDeg: 0, iasKmh: 0, tasKmh: 0, time: 0,
    engineStarting: 0, oilLevel: 1, coolantLevel: 1, crashLanded: false, ditched: false, maxImpact: 0, breakupSpeed: 0, events: [], legTouch: [false, false, false],
  };
}

export function makeAirStart(a: AircraftSpec, aero: AeroModel, pos: Vector3, headingDeg: number, speed: number): AircraftState {
  const s = baseState(a, aero);
  s.pos.copy(pos);
  s.quat.copy(quatFromHeading(headingDeg));
  s.vel.set(0, 0, -speed).applyQuaternion(s.quat);
  s.throttleActual = 0.85;
  s.gearFraction = a.retractableGear ? 0 : 1;
  return s;
}

/** At rest on the ground (height groundY) in the three-point attitude. */
export function makeGroundStart(a: AircraftSpec, aero: AeroModel, ground: Vector3, headingDeg: number): AircraftState {
  const s = baseState(a, aero);
  s.quat.copy(quatFromHeading(headingDeg, aero.threePointPitchDeg));
  const main = aero.mainGearL.clone().applyQuaternion(s.quat);
  s.pos.set(ground.x, ground.y - main.y - 0.08, ground.z);
  s.onGround = true;
  s.engineRunning = false;
  s.engineTemp = 15;
  return s;
}

export function aircraftMass(a: AircraftSpec, aero: AeroModel, s: AircraftState): number {
  let bombs = 0;
  a.bombs.forEach((b, i) => (bombs += findMunition(b.munition).massKg * (s.bombsRemaining[i] ?? 0)));
  return a.emptyMass + aero.payloadFixedKg + s.fuelKg + bombs;
}

/** Body-frame firing direction of a fixed gun, harmonised to converge ahead of the aircraft. */
export function fixedGunDirection(a: AircraftSpec, g: FixedGun): Vector3 {
  return new Vector3(-g.pos[0], -g.pos[1], -a.gunConvergence - g.pos[2]).normalize();
}

// ---------------------------------------------------------------------------------------------
// Damage
// ---------------------------------------------------------------------------------------------
export function applyAircraftHit(d: AircraftDamage, zone: AircraftZone, m: Munition, impactVelocity: number, rng: Rng): void {
  let dmg = impactDamage(m, impactVelocity) / 100;
  if (isExplosive(m)) dmg *= 2.5;
  if (m.kind === 'bomb') dmg = 20;
  const fireChance = isExplosive(m) ? 0.25 : 0.05;
  switch (zone) {
    case 'engine':
      d.engine = Math.max(0, d.engine - 0.12 * dmg);
      if (rng.next() < fireChance * 0.6) d.onFire = true;
      if (rng.next() < 0.35 * dmg) d.oilLeak += 0.004 * dmg;
      if (rng.next() < 0.3 * dmg) d.coolantLeak += 0.006 * dmg;
      if (rng.next() < 0.25 * dmg) d.propeller = Math.max(0, d.propeller - 0.2);
      break;
    case 'wingL':
      d.wingL = Math.max(0, d.wingL - 0.08 * dmg);
      if (rng.next() < 0.15 * dmg) d.aileron = Math.max(0, d.aileron - 0.25);
      if (rng.next() < 0.08 * dmg) d.gearL = Math.max(0, d.gearL - 0.5);
      break;
    case 'wingR':
      d.wingR = Math.max(0, d.wingR - 0.08 * dmg);
      if (rng.next() < 0.15 * dmg) d.aileron = Math.max(0, d.aileron - 0.25);
      if (rng.next() < 0.08 * dmg) d.gearR = Math.max(0, d.gearR - 0.5);
      break;
    case 'tail':
      d.tail = Math.max(0, d.tail - 0.1 * dmg);
      if (rng.next() < 0.3 * dmg) d.elevator = Math.max(0, d.elevator - 0.3);
      if (rng.next() < 0.3 * dmg) d.rudder = Math.max(0, d.rudder - 0.3);
      break;
    case 'cockpit':
      if (rng.next() < 0.35) d.pilot = Math.max(0, d.pilot - 0.5 * dmg);
      if (rng.next() < 0.4) d.instruments = Math.max(0, d.instruments - 0.3 * dmg);
      if (rng.next() < 0.15 * dmg) d.hydraulics = Math.max(0, d.hydraulics - 0.5);
      break;
    case 'fuel':
      d.fuelLeak += 0.15 * dmg;
      if (rng.next() < fireChance) d.onFire = true;
      break;
    case 'fuselage':
      break;
  }
  d.structure = Math.max(0, d.structure - 0.025 * dmg);
}

export const isDestroyed = (s: AircraftState): boolean => s.crashed || s.crashLanded || s.damage.structure <= 0 || s.damage.pilot <= 0;

// ---------------------------------------------------------------------------------------------
// Integration
// ---------------------------------------------------------------------------------------------
interface Contact {
  force: Vector3; // world
  torque: Vector3; // body
  touching: boolean;
  impactSpeed: number;
}

const _pw = new Vector3();
const _pv = new Vector3();
const _fwd = new Vector3();
const _lat = new Vector3();
const _f = new Vector3();
const _qInv = new Quaternion();
const _steerQ = new Quaternion();

function addContact(s: AircraftState, point: Vector3, k: number, c: number, latMu: number, steerRad: number, brake: number,
  g: GroundSample, out: Contact): void {
  _pw.copy(point).applyQuaternion(s.quat).add(s.pos);
  const depth = (g.height - _pw.y) * g.normal.y;
  if (depth <= 0) return;
  _pv.copy(s.omega).cross(point).applyQuaternion(s.quat).add(s.vel);
  const vn = _pv.dot(g.normal);
  const fn = Math.max(0, k * depth - c * vn);
  out.touching = true;
  out.impactSpeed = Math.max(out.impactSpeed, -vn);
  _fwd.set(0, 0, -1).applyQuaternion(s.quat);
  _fwd.addScaledVector(g.normal, -_fwd.dot(g.normal)).normalize();
  if (steerRad !== 0) _fwd.applyQuaternion(_steerQ.setFromAxisAngle(g.normal, steerRad));
  _lat.copy(g.normal).cross(_fwd).normalize();
  const vt = _pv.clone().addScaledVector(g.normal, -vn);
  const vLong = vt.dot(_fwd);
  const vLat = vt.dot(_lat);
  const muLong = g.friction + brake * 0.45;
  const longF = -muLong * fn * clamp(vLong / 0.4, -1, 1);
  const latF = -latMu * fn * clamp(vLat / 0.4, -1, 1);
  _f.copy(g.normal).multiplyScalar(fn).addScaledVector(_fwd, longF).addScaledVector(_lat, latF);
  out.force.add(_f);
  _qInv.copy(s.quat).invert();
  out.torque.add(point.clone().cross(_f.clone().applyQuaternion(_qInv)));
}

const BELLY = new Vector3();
const NOSE = new Vector3();
const TAIL_PT = new Vector3();
const TIP_L = new Vector3();
const TIP_R = new Vector3();

/** Advances the simulation by dt seconds (internally sub-stepped at 240 Hz). */
export function stepAircraft(a: AircraftSpec, aero: AeroModel, s: AircraftState, input: AircraftControls, ground: GroundSample,
  assists: FlightAssists, dt: number): void {
  if (s.crashed) return;
  const steps = Math.max(1, Math.min(240, Math.ceil(dt * 240)));
  const h = dt / steps;
  BELLY.set(0, -0.22 * a.height, 0);
  NOSE.set(0, 0, -0.5 * a.length);
  TIP_L.set(-0.5 * a.wingSpan, 0, 0);
  TIP_R.set(0.5 * a.wingSpan, 0, 0);
  TAIL_PT.set(0, 0.1, 0.5 * a.length);

  for (let step = 0; step < steps && !s.crashed; step++) {
    let c = input;
    if (s.damage.pilot <= 0) c = { ...neutralControls(), throttle: input.throttle, pitch: -0.15 };

    // Systems
    const d = s.damage;
    s.throttleActual = moveToward(s.throttleActual, clamp01(c.throttle), 0.8 * h);
    const hydraulicOk = d.hydraulics > 0.25;
    const flapTarget = a.flaps ? (c.flaps === 0 ? 0 : c.flaps === 1 ? 0.4 : 1) : 0;
    if (hydraulicOk || !a.retractableGear) s.flapsFraction = moveToward(s.flapsFraction, flapTarget, 0.25 * h);
    if (a.retractableGear && !s.gearCollapsed && hydraulicOk) s.gearFraction = moveToward(s.gearFraction, c.gearDown ? 1 : 0, 0.18 * h);
    if (s.gearCollapsed) s.gearFraction = 0;
    s.fuelKg = Math.max(0, s.fuelKg - d.fuelLeak * h);
    s.oilLevel = Math.max(0, s.oilLevel - d.oilLeak * h);
    s.coolantLevel = Math.max(0, s.coolantLevel - d.coolantLeak * h);
    if (d.onFire) {
      d.engine = Math.max(0, d.engine - 0.02 * h);
      d.structure = Math.max(0, d.structure - 0.025 * h);
    }
    // Engine start/stop. A started engine needs fuel, an engine that is not wrecked and some oil.
    if (c.engineOn && !s.engineRunning && s.engineStarting <= 0 && d.engine > 0.08 && s.fuelKg > 0) {
      s.engineStarting = a.engines === 2 ? 6 : 3.5;
    }
    if (s.engineStarting > 0) {
      s.engineStarting -= h;
      if (!c.engineOn) s.engineStarting = 0;
      else if (s.engineStarting <= 0) {
        s.engineStarting = 0;
        s.engineRunning = true;
        s.events.push('engineStarted');
      }
    }
    if (!c.engineOn && s.engineRunning) {
      s.engineRunning = false;
      s.events.push('engineStopped');
    }
    if (s.engineRunning && (s.fuelKg <= 0 || d.engine <= 0)) {
      s.engineRunning = false;
      s.events.push('engineStopped');
    }

    const mass = aircraftMass(a, aero, s);
    _qInv.copy(s.quat).invert();
    const vb = s.vel.clone().applyQuaternion(_qInv);
    const v = vb.length();
    const rho = airDensity(s.pos.y);
    const qbar = 0.5 * rho * v * v;
    const span = a.wingSpan, chord = aero.meanChord, area = a.wingArea;

    // Engine: power falls with damage, a damaged propeller wastes thrust.
    const powerW = s.engineRunning
      ? totalPowerW(a) * enginePowerFactor(a, s.pos.y) * Math.max(0.08, s.throttleActual) * (0.25 + 0.75 * d.engine)
      : 0;
    const propEff = 0.15 + 0.85 * d.propeller;
    const thrust = Math.min(aero.staticThrustPerWatt * powerW, (PROP_EFFICIENCY * powerW) / Math.max(v, 1)) * propEff;
    s.fuelKg = Math.max(0, s.fuelKg - ((powerW * 0.001 * SFC_KG_PER_KWH) / 3600) * h);
    {
      const ambient = 15;
      const cooling = 15 * clamp01(v / 120);
      const liquid = isLiquidCooled(a);
      const coolantPenalty = liquid ? (1 - s.coolantLevel) * 90 : 0;
      const oilPenalty = (1 - s.oilLevel) * 70;
      const target = s.engineRunning ? 60 + 52 * s.throttleActual - cooling + (1 - d.engine) * 40 + coolantPenalty + oilPenalty : ambient;
      s.engineTemp += (target - s.engineTemp) * 0.04 * h;
      if (assists.engineOverheat && s.engineTemp > 112) d.engine = Math.max(0, d.engine - 0.004 * (s.engineTemp - 112) * h);
      // Seizure: no oil at power, or extreme heat.
      if (s.engineRunning && (s.oilLevel <= 0.05 || s.engineTemp > 150)) {
        d.engine = 0;
        s.engineRunning = false;
        s.events.push('engineSeized');
      }
    }

    const forceBody = new Vector3(0, 0, -thrust);
    let rollM = 0, pitchM = 0, yawM = 0;
    s.stalled = false;

    if (v > 0.5) {
      const alpha = Math.atan2(-vb.y, -vb.z);
      const beta = Math.asin(clamp(vb.x / v, -1, 1));
      const ias = v * Math.sqrt(rho / SEA_LEVEL_DENSITY);
      const over = Math.max(0, ias * 3.6 - a.controlStiffeningKmh) / (0.35 * a.controlStiffeningKmh);
      const stiff = 1 / (1 + over * over);

      // Lift
      const cl0 = aero.cl0 + 0.45 * s.flapsFraction;
      const clMax = aero.clMax + 0.55 * s.flapsFraction;
      const alphaS = (clMax - cl0) / aero.clAlpha;
      const alphaNegS = (-0.75 * clMax - cl0) / aero.clAlpha;
      let cl: number;
      let stallSeverity = 0;
      if (alpha >= alphaNegS && alpha <= alphaS) {
        cl = cl0 + aero.clAlpha * alpha;
      } else {
        const overshoot = alpha > alphaS ? alpha - alphaS : alphaNegS - alpha;
        const blend = smoothstep(0, 10 * DEG, overshoot);
        const flat = 1.05 * Math.sin(2 * alpha);
        const edge = alpha > alphaS ? clMax : -0.75 * clMax;
        cl = lerp(edge, flat, blend);
        stallSeverity = smoothstep(0, 6 * DEG, overshoot);
        s.stalled = true;
      }
      const wl = d.wingLDetached ? 0 : d.wingL, wr = d.wingRDetached ? 0 : d.wingR;
      const wingAvg = 0.5 * (wl + wr);
      const oneWing = d.wingLDetached || d.wingRDetached;
      const lift = qbar * area * cl * (oneWing ? 0.4 : 0.3 + 0.7 * wingAvg);

      // Drag
      const gearDrag = a.retractableGear ? 0.022 * s.gearFraction : 0;
      const diveBrake = a.diveBrakes && c.diveBrakes ? 0.09 : 0;
      const stallDrag = s.stalled ? 0.6 * sq(Math.sin(alpha)) : 0;
      const damageDrag = 0.02 * (2 - s.damage.wingL - s.damage.wingR) + 0.01 * (1 - s.damage.structure);
      const cd = aero.cd0 + (cl * cl) / (Math.PI * OSWALD * aero.aspectRatio) + 0.05 * s.flapsFraction + gearDrag + diveBrake + stallDrag + damageDrag;

      const dy = vb.y, dz = vb.z;
      const dl = Math.sqrt(dy * dy + dz * dz) || 1;
      forceBody.y += (-dz / dl) * lift;
      forceBody.z += (dy / dl) * lift;
      forceBody.addScaledVector(vb, (-qbar * area * cd) / v);
      forceBody.x += -0.9 * beta * qbar * area;

      // Moments in pilot convention
      const vd = Math.max(v, 5);
      const p = -s.omega.z, q = s.omega.x, r = -s.omega.y;
      const pHat = (p * span) / (2 * vd), qHat = (q * chord) / (2 * vd), rHat = (r * span) / (2 * vd);

      let pitchIn = c.pitch;
      if (assists.stallProtection && alpha > 0.85 * alphaS && pitchIn > 0) {
        pitchIn *= clamp01(1 - (alpha - 0.85 * alphaS) / (0.15 * alphaS));
      }
      let yawIn = c.yaw;
      if (assists.autoCoordinate) yawIn = clamp(yawIn + clamp(beta * 6, -0.6, 0.6) + 0.25 * c.roll, -1, 1);
      if (assists.autoTrim && !s.onGround && v > 30) {
        const fwdY = new Vector3(0, 0, -1).applyQuaternion(s.quat).y;
        const pitchAngle = Math.asin(clamp(fwdY, -1, 1));
        const clNeed = (mass * GRAVITY * Math.cos(pitchAngle)) / Math.max(qbar * area, 1);
        const alphaNeed = clamp((clNeed - cl0) / aero.clAlpha, -2 * DEG, 0.7 * alphaS);
        s.trimAlpha = moveToward(s.trimAlpha, alphaNeed, 1.5 * DEG * h);
      }

      const stallControl = (1 - 0.5 * stallSeverity) * (0.35 + 0.65 * d.pilot);
      const elevator = 0.3 * pitchIn * a.pitchAuthority * stiff * (0.2 + 0.8 * s.damage.elevator) * stallControl;
      const tailEff = d.tailDetached ? 0 : 0.4 + 0.6 * d.tail;
      const cm = -1.2 * (alpha - s.trimAlpha) * (d.tailDetached ? 0.15 : 1) + elevator * tailEff - 30 * qHat;
      pitchM += qbar * area * chord * cm * (d.tailDetached ? 1 : 0.4 + 0.6 * d.tail);
      if (d.tailDetached) pitchM -= qbar * area * chord * 0.08; // nose drops without a tailplane

      const aileron = 0.045 * c.roll * a.rollAuthority * stiff * (0.2 + 0.8 * s.damage.aileron) * stallControl * (d.wingLDetached || d.wingRDetached ? 0.3 : 1);
      const dropSign = Math.sign(r + 0.01) || 1;
      const wingDrop = 0.06 * stallSeverity * dropSign * (a.slats ? 0.35 : 1);
      const clRoll = aileron - 0.5 * pHat - 0.08 * beta + wingDrop;
      rollM += qbar * area * span * clRoll;
      // Lift imbalance between damaged or missing wings rolls the aircraft toward the weak side.
      const liftL = d.wingLDetached ? 0 : 0.3 + 0.7 * d.wingL, liftR = d.wingRDetached ? 0 : 0.3 + 0.7 * d.wingR;
      rollM += 0.5 * qbar * area * Math.max(cl, 0.3) * (liftL - liftR) * span * 0.3;
      if (d.propeller < 0.6 && s.engineRunning) rollM += Math.sin(s.time * 47) * qbar * area * span * 0.002 * (1 - d.propeller); // vibration

      const rudder = 0.055 * yawIn * a.yawAuthority * stiff * (0.2 + 0.8 * s.damage.rudder);
      const torque = -0.012 * s.throttleActual * clamp(45 / vd, 0, 3);
      const cn = 0.09 * beta * (0.3 + 0.7 * s.damage.tail) + rudder - 0.14 * rHat - 0.012 * c.roll + torque;
      yawM += qbar * area * span * cn;

      s.alphaDeg = alpha * RAD;
      s.betaDeg = beta * RAD;
      s.iasKmh = ias * 3.6;
    } else {
      s.alphaDeg = 0;
      s.betaDeg = 0;
      s.iasKmh = 0;
    }
    s.tasKmh = v * 3.6;

    // Ground and water contact, evaluated per component.
    const contact: Contact = { force: new Vector3(), torque: new Vector3(), touching: false, impactSpeed: 0 };
    const gearOut = s.gearFraction > 0.95 && !s.gearCollapsed;
    const water = !!ground.water;
    const gnd: GroundSample = water ? { height: ground.height, normal: ground.normal, friction: 0.4, water: true } : ground;
    if (gearOut && !water) {
      const legs: [Vector3, 'gearL' | 'gearR' | 'gearTail', number, number, number][] = [
        [aero.mainGearL, 'gearL', aero.mainK, aero.mainC, 0],
        [aero.mainGearR, 'gearR', aero.mainK, aero.mainC, 0],
        // Right rudder turns the tail wheel left, which swings the nose right.
        [aero.tailWheel, 'gearTail', aero.tailK, aero.tailC, c.yaw * 18 * DEG],
      ];
      for (let li = 0; li < legs.length; li++) {
        const [pt, leg, k, cc, steer] = legs[li];
        if (d[leg] <= 0) continue;
        const one: Contact = { force: new Vector3(), torque: new Vector3(), touching: false, impactSpeed: 0 };
        addContact(s, pt, k * (0.5 + 0.5 * d[leg]), cc, leg === 'gearTail' ? 0.5 : 0.8, steer, leg === 'gearTail' ? 0 : c.brakes, gnd, one);
        const wasTouching = s.legTouch[li];
        s.legTouch[li] = one.touching;
        if (!one.touching) continue;
        contact.force.add(one.force);
        contact.torque.add(one.torque);
        contact.touching = true;
        contact.impactSpeed = Math.max(contact.impactSpeed, one.impactSpeed);
        if (wasTouching) continue; // damage is decided at the moment of touchdown
        if (one.impactSpeed > 4.6) {
          d[leg] = 0;
          s.events.push(leg === 'gearL' ? 'gearCollapseL' : leg === 'gearR' ? 'gearCollapseR' : 'gearCollapseTail');
        } else if (one.impactSpeed > 3.2) {
          d[leg] = Math.max(0, d[leg] - 0.4);
          s.events.push('hardLanding');
        }
      }
      if (d.gearL <= 0 && d.gearR <= 0) s.gearCollapsed = true;
    }
    // Hard points: belly, nose (propeller), wing tips and tail.
    const bk = aero.mainK * 2, bc = aero.mainC * 2;
    const rough: GroundSample = { height: gnd.height, normal: gnd.normal, friction: water ? 0.25 : 0.45, water };
    const hard: Contact = { force: new Vector3(), torque: new Vector3(), touching: false, impactSpeed: 0 };
    const speed = s.vel.length();
    const points: [Vector3, string][] = [[BELLY, 'belly'], [NOSE, 'nose'], [TAIL_PT, 'tail']];
    if (!d.wingLDetached) points.push([TIP_L, 'tipL']);
    if (!d.wingRDetached) points.push([TIP_R, 'tipR']);
    let breakup = false;
    for (const [pt, name] of points) {
      const one: Contact = { force: new Vector3(), torque: new Vector3(), touching: false, impactSpeed: 0 };
      addContact(s, pt, water ? bk * 0.35 : bk, bc, water ? 0.3 : 1, 0, 1, rough, one);
      if (!one.touching) continue;
      hard.force.add(one.force);
      hard.torque.add(one.torque);
      hard.touching = true;
      hard.impactSpeed = Math.max(hard.impactSpeed, one.impactSpeed);
      const vn = one.impactSpeed;
      s.maxImpact = Math.max(s.maxImpact, vn);
      if (name === 'nose') {
        if (d.propeller > 0 && (s.engineRunning || speed > 8)) {
          d.propeller = 0;
          s.events.push('propStrike');
        }
        if (vn > 9) d.engine = 0;
        if (vn > 12 && speed > 35) breakup = true;
      } else if (name === 'tipL' || name === 'tipR') {
        const left = name === 'tipL';
        if (speed > 28 || vn > 8) {
          if (left) d.wingLDetached = true;
          else d.wingRDetached = true;
          d.fuelLeak += 0.6;
          s.events.push(left ? 'wingDetachL' : 'wingDetachR');
        } else if (left) d.wingL = Math.max(0, d.wingL - vn * 0.05);
        else d.wingR = Math.max(0, d.wingR - vn * 0.05);
      } else if (name === 'tail') {
        if (vn > 8) {
          d.tailDetached = true;
          s.events.push('tailDetach');
        } else d.tail = Math.max(0, d.tail - vn * 0.04);
      } else {
        // Belly: a controlled belly landing is survivable; a steep impact is not.
        if (vn > 11 || (vn > 7 && speed > 60)) breakup = true;
        else if (!s.crashLanded && speed > 12 && !s.events.includes('bellyLanding')) s.events.push('bellyLanding');
        d.structure = Math.max(0.02, d.structure - 0.0035 * speed * h);
      }
      if (water && (vn > 9 || speed > 62)) breakup = true;
    }
    if (hard.touching && speed > 85) breakup = true;
    if (breakup) {
      s.crashed = true;
      s.breakupSpeed = speed;
      d.structure = 0;
      s.events.push('breakup');
      s.omega.set(0, 0, 0);
      break;
    }
    s.onGround = contact.touching || hard.touching;
    // Came to rest on its belly or in the water: crash-landed (not flyable, crew can survive).
    if (hard.touching && !gearOut && speed < 1.5 && !s.crashLanded) {
      s.crashLanded = true;
      s.engineRunning = false;
      if (water) {
        s.ditched = true;
        s.events.push('ditched');
      }
    }
    if (contact.touching && !hard.touching && s.vel.y < -0.5 && contact.impactSpeed > 0.5 && !s.events.includes('touchdown')) s.events.push('touchdown');
    if (water) {
      // Water drag on anything in the water.
      if (hard.touching || contact.touching) s.vel.multiplyScalar(1 - Math.min(0.5, 1.8 * h));
      // Buoyancy fades: a ditched aircraft slowly sinks.
      if (s.ditched) s.pos.y -= 0.03 * h;
    }

    // Totals: torque in body frame, standard right-hand vector = (M, -N, -L)
    const forceWorld = forceBody.applyQuaternion(s.quat).add(contact.force).add(hard.force);
    const torque = new Vector3(pitchM, -yawM, -rollM).add(contact.torque).add(hard.torque);
    s.vel.addScaledVector(forceWorld, h / mass);
    s.vel.y -= GRAVITY * h;
    s.pos.addScaledVector(s.vel, h);
    s.omega.x += (torque.x / aero.inertia.x) * h;
    s.omega.y += (torque.y / aero.inertia.y) * h;
    s.omega.z += (torque.z / aero.inertia.z) * h;
    if (s.onGround) s.omega.multiplyScalar(1 - Math.min(0.9, 2 * h));
    integrateBody(s.quat, s.omega, h);

    _qInv.copy(s.quat).invert();
    s.gLoad = forceWorld.applyQuaternion(_qInv).y / (mass * GRAVITY);

    if (assists.structuralFailure && s.gLoad > a.gLimit) {
      const o = (s.gLoad - a.gLimit) * 0.6 * h;
      s.damage.wingL = Math.max(0, s.damage.wingL - o);
      s.damage.wingR = Math.max(0, s.damage.wingR - o);
    }
    // Overstressed wings fold; a wing with no strength left separates.
    if (!s.damage.wingLDetached && s.damage.wingL <= 0.02) {
      s.damage.wingLDetached = true;
      s.events.push('wingDetachL');
    }
    if (!s.damage.wingRDetached && s.damage.wingR <= 0.02) {
      s.damage.wingRDetached = true;
      s.events.push('wingDetachR');
    }
    if (!s.damage.tailDetached && s.damage.tail <= 0.02) {
      s.damage.tailDetached = true;
      s.events.push('tailDetach');
    }
    s.time += h;
  }
}

// ---------------------------------------------------------------------------------------------
// Aircraft database (approximate public-source figures; see DEVELOPMENT_STATUS.md)
// ---------------------------------------------------------------------------------------------
const PL = Faction.Poland;
const DE = Faction.Germany;

const BASE = {
  crew: 1, engines: 1, retractableGear: false, flaps: false, slats: false, diveBrakes: false,
  rollAuthority: 1, pitchAuthority: 1, yawAuthority: 1, gunConvergence: 300,
  guns: [] as FixedGun[], gunners: [] as GunnerStation[], bombs: [] as BombBay[],
};

export const AIRCRAFT: readonly AircraftSpec[] = [
  {
    ...BASE, id: 'pzl_p11c', name: 'PZL P.11c', side: PL, role: 'fighter', gullWing: true,
    note: 'Main Polish fighter of 1939. Gull wing, fixed gear, light wing loading: out-turns faster German types.',
    wingSpan: 10.72, length: 7.55, height: 2.85, wingArea: 17.9, emptyMass: 1147, maxTakeoffMass: 1630, fuelKg: 230,
    powerKwPerEngine: 474, ratedAltitude: 4500, maxSpeedKmh: 375, maxSpeedAltitude: 5000, stallSpeedKmh: 115,
    rollAuthority: 1.05, pitchAuthority: 1.05, controlStiffeningKmh: 420, gLimit: 9, neverExceedKmh: 600,
    guns: [{ weapon: 'km_wz33', pos: [-1.9, 0.3, -0.6], ammo: 500 }, { weapon: 'km_wz33', pos: [1.9, 0.3, -0.6], ammo: 500 }],
    colors: { top: 0x5a5c3a, bottom: 0x8c9496 },
  },
  {
    ...BASE, id: 'pzl_p7a', name: 'PZL P.7a', side: PL, role: 'fighter', gullWing: true,
    note: 'Obsolete by 1939 but still in front-line service.',
    wingSpan: 10.57, length: 6.98, height: 2.69, wingArea: 17.9, emptyMass: 1090, maxTakeoffMass: 1476, fuelKg: 200,
    powerKwPerEngine: 357, ratedAltitude: 4000, maxSpeedKmh: 327, maxSpeedAltitude: 4000, stallSpeedKmh: 105,
    controlStiffeningKmh: 380, gLimit: 9, neverExceedKmh: 520,
    guns: [{ weapon: 'km_wz33', pos: [-0.3, 0.5, -1.2], ammo: 500 }, { weapon: 'km_wz33', pos: [0.3, 0.5, -1.2], ammo: 500 }],
    colors: { top: 0x5f603d, bottom: 0x8c9496 },
  },
  {
    ...BASE, id: 'pzl_23b', name: 'PZL.23B Karaś', side: PL, role: 'lightBomber', crew: 3,
    note: 'Polish light bomber / reconnaissance aircraft with a crew of three.',
    wingSpan: 13.95, length: 9.68, height: 3.3, wingArea: 26.8, emptyMass: 1928, maxTakeoffMass: 3526, fuelKg: 450,
    powerKwPerEngine: 507, ratedAltitude: 3600, maxSpeedKmh: 319, maxSpeedAltitude: 3600, stallSpeedKmh: 118, flaps: true,
    rollAuthority: 0.75, pitchAuthority: 0.85, controlStiffeningKmh: 360, gLimit: 6, neverExceedKmh: 500,
    guns: [{ weapon: 'km_wz33', pos: [0.4, -0.2, -1.8], ammo: 500 }],
    gunners: [
      { name: 'Rear gunner', weapon: 'km_wz37', pos: [0, 0.9, 1.5], yawCenterDeg: 180, yawHalfArcDeg: 70, pitchMinDeg: -10, pitchMaxDeg: 60, ammo: 364 },
      { name: 'Ventral gunner', weapon: 'km_wz37', pos: [0, -0.8, 0.5], yawCenterDeg: 180, yawHalfArcDeg: 50, pitchMinDeg: -60, pitchMaxDeg: 5, ammo: 364 },
    ],
    bombs: [{ munition: 'bomb_pl100', count: 6 }],
    colors: { top: 0x5a5c3a, bottom: 0x8c9496 },
  },
  {
    ...BASE, id: 'pzl_37b', name: 'PZL.37B Łoś', side: PL, role: 'mediumBomber', crew: 4, engines: 2,
    note: 'Modern Polish twin-engine medium bomber with a crew of four.',
    wingSpan: 17.93, length: 12.92, height: 5.08, wingArea: 53.5, emptyMass: 4280, maxTakeoffMass: 8865, fuelKg: 1500,
    powerKwPerEngine: 685, ratedAltitude: 2800, maxSpeedKmh: 412, maxSpeedAltitude: 2800, stallSpeedKmh: 135,
    retractableGear: true, flaps: true, rollAuthority: 0.55, pitchAuthority: 0.75, yawAuthority: 0.8,
    controlStiffeningKmh: 380, gLimit: 4.5, neverExceedKmh: 520,
    gunners: [
      { name: 'Nose gunner', weapon: 'km_wz37', pos: [0, 0, -5.8], yawCenterDeg: 0, yawHalfArcDeg: 50, pitchMinDeg: -40, pitchMaxDeg: 30, ammo: 364 },
      { name: 'Dorsal gunner', weapon: 'km_wz37', pos: [0, 1.2, 1.5], yawCenterDeg: 180, yawHalfArcDeg: 80, pitchMinDeg: -5, pitchMaxDeg: 65, ammo: 364 },
      { name: 'Ventral gunner', weapon: 'km_wz37', pos: [0, -1.0, 2.5], yawCenterDeg: 180, yawHalfArcDeg: 50, pitchMinDeg: -60, pitchMaxDeg: 5, ammo: 364 },
    ],
    bombs: [{ munition: 'bomb_pl100', count: 20 }],
    colors: { top: 0x5a5c3a, bottom: 0x8c9496 },
  },
  {
    ...BASE, id: 'bf109e1', name: 'Messerschmitt Bf 109 E-1', side: DE, role: 'fighter',
    note: 'Fast and well armed; heavy ailerons at high speed, automatic slats soften the stall.',
    wingSpan: 9.87, length: 8.64, height: 2.6, wingArea: 16.2, emptyMass: 2010, maxTakeoffMass: 2510, fuelKg: 300,
    powerKwPerEngine: 809, ratedAltitude: 4500, maxSpeedKmh: 550, maxSpeedAltitude: 4400, stallSpeedKmh: 150,
    retractableGear: true, flaps: true, slats: true, controlStiffeningKmh: 400, gLimit: 10, neverExceedKmh: 750,
    guns: [
      { weapon: 'mg17', pos: [-0.25, 0.55, -1.5], ammo: 1000 }, { weapon: 'mg17', pos: [0.25, 0.55, -1.5], ammo: 1000 },
      { weapon: 'mg17', pos: [-2.3, -0.2, -0.4], ammo: 500 }, { weapon: 'mg17', pos: [2.3, -0.2, -0.4], ammo: 500 },
    ],
    colors: { top: 0x3d4a3a, bottom: 0x9fb4c2 },
  },
  {
    ...BASE, id: 'bf110c', name: 'Messerschmitt Bf 110 C', side: DE, role: 'heavyFighter', crew: 2, engines: 2,
    note: 'Twin-engine Zerstoerer with a heavy nose armament and a rear gunner.',
    wingSpan: 16.25, length: 12.3, height: 3.5, wingArea: 38.4, emptyMass: 5150, maxTakeoffMass: 6750, fuelKg: 950,
    powerKwPerEngine: 809, ratedAltitude: 4500, maxSpeedKmh: 540, maxSpeedAltitude: 6000, stallSpeedKmh: 160,
    retractableGear: true, flaps: true, slats: true, rollAuthority: 0.7, pitchAuthority: 0.9, controlStiffeningKmh: 420,
    gLimit: 7, neverExceedKmh: 700,
    guns: [
      { weapon: 'mg17', pos: [-0.2, 0.2, -3.5], ammo: 1000 }, { weapon: 'mg17', pos: [0.2, 0.2, -3.5], ammo: 1000 },
      { weapon: 'mg17', pos: [-0.2, -0.1, -3.5], ammo: 1000 }, { weapon: 'mg17', pos: [0.2, -0.1, -3.5], ammo: 1000 },
      { weapon: 'mg_ff', pos: [-0.3, -0.5, -2.5], ammo: 180 }, { weapon: 'mg_ff', pos: [0.3, -0.5, -2.5], ammo: 180 },
    ],
    gunners: [{ name: 'Radio operator / gunner', weapon: 'mg15', pos: [0, 0.9, 1.0], yawCenterDeg: 180, yawHalfArcDeg: 70, pitchMinDeg: -10, pitchMaxDeg: 60, ammo: 750 }],
    colors: { top: 0x3d4a3a, bottom: 0x9fb4c2 },
  },
  {
    ...BASE, id: 'ju87b1', name: 'Junkers Ju 87 B-1 Stuka', side: DE, role: 'diveBomber', crew: 2,
    note: 'Dive bomber with dive brakes and a rear gunner. Built to bomb in a steep dive.',
    wingSpan: 13.8, length: 11.1, height: 4.01, wingArea: 31.9, emptyMass: 2760, maxTakeoffMass: 4340, fuelKg: 360,
    powerKwPerEngine: 735, ratedAltitude: 4000, maxSpeedKmh: 383, maxSpeedAltitude: 4000, stallSpeedKmh: 125,
    flaps: true, diveBrakes: true, gullWing: true, rollAuthority: 0.7, pitchAuthority: 0.95, controlStiffeningKmh: 450,
    gLimit: 8.5, neverExceedKmh: 600,
    guns: [{ weapon: 'mg17', pos: [-2.6, -0.4, -0.8], ammo: 500 }, { weapon: 'mg17', pos: [2.6, -0.4, -0.8], ammo: 500 }],
    gunners: [{ name: 'Rear gunner', weapon: 'mg15', pos: [0, 0.8, 1.2], yawCenterDeg: 180, yawHalfArcDeg: 60, pitchMinDeg: -10, pitchMaxDeg: 60, ammo: 900 }],
    bombs: [{ munition: 'bomb_sc250', count: 1 }, { munition: 'bomb_sc50', count: 4 }],
    colors: { top: 0x3d4a3a, bottom: 0x9fb4c2 },
  },
  {
    ...BASE, id: 'he111p2', name: 'Heinkel He 111 P-2', side: DE, role: 'mediumBomber', crew: 4, engines: 2,
    note: 'Medium bomber with three defensive MG 15 positions.',
    wingSpan: 22.6, length: 16.4, height: 4.0, wingArea: 87.6, emptyMass: 6200, maxTakeoffMass: 13300, fuelKg: 2000,
    powerKwPerEngine: 809, ratedAltitude: 4500, maxSpeedKmh: 398, maxSpeedAltitude: 5000, stallSpeedKmh: 140,
    retractableGear: true, flaps: true, rollAuthority: 0.45, pitchAuthority: 0.7, yawAuthority: 0.75,
    controlStiffeningKmh: 380, gLimit: 4, neverExceedKmh: 520,
    gunners: [
      { name: 'Nose gunner', weapon: 'mg15', pos: [0, 0, -7.5], yawCenterDeg: 0, yawHalfArcDeg: 40, pitchMinDeg: -40, pitchMaxDeg: 30, ammo: 375 },
      { name: 'Dorsal gunner', weapon: 'mg15', pos: [0, 1.3, 1.0], yawCenterDeg: 180, yawHalfArcDeg: 80, pitchMinDeg: -5, pitchMaxDeg: 65, ammo: 375 },
      { name: 'Ventral gunner', weapon: 'mg15', pos: [0, -1.3, 0.5], yawCenterDeg: 180, yawHalfArcDeg: 50, pitchMinDeg: -60, pitchMaxDeg: 5, ammo: 375 },
    ],
    bombs: [{ munition: 'bomb_sc250', count: 8 }],
    colors: { top: 0x3d4a3a, bottom: 0x9fb4c2 },
  },
  {
    ...BASE, id: 'do17z', name: 'Dornier Do 17 Z', side: DE, role: 'mediumBomber', crew: 4, engines: 2,
    note: 'Fast "flying pencil" medium bomber.',
    wingSpan: 18, length: 15.8, height: 4.56, wingArea: 55, emptyMass: 5210, maxTakeoffMass: 8590, fuelKg: 1150,
    powerKwPerEngine: 662, ratedAltitude: 4000, maxSpeedKmh: 410, maxSpeedAltitude: 4000, stallSpeedKmh: 135,
    retractableGear: true, flaps: true, rollAuthority: 0.55, pitchAuthority: 0.75, yawAuthority: 0.8,
    controlStiffeningKmh: 400, gLimit: 4.5, neverExceedKmh: 600,
    gunners: [
      { name: 'Nose gunner', weapon: 'mg15', pos: [0, 0, -6.5], yawCenterDeg: 0, yawHalfArcDeg: 40, pitchMinDeg: -40, pitchMaxDeg: 30, ammo: 375 },
      { name: 'Dorsal gunner', weapon: 'mg15', pos: [0, 1.0, 1.0], yawCenterDeg: 180, yawHalfArcDeg: 70, pitchMinDeg: -5, pitchMaxDeg: 60, ammo: 375 },
      { name: 'Ventral gunner', weapon: 'mg15', pos: [0, -1.2, 0.5], yawCenterDeg: 180, yawHalfArcDeg: 50, pitchMinDeg: -60, pitchMaxDeg: 5, ammo: 375 },
    ],
    bombs: [{ munition: 'bomb_sc50', count: 20 }],
    colors: { top: 0x3d4a3a, bottom: 0x9fb4c2 },
  },
];

const aeroCache = new Map<string, AeroModel>();

export function findAircraft(id: string): AircraftSpec {
  const a = AIRCRAFT.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown aircraft ${id}`);
  return a;
}

export function aeroFor(a: AircraftSpec): AeroModel {
  let m = aeroCache.get(a.id);
  if (!m) {
    m = calibrate(a);
    aeroCache.set(a.id, m);
  }
  return m;
}

/** Public-source reference information shown in the hangar (approximate; see DEVELOPMENT_STATUS.md). */
export interface AircraftInfo {
  country: string;
  inService: string;
  engine: string;
  liquidCooled: boolean;
}

export const AIRCRAFT_INFO: Record<string, AircraftInfo> = {
  pzl_p11c: { country: 'Poland (PZL, Warsaw)', inService: '1935', engine: 'Bristol Mercury radial, licence-built by PZL', liquidCooled: false },
  pzl_p7a: { country: 'Poland (PZL, Warsaw)', inService: '1933', engine: 'Bristol Jupiter radial, licence-built', liquidCooled: false },
  pzl_23b: { country: 'Poland (PZL, Warsaw)', inService: '1936', engine: 'Bristol Pegasus radial, licence-built by PZL', liquidCooled: false },
  pzl_37b: { country: 'Poland (PZL, Warsaw)', inService: '1938', engine: '2 x Bristol Pegasus XX radial, licence-built by PZL', liquidCooled: false },
  bf109e1: { country: 'Germany (Messerschmitt)', inService: '1939', engine: 'Daimler-Benz DB 601A, inverted V12, liquid-cooled', liquidCooled: true },
  bf110c: { country: 'Germany (Messerschmitt)', inService: '1939', engine: '2 x Daimler-Benz DB 601A, liquid-cooled', liquidCooled: true },
  ju87b1: { country: 'Germany (Junkers)', inService: '1938', engine: 'Junkers Jumo 211, inverted V12, liquid-cooled', liquidCooled: true },
  he111p2: { country: 'Germany (Heinkel)', inService: '1939', engine: '2 x Daimler-Benz DB 601A, liquid-cooled', liquidCooled: true },
  do17z: { country: 'Germany (Dornier)', inService: '1939', engine: '2 x Bramo 323 Fafnir radial', liquidCooled: false },
};

export const isLiquidCooled = (a: AircraftSpec): boolean => AIRCRAFT_INFO[a.id]?.liquidCooled ?? false;
