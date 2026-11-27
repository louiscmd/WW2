// Soft-skinned wheeled vehicles of 1939: trucks, staff cars and motorcycles with sidecars.
// Pure simulation (no rendering): specifications, a longitudinal/steering drive model with surface
// grip and rolling resistance, fuel use, and component damage. Figures are approximate public
// values; drag is derived so that each vehicle reaches its historical road speed on a level road.
import { Faction } from './ballistics';

export type WheeledKind = 'truck' | 'car' | 'motorcycle';

export interface SeatDef {
  name: string;
  /** Local position of the occupant's hips: x right, y up, z forward negative. */
  pos: [number, number, number];
  driver?: boolean;
}

export interface WheeledSpec {
  id: string;
  name: string;
  side: Faction;
  kind: WheeledKind;
  /** Operating mass with crew and some load, kg. */
  massKg: number;
  powerKw: number;
  maxRoadKmh: number;
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  wheelR: number;
  /** Turning circle radius at full lock, m. */
  turnRadius: number;
  fuelL: number;
  /** Road consumption at cruise, litres per 100 km. */
  litresPer100: number;
  seats: SeatDef[];
  /** Infantry carried in the back (AI convoys dismount them under fire). */
  cargoSeats: number;
  color: number;
  note: string;
}

const PL = Faction.Poland;
const DE = Faction.Germany;

export const WHEELED: readonly WheeledSpec[] = [
  {
    id: 'pf621', name: 'Polski Fiat 621 L', side: PL, kind: 'truck', massKg: 4300, powerKw: 34, maxRoadKmh: 60,
    length: 6.0, width: 2.1, height: 2.6, wheelbase: 3.6, wheelR: 0.45, turnRadius: 8.5, fuelL: 75, litresPer100: 25,
    seats: [{ name: 'Driver', pos: [-0.45, 1.25, -1.6], driver: true }, { name: 'Co-driver', pos: [0.45, 1.25, -1.6] }, { name: 'Cargo bed', pos: [0, 1.4, 0.9] }],
    cargoSeats: 12, color: 0x55573c,
    note: 'Licence-built 2.5-tonne lorry, the standard Polish Army truck of 1939.',
  },
  {
    id: 'pf508', name: 'Polski Fiat 508/III Łazik', side: PL, kind: 'car', massKg: 1250, powerKw: 18, maxRoadKmh: 80,
    length: 3.6, width: 1.45, height: 1.6, wheelbase: 2.3, wheelR: 0.32, turnRadius: 5.2, fuelL: 30, litresPer100: 11,
    seats: [{ name: 'Driver', pos: [-0.32, 0.75, -0.25], driver: true }, { name: 'Passenger', pos: [0.32, 0.75, -0.25] }, { name: 'Rear left', pos: [-0.32, 0.8, 0.6] }, { name: 'Rear right', pos: [0.32, 0.8, 0.6] }],
    cargoSeats: 0, color: 0x5a5c40,
    note: 'Light cross-country staff car built in Warsaw, used by staffs and reconnaissance.',
  },
  {
    id: 'sokol1000', name: 'Sokół 1000 M111 with sidecar', side: PL, kind: 'motorcycle', massKg: 520, powerKw: 16, maxRoadKmh: 100,
    length: 2.3, width: 1.6, height: 1.1, wheelbase: 1.45, wheelR: 0.33, turnRadius: 4.0, fuelL: 16, litresPer100: 6,
    seats: [{ name: 'Rider', pos: [-0.25, 0.85, 0.05], driver: true }, { name: 'Sidecar', pos: [0.5, 0.55, 0.1] }],
    cargoSeats: 0, color: 0x4f5238,
    note: 'Polish 1000 cc motorcycle (CWS Warsaw), used with a sidecar by reconnaissance units.',
  },
  {
    id: 'opelblitz', name: 'Opel Blitz 3.6-36S', side: DE, kind: 'truck', massKg: 5200, powerKw: 55, maxRoadKmh: 85,
    length: 6.0, width: 2.25, height: 2.7, wheelbase: 3.6, wheelR: 0.48, turnRadius: 8.0, fuelL: 82, litresPer100: 26,
    seats: [{ name: 'Driver', pos: [-0.45, 1.3, -1.6], driver: true }, { name: 'Co-driver', pos: [0.45, 1.3, -1.6] }, { name: 'Cargo bed', pos: [0, 1.45, 0.9] }],
    cargoSeats: 14, color: 0x4b4f4c,
    note: 'Three-tonne lorry, the most common German army truck.',
  },
  {
    id: 'horch901', name: 'Horch 901 (Kfz. 15)', side: DE, kind: 'car', massKg: 3000, powerKw: 59, maxRoadKmh: 90,
    length: 4.8, width: 1.85, height: 1.9, wheelbase: 3.1, wheelR: 0.4, turnRadius: 6.5, fuelL: 120, litresPer100: 25,
    seats: [{ name: 'Driver', pos: [-0.38, 0.95, -0.4], driver: true }, { name: 'Passenger', pos: [0.38, 0.95, -0.4] }, { name: 'Rear left', pos: [-0.38, 1.0, 0.7] }, { name: 'Rear right', pos: [0.38, 1.0, 0.7] }],
    cargoSeats: 0, color: 0x4b4f4c,
    note: 'Medium cross-country car with a V8, used as a command and radio car.',
  },
  {
    id: 'bmwr12', name: 'BMW R 12 with sidecar', side: DE, kind: 'motorcycle', massKg: 560, powerKw: 13.5, maxRoadKmh: 85,
    length: 2.3, width: 1.6, height: 1.1, wheelbase: 1.4, wheelR: 0.33, turnRadius: 4.0, fuelL: 14, litresPer100: 6,
    seats: [{ name: 'Rider', pos: [-0.25, 0.85, 0.05], driver: true }, { name: 'Sidecar', pos: [0.5, 0.55, 0.1] }],
    cargoSeats: 0, color: 0x4b4f4c,
    note: 'Sidecar combination of the motorcycle reconnaissance troops.',
  },
];

export const findWheeled = (id: string): WheeledSpec => {
  const s = WHEELED.find((v) => v.id === id);
  if (!s) throw new Error(`Unknown vehicle ${id}`);
  return s;
};

export type GroundKind = 'road' | 'field' | 'sand' | 'forest' | 'mud';

/** Rolling resistance and tyre grip by ground type (pneumatic tyres, 1930s tread). */
export const GROUND: Record<GroundKind, { crr: number; grip: number }> = {
  road: { crr: 0.016, grip: 0.75 },
  field: { crr: 0.07, grip: 0.55 },
  forest: { crr: 0.09, grip: 0.5 },
  sand: { crr: 0.16, grip: 0.42 },
  mud: { crr: 0.2, grip: 0.35 },
};

const G = 9.81;
const DRIVETRAIN = 0.85;

/** Aerodynamic drag factor (N per (m/s)^2) giving the historical top speed on a level road. */
export function dragFactor(s: WheeledSpec): number {
  const v = s.maxRoadKmh / 3.6;
  return Math.max(0.1, (s.powerKw * 1000 * DRIVETRAIN / v - GROUND.road.crr * s.massKg * G) / (v * v));
}

export interface WheeledDamage {
  /** 0..1 */
  engine: number;
  /** 0..1 each: front left, front right, rear left, rear right (motorcycles use 0 and 2). */
  tyres: [number, number, number, number];
  fuelTank: number;
  /** Litres per second leaking out. */
  fuelLeak: number;
  body: number;
  onFire: boolean;
  destroyed: boolean;
}

export const newWheeledDamage = (): WheeledDamage => ({ engine: 1, tyres: [1, 1, 1, 1], fuelTank: 1, fuelLeak: 0, body: 1, onFire: false, destroyed: false });

export interface WheeledDrive {
  /** Forward speed, m/s (negative = reversing). */
  speed: number;
  /** Front wheel angle, rad (positive = left). */
  wheel: number;
  /** Yaw rate, rad/s (positive = turning left). */
  yawRate: number;
  fuel: number;
  engineOn: boolean;
  /** True when the tyres are sliding sideways (too fast for the curve). */
  sliding: boolean;
}

export const newWheeledDrive = (s: WheeledSpec): WheeledDrive => ({ speed: 0, wheel: 0, yawRate: 0, fuel: s.fuelL * 0.8, engineOn: false, sliding: false });

export interface DriveInput {
  throttle: number;
  steer: number;
  brake: boolean;
}

/**
 * Advances speed, steering and fuel by dt. `slope` is the sine of the grade (positive uphill).
 * Returns the distance travelled forward.
 */
export function stepWheeled(s: WheeledSpec, d: WheeledDrive, dmg: WheeledDamage, inp: DriveInput, ground: GroundKind, slope: number, dt: number): number {
  const gr = GROUND[ground];
  const flat = dmg.tyres.filter((t) => t <= 0).length;
  const grip = gr.grip * (1 - flat * 0.12);
  const crr = gr.crr + flat * 0.05;
  const m = s.massKg;
  const v = d.speed;
  const running = d.engineOn && dmg.engine > 0 && d.fuel > 0;
  // Engine: constant power above a low-speed traction limit.
  let drive = 0;
  if (running && inp.throttle !== 0) {
    const p = s.powerKw * 1000 * DRIVETRAIN * (0.35 + 0.65 * dmg.engine);
    const tractionLimit = grip * m * G * (s.kind === 'motorcycle' ? 0.55 : 0.5);
    const reversing = inp.throttle < 0;
    if (reversing && v > 0.5) drive = 0; // must stop before reversing (brake below)
    else {
      const f = Math.min(p / Math.max(Math.abs(v), 2.5), tractionLimit) * Math.abs(inp.throttle);
      drive = reversing ? -Math.min(f, tractionLimit * 0.6) : f;
      if (reversing && v < -15 / 3.6) drive = 0; // reverse gear top speed
    }
  }
  const resist = crr * m * G + dragFactor(s) * v * v;
  let a = (drive - Math.sign(v) * resist) / m - G * slope;
  const braking = inp.brake || (inp.throttle < 0 && v > 0.5) || (inp.throttle > 0 && v < -0.5);
  if (braking) a -= Math.sign(v) * grip * G * 0.9;
  let nv = v + a * dt;
  // Coming to rest: no creeping back and forth.
  if ((braking || (drive === 0 && Math.abs(slope) < 0.08)) && Math.sign(nv) !== Math.sign(v) && v !== 0) nv = 0;
  if (Math.abs(nv) < 0.05 && drive === 0 && Math.abs(slope) < 0.08) nv = 0;
  d.speed = nv;
  // Steering: full lock from the turning circle, reduced at speed so the tyres can hold the curve.
  const lock = Math.atan(s.wheelbase / s.turnRadius);
  const vv = Math.max(Math.abs(nv), 1);
  const gripLock = Math.atan((s.wheelbase * grip * G * 0.9) / (vv * vv));
  const target = inp.steer * Math.min(lock, Math.max(gripLock, lock * 0.12));
  const rate = 1.2; // rad/s at the wheels
  d.wheel += Math.max(-rate * dt, Math.min(rate * dt, target - d.wheel));
  // Bicycle model; lateral acceleration beyond grip means sliding (wider line).
  let yawRate = (nv * Math.tan(d.wheel)) / s.wheelbase;
  const lat = Math.abs(yawRate * nv);
  d.sliding = lat > grip * G;
  if (d.sliding) yawRate *= (grip * G) / lat;
  // A flat front tyre pulls to its side.
  if (s.kind !== 'motorcycle') yawRate += ((dmg.tyres[0] <= 0 ? 1 : 0) - (dmg.tyres[1] <= 0 ? 1 : 0)) * 0.04 * Math.min(1, Math.abs(nv) / 5);
  d.yawRate = yawRate;
  // Fuel: proportional to work done plus idle; leaks from a holed tank.
  if (running) {
    const work = Math.max(0, drive * nv); // W
    const litresPerJ = s.litresPer100 / 100000 / ((dragFactor(s) * 15 * 15 + GROUND.road.crr * m * G) * 1); // calibrated at ~54 km/h
    d.fuel -= (work * litresPerJ + 0.0004 * s.powerKw / 30) * dt;
  }
  d.fuel = Math.max(0, d.fuel - dmg.fuelLeak * dt);
  return nv * dt;
}

/** Engineer field repair: engine, tyres and fuel tank patched up to a working state. */
export function repairWheeled(d: WheeledDamage, amount: number): boolean {
  if (d.destroyed) return false;
  let did = false;
  if (d.engine < 1) {
    d.engine = Math.min(1, d.engine + amount);
    did = true;
  }
  for (let i = 0; i < 4; i++) {
    if (d.tyres[i] < 1) {
      d.tyres[i] = 1;
      did = true;
    }
  }
  if (d.fuelLeak > 0) {
    d.fuelLeak = 0;
    d.fuelTank = Math.max(d.fuelTank, 0.5);
    did = true;
  }
  if (d.body < 1) {
    d.body = Math.min(1, d.body + amount * 0.5);
    did = true;
  }
  return did;
}
