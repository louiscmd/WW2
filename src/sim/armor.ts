// Tanks: specifications, drive model, armour penetration, ricochets and the module/crew damage model.
import { clamp, DEG, GRAVITY, moveToward, Rng, smoothstep } from '../core/math';
import { Faction, isExplosive, Munition, penetrationAt } from './ballistics';

export type ArmorZone = 'hullFront' | 'hullSide' | 'hullRear' | 'turretFront' | 'turretSide' | 'turretRear' | 'top' | 'trackL' | 'trackR';
export type CrewRole = 'commander' | 'gunner' | 'loader' | 'driver' | 'radio';

export interface TankAmmo {
  munition: string;
  count: number;
}

export interface TankSpec {
  id: string;
  name: string;
  side: Faction;
  note: string;
  massT: number;
  powerKw: number;
  maxRoadKmh: number;
  maxReverseKmh: number;
  turretTraverseDegS: number;
  hullTraverseDegS: number;
  gunElevMin: number;
  gunElevMax: number;
  /** Turretless vehicles (TKS) aim the hull MG within this arc. */
  turretArcDeg?: number;
  length: number;
  width: number;
  height: number;
  /** Turret box [width, length, height] and offset forward of hull centre. */
  turret: [number, number, number];
  turretForward: number;
  barrelLength: number;
  /** Main gun weapon name shown on the HUD (null for MG-only vehicles). */
  gunName: string | null;
  muzzleVelocity: number;
  ammo: TankAmmo[];
  reloadS: number;
  /** Automatic cannon (2 cm KwK 30) fires bursts from a clip. */
  clipSize: number;
  clipFireRpm: number;
  mg: string;
  mgAmmo: number;
  armor: Record<'hullFront' | 'hullSide' | 'hullRear' | 'turretFront' | 'turretSide' | 'turretRear' | 'top', number>;
  /** Slope of the upper front plate from vertical, degrees (adds to impact angle). */
  frontSlopeDeg: number;
  crew: CrewRole[];
  color: number;
}

const PL = Faction.Poland;
const DE = Faction.Germany;

export const TANKS: readonly TankSpec[] = [
  {
    id: '7tp', name: '7TP', side: PL, note: 'Polish light tank with a 37 mm Bofors gun; outguns the Panzer I and II.',
    massT: 9.9, powerKw: 81, maxRoadKmh: 37, maxReverseKmh: 8, turretTraverseDegS: 18, hullTraverseDegS: 26,
    gunElevMin: -10, gunElevMax: 20, length: 4.6, width: 2.4, height: 2.27, turret: [1.5, 1.7, 0.75], turretForward: -0.1,
    barrelLength: 1.7, gunName: '37 mm wz. 37 (Bofors)', muzzleVelocity: 800,
    ammo: [{ munition: '37_bofors_ap', count: 50 }, { munition: '37_bofors_he', count: 30 }], reloadS: 4.5, clipSize: 1, clipFireRpm: 0,
    mg: 'ckm_wz30', mgAmmo: 3000,
    armor: { hullFront: 17, hullSide: 13, hullRear: 9, turretFront: 15, turretSide: 15, turretRear: 15, top: 5 }, frontSlopeDeg: 25,
    crew: ['commander', 'loader', 'driver'], color: 0x55593a,
  },
  {
    id: 'vickers_e', name: 'Vickers E (Polish, 47 mm)', side: PL, note: 'British-built light tank in Polish service, low-velocity 47 mm gun.',
    massT: 7.3, powerKw: 68, maxRoadKmh: 35, maxReverseKmh: 8, turretTraverseDegS: 16, hullTraverseDegS: 26,
    gunElevMin: -8, gunElevMax: 25, length: 4.88, width: 2.41, height: 2.16, turret: [1.4, 1.6, 0.7], turretForward: 0,
    barrelLength: 1.5, gunName: '47 mm Vickers 3-pdr', muzzleVelocity: 450,
    ammo: [{ munition: '47_vickers_ap', count: 25 }, { munition: '47_vickers_he', count: 24 }], reloadS: 5.5, clipSize: 1, clipFireRpm: 0,
    mg: 'ckm_wz30', mgAmmo: 3000,
    armor: { hullFront: 13, hullSide: 13, hullRear: 8, turretFront: 13, turretSide: 13, turretRear: 13, top: 5 }, frontSlopeDeg: 20,
    crew: ['commander', 'loader', 'driver'], color: 0x55593a,
  },
  {
    id: 'tks', name: 'TKS tankette', side: PL, note: 'Two-man tankette with a hull machine gun. Thin armour, very small.',
    massT: 2.6, powerKw: 31, maxRoadKmh: 40, maxReverseKmh: 8, turretTraverseDegS: 30, hullTraverseDegS: 40, turretArcDeg: 12,
    gunElevMin: -10, gunElevMax: 15, length: 2.58, width: 1.78, height: 1.32, turret: [0.9, 0.9, 0.35], turretForward: -0.5,
    barrelLength: 0.6, gunName: null, muzzleVelocity: 845,
    // The 1939 TKS carried a 7.92 mm ckm wz. 25 Hotchkiss (strip-fed, about 450-500 rounds a minute) in its ball
    // mount; a few were rearmed with the 20 mm nkm wz. 38 FK (not modelled).
    ammo: [], reloadS: 0, clipSize: 0, clipFireRpm: 0, mg: 'ckm_wz25', mgAmmo: 2000,
    armor: { hullFront: 10, hullSide: 8, hullRear: 8, turretFront: 10, turretSide: 8, turretRear: 8, top: 3 }, frontSlopeDeg: 30,
    crew: ['commander', 'driver'], color: 0x55593a,
  },
  {
    id: 'pz1b', name: 'Panzer I Ausf. B', side: DE, note: 'Training tank pressed into combat; twin MG 13 only.',
    massT: 5.8, powerKw: 74, maxRoadKmh: 40, maxReverseKmh: 10, turretTraverseDegS: 25, hullTraverseDegS: 30,
    gunElevMin: -12, gunElevMax: 22, length: 4.42, width: 2.06, height: 1.72, turret: [1.2, 1.3, 0.6], turretForward: 0.25,
    barrelLength: 0.8, gunName: null, muzzleVelocity: 760,
    ammo: [], reloadS: 0, clipSize: 0, clipFireRpm: 0, mg: 'mg13', mgAmmo: 2250,
    armor: { hullFront: 13, hullSide: 13, hullRear: 13, turretFront: 13, turretSide: 13, turretRear: 13, top: 6 }, frontSlopeDeg: 20,
    crew: ['commander', 'driver'], color: 0x4b4f4d,
  },
  {
    id: 'pz2c', name: 'Panzer II Ausf. C', side: DE, note: 'Most numerous German gun tank in Poland: 2 cm automatic cannon.',
    massT: 8.9, powerKw: 103, maxRoadKmh: 40, maxReverseKmh: 10, turretTraverseDegS: 22, hullTraverseDegS: 30,
    gunElevMin: -9, gunElevMax: 20, length: 4.81, width: 2.22, height: 1.99, turret: [1.3, 1.6, 0.65], turretForward: 0.1,
    barrelLength: 1.2, gunName: '2 cm KwK 30', muzzleVelocity: 780,
    ammo: [{ munition: '20_kwk30_ap', count: 90 }, { munition: '20_kwk30_he', count: 90 }], reloadS: 3.5, clipSize: 10, clipFireRpm: 280,
    mg: 'mg34', mgAmmo: 1425,
    armor: { hullFront: 14.5, hullSide: 14.5, hullRear: 14.5, turretFront: 14.5, turretSide: 14.5, turretRear: 14.5, top: 10 }, frontSlopeDeg: 15,
    crew: ['commander', 'gunner', 'driver'], color: 0x4b4f4d,
  },
  {
    id: 'pz3e', name: 'Panzer III Ausf. E', side: DE, note: 'Few were available in 1939; 30 mm armour and a 3.7 cm gun.',
    massT: 19.5, powerKw: 220, maxRoadKmh: 67, maxReverseKmh: 12, turretTraverseDegS: 20, hullTraverseDegS: 28,
    gunElevMin: -10, gunElevMax: 20, length: 5.38, width: 2.91, height: 2.44, turret: [1.9, 2.1, 0.8], turretForward: 0.2,
    barrelLength: 1.7, gunName: '3.7 cm KwK 36', muzzleVelocity: 745,
    ammo: [{ munition: '37_kwk36_aphe', count: 90 }, { munition: '37_kwk36_he', count: 30 }], reloadS: 4.0, clipSize: 1, clipFireRpm: 0,
    mg: 'mg34', mgAmmo: 3750,
    armor: { hullFront: 30, hullSide: 30, hullRear: 21, turretFront: 30, turretSide: 30, turretRear: 30, top: 12 }, frontSlopeDeg: 9,
    crew: ['commander', 'gunner', 'loader', 'driver', 'radio'], color: 0x4b4f4d,
  },
  {
    // Pz.Kpfw. IV Ausf. C (about 211 Ausf. A-C served in Poland): the support tank of the Panzer battalions,
    // 7.5 cm KwK 37 L/24 short gun firing a heavy HE shell (0.66 kg filler) against guns, bunkers and houses.
    // 300 PS Maybach HL 120, 30 mm front, 15 mm sides, five crew; one coaxial MG 34 (the Ausf. B/C had no hull
    // MG: a pistol and vision port in its place). 80 rounds of 75 mm, mostly HE.
    id: 'pz4c', name: 'Panzer IV Ausf. C', side: DE, note: 'Support tank with a short 7.5 cm gun: its HE shell blows big holes in buildings.',
    massT: 18.5, powerKw: 221, maxRoadKmh: 40, maxReverseKmh: 10, turretTraverseDegS: 14, hullTraverseDegS: 26,
    gunElevMin: -10, gunElevMax: 20, length: 5.92, width: 2.83, height: 2.68, turret: [1.8, 1.98, 0.92], turretForward: 0.65,
    barrelLength: 1.8, gunName: '7.5 cm KwK 37 L/24', muzzleVelocity: 420,
    ammo: [{ munition: '75_kwk37_he', count: 50 }, { munition: '75_kwk37_ap', count: 30 }], reloadS: 5.0, clipSize: 1, clipFireRpm: 0,
    mg: 'mg34', mgAmmo: 2700,
    armor: { hullFront: 30, hullSide: 15, hullRear: 15, turretFront: 30, turretSide: 15, turretRear: 15, top: 10 }, frontSlopeDeg: 9,
    crew: ['commander', 'gunner', 'loader', 'driver', 'radio'], color: 0x4b4f4d,
  },
];

export function findTank(id: string): TankSpec {
  const t = TANKS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown tank ${id}`);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Drive model
// ---------------------------------------------------------------------------------------------
export interface DriveState {
  /** Signed forward speed, m/s. */
  speed: number;
  /** Yaw rate, rad/s, positive = turning right. */
  yawRate: number;
}

export interface DriveInput {
  throttle: number; // -1..1
  steer: number; // -1..1, + right
}

/**
 * Advances the track drive. slopeSin is the sine of the uphill grade along the hull (positive = uphill).
 * Power-limited traction, rolling resistance, grade resistance and neutral steering.
 */
export function stepDrive(t: TankSpec, s: DriveState, input: DriveInput, slopeSin: number, offRoad: boolean, engineHealth: number,
  mobile: boolean, dt: number): void {
  const mass = t.massT * 1000;
  const maxFwd = (t.maxRoadKmh / 3.6) * (offRoad ? 0.7 : 1);
  const maxRev = t.maxReverseKmh / 3.6;
  if (!mobile || engineHealth <= 0) {
    s.speed = moveToward(s.speed, 0, 4 * dt);
    s.yawRate = moveToward(s.yawRate, 0, 2 * dt);
    return;
  }
  const power = t.powerKw * 1000 * clamp(engineHealth, 0.2, 1);
  const throttle = clamp(input.throttle, -1, 1);
  let force = 0;
  if (Math.abs(throttle) > 0.01) {
    const traction = 0.7 * mass * GRAVITY;
    force = Math.sign(throttle) * Math.min(traction, (0.8 * power) / Math.max(Math.abs(s.speed), 1.5)) * Math.abs(throttle);
    // Changing direction: brake first.
    if (Math.sign(throttle) !== Math.sign(s.speed) && Math.abs(s.speed) > 0.3) force = -Math.sign(s.speed) * 0.6 * mass * GRAVITY;
  }
  const rolling = (offRoad ? 0.09 : 0.035) * mass * GRAVITY;
  const grade = mass * GRAVITY * slopeSin;
  let accel = (force - grade) / mass;
  if (Math.abs(throttle) < 0.01) {
    // Engine braking and track drag bring the tank to a stop.
    s.speed = moveToward(s.speed, 0, (rolling / mass + 1.5) * dt);
    s.speed += (-grade / mass) * dt * 0.3;
  } else {
    accel -= Math.sign(s.speed || throttle) * rolling / mass;
    s.speed += accel * dt;
  }
  s.speed = clamp(s.speed, -maxRev, maxFwd);
  const speedFrac = Math.abs(s.speed) / maxFwd;
  const target = clamp(input.steer, -1, 1) * t.hullTraverseDegS * DEG * (1 - 0.45 * speedFrac);
  s.yawRate = moveToward(s.yawRate, target, 2.0 * dt);
}

/** Rotates the turret toward a target yaw (radians, hull-relative) at the traverse rate. */
export function traverse(current: number, target: number, rateDegS: number, dt: number, arcDeg?: number): number {
  let d = target - current;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const max = rateDegS * DEG * dt;
  let next = current + clamp(d, -max, max);
  if (arcDeg !== undefined) next = clamp(next, -arcDeg * DEG, arcDeg * DEG);
  return next;
}

// ---------------------------------------------------------------------------------------------
// Penetration
// ---------------------------------------------------------------------------------------------
export type HitOutcome = 'penetrated' | 'blocked' | 'ricochet';

export interface ArmorHitResult {
  outcome: HitOutcome;
  effectiveThicknessMm: number;
  penetrationMm: number;
  residualMm: number;
}

/**
 * Evaluates a hit on a plate of thicknessMm at angleDeg from the plate normal.
 * rand: uniform [0,1) used for the ricochet roll.
 */
export function evaluateArmorHit(m: Munition, impactVelocity: number, thicknessMm: number, angleDeg: number, rand: number): ArmorHitResult {
  const pen = penetrationAt(m, impactVelocity);
  const overmatch = m.diameterMm >= 3 * thicknessMm;
  const angle = clamp(angleDeg, 0, 89);
  const normalized = overmatch ? angle * 0.3 : Math.max(0, angle - m.normalizationDeg);
  const eff = thicknessMm / Math.max(Math.cos(Math.min(normalized, 80) * DEG), 0.17);
  if (!overmatch) {
    const ricochetChance = smoothstep(m.ricochetAngleDeg - 5, m.ricochetAngleDeg + 5, angle);
    if (rand < ricochetChance) return { outcome: 'ricochet', effectiveThicknessMm: eff, penetrationMm: pen, residualMm: 0 };
  }
  if (pen >= eff) return { outcome: 'penetrated', effectiveThicknessMm: eff, penetrationMm: pen, residualMm: pen - eff };
  return { outcome: 'blocked', effectiveThicknessMm: eff, penetrationMm: pen, residualMm: 0 };
}

// ---------------------------------------------------------------------------------------------
// Damage model
// ---------------------------------------------------------------------------------------------
export interface TankDamage {
  engine: number;
  transmission: number;
  trackL: number;
  trackR: number;
  gun: number;
  turretRing: number;
  ammoRack: number;
  fuel: number;
  crew: number[]; // health 0..1 per crew member (same order as spec.crew)
  structure: number;
  onFire: boolean;
  destroyed: boolean;
  cause: string;
}

export const newTankDamage = (t: TankSpec): TankDamage => ({
  engine: 1, transmission: 1, trackL: 1, trackR: 1, gun: 1, turretRing: 1, ammoRack: 1, fuel: 1,
  crew: t.crew.map(() => 1), structure: 1, onFire: false, destroyed: false, cause: '',
});

export const crewAlive = (t: TankSpec, d: TankDamage, role: CrewRole): boolean =>
  t.crew.some((r, i) => r === role && d.crew[i] > 0);

export const canDrive = (t: TankSpec, d: TankDamage): boolean =>
  !d.destroyed && d.engine > 0 && d.transmission > 0 && d.trackL > 0 && d.trackR > 0 && crewAlive(t, d, 'driver');

/** The gun can be served by the gunner, or by the commander if the gunner is out. */
export const canFire = (t: TankSpec, d: TankDamage): boolean =>
  !d.destroyed && d.gun > 0 && (crewAlive(t, d, 'gunner') || crewAlive(t, d, 'commander'));

/** Reload multiplier: slower without a loader (commander loads in 2-3 man tanks anyway). */
export function reloadFactor(t: TankSpec, d: TankDamage): number {
  if (t.crew.includes('loader') && !crewAlive(t, d, 'loader')) return 1.8;
  return 1;
}

const ZONE_MODULES: Record<ArmorZone, (keyof TankDamage | CrewRole)[]> = {
  hullFront: ['driver', 'transmission', 'radio', 'ammoRack'],
  hullSide: ['ammoRack', 'loader', 'fuel', 'engine', 'driver'],
  hullRear: ['engine', 'fuel', 'transmission'],
  turretFront: ['gun', 'gunner', 'commander', 'turretRing'],
  turretSide: ['commander', 'gunner', 'loader', 'turretRing', 'ammoRack'],
  turretRear: ['commander', 'loader', 'ammoRack'],
  top: ['engine', 'commander', 'fuel'],
  trackL: ['trackL'],
  trackR: ['trackR'],
};

function damageCrewRole(t: TankSpec, d: TankDamage, role: CrewRole, amount: number): void {
  const idx = t.crew.findIndex((r, i) => r === role && d.crew[i] > 0);
  if (idx >= 0) d.crew[idx] = Math.max(0, d.crew[idx] - amount);
}

function checkDestroyed(d: TankDamage, cause: string): void {
  if (d.destroyed) return;
  if (d.structure <= 0) {
    d.destroyed = true;
    d.cause = cause;
  } else if (d.crew.every((c) => c <= 0)) {
    d.destroyed = true;
    d.cause = 'crew knocked out';
  }
}

/** Applies the effect of a penetrating hit inside the given zone. */
export function applyPenetration(t: TankSpec, d: TankDamage, zone: ArmorZone, m: Munition, residualMm: number, rng: Rng): void {
  const bullet = m.kind === 'apBullet' || m.kind === 'bullet';
  const severity = bullet ? 0.35 : isExplosive(m) ? 1.5 : 0.6 + Math.min(0.8, residualMm / 25);
  for (const mod of ZONE_MODULES[zone]) {
    if (rng.next() > (bullet ? 0.45 : 0.75)) continue;
    const amount = severity * (0.5 + 0.5 * rng.next());
    if (mod === 'commander' || mod === 'gunner' || mod === 'loader' || mod === 'driver' || mod === 'radio') {
      damageCrewRole(t, d, mod, amount);
    } else if (mod === 'ammoRack') {
      d.ammoRack = Math.max(0, d.ammoRack - amount);
      if (!bullet && rng.next() < 0.35 * severity) {
        d.structure = 0;
        d.destroyed = true;
        d.cause = 'ammunition detonation';
        return;
      }
    } else if (mod === 'fuel') {
      d.fuel = Math.max(0, d.fuel - amount);
      if (!bullet && rng.next() < 0.25 * severity) d.onFire = true;
    } else {
      const key = mod as 'engine' | 'transmission' | 'trackL' | 'trackR' | 'gun' | 'turretRing';
      d[key] = Math.max(0, d[key] - amount);
    }
  }
  d.structure = Math.max(0, d.structure - 0.12 * severity);
  checkDestroyed(d, 'penetration');
}

/** Non-penetrating hit: tracks can still be broken, structure slightly worn. */
export function applyNonPenetration(d: TankDamage, zone: ArmorZone, m: Munition): void {
  const heavy = m.diameterMm >= 20;
  if (zone === 'trackL' && heavy) d.trackL = Math.max(0, d.trackL - 0.55);
  if (zone === 'trackR' && heavy) d.trackR = Math.max(0, d.trackR - 0.55);
  d.structure = Math.max(0, d.structure - (heavy ? 0.03 : 0.002));
  checkDestroyed(d, 'structural damage');
}

/** HE blast near or on the tank: damages tracks, and penetrates thin top armour if large enough. */
export function applyBlast(t: TankSpec, d: TankDamage, explosiveKg: number, distance: number, rng: Rng): void {
  if (explosiveKg <= 0) return;
  const blastPen = 7 * Math.cbrt(explosiveKg) / Math.max(1, distance * 0.6);
  if (blastPen > t.armor.top) {
    const sev = Math.min(2, blastPen / t.armor.top - 0.5);
    for (const mod of ['engine', 'commander', 'fuel'] as const) {
      if (rng.next() < 0.6) {
        if (mod === 'commander') damageCrewRole(t, d, 'commander', sev * 0.6);
        else d[mod] = Math.max(0, d[mod] - sev * 0.5);
      }
    }
    d.structure = Math.max(0, d.structure - 0.15 * sev);
  }
  if (distance < 2 + Math.cbrt(explosiveKg) * 2) {
    if (rng.next() < 0.5) d.trackL = Math.max(0, d.trackL - 0.4);
    if (rng.next() < 0.5) d.trackR = Math.max(0, d.trackR - 0.4);
  }
  checkDestroyed(d, 'blast');
}

/** Burning: fire spreads to structure; crew bails out eventually. */
export function tickFire(d: TankDamage, dt: number): void {
  if (!d.onFire || d.destroyed) return;
  d.structure = Math.max(0, d.structure - 0.05 * dt);
  d.engine = Math.max(0, d.engine - 0.1 * dt);
  if (d.structure <= 0) {
    d.destroyed = true;
    d.cause = 'fire';
  }
}

/** Engineer field repair. Returns true if anything was repaired. */
export function fieldRepair(d: TankDamage, amount: number): boolean {
  if (d.destroyed) return false;
  let any = false;
  for (const k of ['engine', 'transmission', 'trackL', 'trackR', 'gun', 'turretRing'] as const) {
    if (d[k] < 1) {
      d[k] = Math.min(1, d[k] + amount);
      any = true;
    }
  }
  if (d.onFire) {
    d.onFire = false;
    any = true;
  }
  return any;
}
