// Crewed, mounted weapons (heavy machine guns now; anti-aircraft guns can use the same system): the
// specifications, the arc a mount allows, the belt or clip feed and the heating of the barrel.
// Pure data and arithmetic, no three.js scene objects: the entity (src/entities/emplacedGun.ts), the
// crew AI (src/ai/gunnerAI.ts), the HUD and the tests all read from here.
//
// September 1939:
// - ckm wz. 30: the Polish licence copy of the Browning M1917, 7.92x57 Mauser, recoil operated, firing from
//   a closed bolt, water-cooled (about 3.3 l in the jacket), 250-round canvas belts fed from the left, on
//   the wz. 30 tripod. About 600 rounds a minute. The standard Polish heavy machine gun.
// - ckm wz. 08: the Maxim MG 08 the Polish Army kept from the German stocks, 7.92x57, closed bolt, about
//   4 l of water in the jacket, 250-round cloth belts fed from the right, on the sledge mount (Schlitten 08,
//   "sanie"). About 500 rounds a minute; heavy (about 26 kg with water, plus 38 kg of sledge).
// - MG 34 on the Lafette 34: 7.92x57 s.S., open bolt (no cook-off), air-cooled with a quick barrel change,
//   fed from the left by linked belts (50-round lengths joined to 250 or 300 in the Patronenkasten 34),
//   about 800-900 rounds a minute, laid with the MGZ 34 optical sight on the heavy (s.MG) tripod.
// None of these had a shield in 1939 field use: the gunner lies or sits in the open behind the gun.
//
// Anti-aircraft guns on the same system (antiAircraft: true; all-round traverse, fire control in
// src/sim/antiair.ts, crews in src/ai/gunnerAI.ts):
// - 40 mm Bofors wz. 36: the Swedish Bofors L/60 bought and licence-built for the Polish Army, on the
//   two-axle carriage lowered onto its four jacks. About 120 rounds a minute, 4-round clips fed from above
//   by the loaders, HE tracer shells (0.9 kg, 850 m/s) with a percussion fuze and a self-destroying element;
//   effective against aircraft up to about 3,000 m of slant range. Laid by two layers with hand-wheels,
//   a ring sight. Batteries of them defended Warsaw, the railway junctions and the armies in the field.
// - 2 cm Flak 30: the Luftwaffe's (and the army's) light flak gun on its triangular ground mount, one
//   layer with hand-wheels, 20-round box magazines, about 280 rounds a minute cyclic (120 practical);
//   2 cm Sprgr. L/Spur with tracer and self-destroying element; effective to about 2,000 m. Used as
//   readily against ground targets (light vehicles, machine-gun posts, men in the open) as against
//   aircraft, which the Bofors in Polish service, short as the batteries were of guns, was not.
// The self-destruct times are approximate (the end of the tracer's burn): about 8 s for the 40 mm, 5.5 s
// for the 2 cm round.
import { clamp, DEG, wrapRad } from '../core/math';
import { Faction } from './ballistics';

export type Cooling = 'water' | 'air';
export type GunnerStance = 'stand' | 'crouch' | 'prone';
/** Sound class of the shot (matches core/audio ShotKind). */
export type EmplacedShot = 'mg' | 'cannon' | 'aircraftGun' | 'tankGun';

export interface EmplacedSpec {
  id: string;
  name: string;
  /** Side that issues it (AI crews only man their own side's guns; a player may turn a captured one). */
  side: Faction;
  /** Model id: public/models/emplaced/<model>.glb (procedural stand-in while it is missing). */
  model: string;
  /** Mount description for the HUD and the docs. */
  mount: string;
  munition: string;
  muzzleVelocity: number;
  /** Cyclic rate, rounds a minute. */
  rpm: number;
  /** Rounds in one belt (or clip). */
  beltRounds: number;
  /** Belts (or clips) kept at the gun besides the one loaded. */
  spareBelts: number;
  feedName: string;
  /** Belt change by the gunner alone, seconds (an assistant feeding the belt makes it faster). */
  beltChangeS: number;
  /** Half arc of traverse either side of the emplacement's facing, degrees (180 = all round). */
  traverseDeg: number;
  elevMinDeg: number;
  elevMaxDeg: number;
  /** How fast the crew can lay the gun, degrees a second (the player's mouse is limited to it too). */
  slewDegS: number;
  /** Cone half-angle of the mount's dispersion with a cool barrel, degrees. */
  dispersionDeg: number;
  /** Sight: vertical field of view looking through it (degrees) and how far its range drum goes (metres). */
  sightFov: number;
  sightMaxRange: number;
  /** Height of the bore axis above the ground (trunnions), metres; distance from pivot to muzzle. */
  boreHeight: number;
  muzzleForward: number;
  /** Gunner's position behind the pivot (metres back, metres to the side +right) and his stance. */
  seatBack: number;
  gunnerStance: GunnerStance;
  /** Side the belt comes in from (-1 left, +1 right): where the assistant lies or kneels. */
  feedSide: -1 | 1;
  cooling: Cooling;
  /** Water in the jacket when full, litres (water-cooled). */
  waterL: number;
  /** Water cans kept at the gun to refill the jacket (water-cooled). */
  waterCans: number;
  /** Spare barrels (air-cooled) and the time to change one (or to refill the jacket), seconds. */
  spareBarrels: number;
  serviceS: number;
  /** Fires from a closed bolt: a hot chamber can cook off a round. */
  closedBolt: boolean;
  tracerEvery: number;
  shot: EmplacedShot;
  /** Can lay on aircraft (anti-aircraft mounts): AI crews lead air targets. */
  antiAircraft: boolean;
  /** Steel shield in front of the crew. */
  shield: boolean;
  /** Effective range for the AI, metres. */
  aiRange: number;
  crew: number;
  weightKg: number;
  /** Heat a round leaves in the barrel, relative to a 7.92 mm round in an MG barrel (default 1). */
  heatScale?: number;
  /** Self-destroying element of the shell: seconds of flight before it bursts (anti-aircraft shells). */
  selfDestructS?: number;
  /** Anti-aircraft guns: the range out to which the crew also engage ground targets (0 or absent: never). */
  groundRange?: number;
  /** Fed by clips or magazines rather than belts (the HUD's wording). */
  clips?: boolean;
  /** The HUD's word for one load when it is neither a belt, a clip nor a magazine (the Type 92's strips). */
  feedUnit?: string;
}

/** The HUD's word for one load of the gun: belt, clip, magazine or the spec's own word. */
export function feedUnit(spec: EmplacedSpec): string {
  return spec.feedUnit ?? (spec.clips ? (spec.beltRounds <= 5 ? 'clip' : 'magazine') : 'belt');
}

const PL = Faction.Poland;
const DE = Faction.Germany;

export const EMPLACED: readonly EmplacedSpec[] = [
  {
    id: 'ckm_wz30', name: 'ckm wz. 30', side: PL, model: 'ckm_wz30', mount: 'tripod wz. 30',
    munition: '792_s_pl', muzzleVelocity: 845, rpm: 600, beltRounds: 250, spareBelts: 7, feedName: '250-round canvas belt', beltChangeS: 7.5,
    traverseDeg: 40, elevMinDeg: -12, elevMaxDeg: 15, slewDegS: 80, dispersionDeg: 0.12, sightFov: 40, sightMaxRange: 2400,
    boreHeight: 0.55, muzzleForward: 0.95, seatBack: 1.05, gunnerStance: 'crouch', feedSide: -1,
    cooling: 'water', waterL: 3.3, waterCans: 2, spareBarrels: 0, serviceS: 14, closedBolt: true,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 700, crew: 2, weightKg: 13.6 + 23,
  },
  {
    id: 'ckm_wz08', name: 'ckm wz. 08 (Maxim)', side: PL, model: 'ckm_wz08', mount: 'sledge mount (sanie)',
    munition: '792_s_pl', muzzleVelocity: 845, rpm: 500, beltRounds: 250, spareBelts: 7, feedName: '250-round cloth belt', beltChangeS: 8.5,
    traverseDeg: 35, elevMinDeg: -15, elevMaxDeg: 17, slewDegS: 60, dispersionDeg: 0.13, sightFov: 42, sightMaxRange: 2000,
    boreHeight: 0.6, muzzleForward: 1.05, seatBack: 1.15, gunnerStance: 'crouch', feedSide: 1,
    cooling: 'water', waterL: 4.0, waterCans: 2, spareBarrels: 0, serviceS: 15, closedBolt: true,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 650, crew: 2, weightKg: 26.4 + 38,
  },
  {
    // Soviet Maxim M1910/30 on the Sokolov wheeled mount: 7.62x54R from 250-round cloth belts, about 600 rounds a
    // minute, water-cooled (4 L), 64 kg with the mount and shield. The Polish wz. 08 sledge-mount model stands in
    // (the same Maxim action) until a Sokolov mount is built.
    id: 'maxim1910', name: 'Maxim M1910/30', side: PL, model: 'ckm_wz08', mount: 'Sokolov wheeled mount',
    munition: '762x54r', muzzleVelocity: 865, rpm: 600, beltRounds: 250, spareBelts: 7, feedName: '250-round cloth belt', beltChangeS: 8.5,
    traverseDeg: 35, elevMinDeg: -15, elevMaxDeg: 17, slewDegS: 60, dispersionDeg: 0.13, sightFov: 42, sightMaxRange: 2000,
    boreHeight: 0.6, muzzleForward: 1.05, seatBack: 1.15, gunnerStance: 'crouch', feedSide: 1,
    cooling: 'water', waterL: 4.0, waterCans: 2, spareBarrels: 0, serviceS: 15, closedBolt: true,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 650, crew: 2, weightKg: 20.3 + 43.5,
  },
  {
    id: 'mg34_lafette', name: 'MG 34 (Lafette 34)', side: DE, model: 'mg34_lafette', mount: 'Lafette 34 tripod, MGZ 34 sight',
    munition: '792_ss', muzzleVelocity: 755, rpm: 850, beltRounds: 300, spareBelts: 6, feedName: '300-round linked belt (6 x 50)', beltChangeS: 5.5,
    traverseDeg: 30, elevMinDeg: -18, elevMaxDeg: 18, slewDegS: 90, dispersionDeg: 0.1, sightFov: 22, sightMaxRange: 3500,
    boreHeight: 0.42, muzzleForward: 0.75, seatBack: 1.25, gunnerStance: 'prone', feedSide: -1,
    cooling: 'air', waterL: 0, waterCans: 0, spareBarrels: 2, serviceS: 6, closedBolt: false,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 800, crew: 2, weightKg: 12.1 + 23.6,
  },
  {
    // MG 42 on the Lafette 42 (the MG 34's tripod adapted): 7.92x57, roller-locked, open bolt, about 1,200 rounds a
    // minute, quick barrel change, 50-round belts joined to 250/300 in the box; the gun of the Atlantic Wall's Tobruks
    // and trenches at Omaha. The model is the MG 34 on its Lafette (stand-in until an MG 42 model exists).
    id: 'mg42_lafette', name: 'MG 42 (Lafette 42)', side: DE, model: 'mg34_lafette', mount: 'Lafette 42 tripod, MGZ 34 sight',
    munition: '792_ss', muzzleVelocity: 755, rpm: 1200, beltRounds: 300, spareBelts: 8, feedName: '300-round linked belt (6 x 50)', beltChangeS: 5,
    traverseDeg: 35, elevMinDeg: -18, elevMaxDeg: 18, slewDegS: 95, dispersionDeg: 0.14, sightFov: 22, sightMaxRange: 3500,
    boreHeight: 0.42, muzzleForward: 0.75, seatBack: 1.25, gunnerStance: 'prone', feedSide: -1,
    cooling: 'air', waterL: 0, waterCans: 0, spareBarrels: 3, serviceS: 5, closedBolt: false,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 900, crew: 2, weightKg: 11.6 + 20.5,
  },
  {
    // Type 92 (1932), the Japanese heavy machine gun of the Army and the Special Naval Landing Forces (the guns in
    // Betio's sea wall): Hotchkiss-pattern, gas operated, 7.7x58 Arisaka, air-cooled by the deep fins on the barrel,
    // fed from the left by 30-round metal strips, about 450 rounds a minute (the slow knock that named it the
    // Woodpecker), on its three-legged tripod with sockets for the carrying poles. The gunner sat behind the spade
    // grips, the loader knelt on the left with the strips. Model: tools/blender/emplaced_pacific.py.
    id: 'type92_hmg', name: 'Type 92 heavy machine gun', side: DE, model: 'type92_hmg', mount: 'Type 92 tripod, leaf sight',
    munition: '77_arisaka', muzzleVelocity: 730, rpm: 450, beltRounds: 30, spareBelts: 36, feedName: '30-round feed strip', beltChangeS: 2.5,
    traverseDeg: 35, elevMinDeg: -15, elevMaxDeg: 15, slewDegS: 70, dispersionDeg: 0.11, sightFov: 40, sightMaxRange: 2700,
    boreHeight: 0.55, muzzleForward: 0.865, seatBack: 0.95, gunnerStance: 'crouch', feedSide: -1,
    cooling: 'air', waterL: 0, waterCans: 0, spareBarrels: 1, serviceS: 12, closedBolt: false,
    tracerEvery: 5, shot: 'mg', antiAircraft: false, shield: false, aiRange: 850, crew: 2, weightKg: 27.6 + 27.7, clips: true, feedUnit: 'strip',
  },
  {
    id: 'bofors_wz36', name: '40 mm Bofors wz. 36', side: PL, model: 'bofors_wz36', mount: 'carriage on jacks, ring sight',
    munition: '40_bofors_he', muzzleVelocity: 850, rpm: 120, beltRounds: 4, spareBelts: 60, feedName: '4-round clip', beltChangeS: 2.0,
    traverseDeg: 180, elevMinDeg: -5, elevMaxDeg: 90, slewDegS: 32, dispersionDeg: 0.12, sightFov: 50, sightMaxRange: 3000,
    boreHeight: 1.55, muzzleForward: 2.9, seatBack: 1.2, gunnerStance: 'crouch', feedSide: 1,
    cooling: 'air', waterL: 0, waterCans: 0, spareBarrels: 1, serviceS: 25, closedBolt: false,
    tracerEvery: 1, shot: 'cannon', antiAircraft: true, shield: false, aiRange: 3000, crew: 6, weightKg: 1980,
    heatScale: 2.5, selfDestructS: 8, groundRange: 0, clips: true,
  },
  {
    id: 'flak30', name: '2 cm Flak 30', side: DE, model: 'flak30', mount: 'ground mount (Dreieckslafette)',
    munition: '20_flak_he', muzzleVelocity: 900, rpm: 280, beltRounds: 20, spareBelts: 18, feedName: '20-round magazine', beltChangeS: 3.5,
    traverseDeg: 180, elevMinDeg: -12, elevMaxDeg: 90, slewDegS: 36, dispersionDeg: 0.14, sightFov: 45, sightMaxRange: 2200,
    boreHeight: 0.95, muzzleForward: 1.95, seatBack: 1.1, gunnerStance: 'crouch', feedSide: -1,
    cooling: 'air', waterL: 0, waterCans: 0, spareBarrels: 1, serviceS: 10, closedBolt: false,
    tracerEvery: 1, shot: 'cannon', antiAircraft: true, shield: false, aiRange: 2000, crew: 5, weightKg: 450,
    heatScale: 1.4, selfDestructS: 5.5, groundRange: 1000, clips: true,
  },
];

/** The heavy machine guns (the ground-only mounts). */
export const HMG_IDS = EMPLACED.filter((e) => !e.antiAircraft).map((e) => e.id);
/** The anti-aircraft guns. */
export const AA_IDS = EMPLACED.filter((e) => e.antiAircraft).map((e) => e.id);

export function findEmplaced(id: string): EmplacedSpec {
  const s = EMPLACED.find((e) => e.id === id);
  if (!s) throw new Error(`Unknown emplaced weapon ${id}`);
  return s;
}

/** Seconds between rounds at the cyclic rate. */
export const emplacedInterval = (s: EmplacedSpec): number => 60 / s.rpm;

/** Rounds kept at the gun when it is placed (loaded belt plus spares). */
export const totalRounds = (s: EmplacedSpec): number => s.beltRounds * (1 + s.spareBelts);

/**
 * Keeps a lay inside what the mount allows: yaw is the offset from the emplacement's facing (radians,
 * wrapped to -pi..pi), pitch the elevation of the bore (radians, up positive).
 */
export function clampAim(s: EmplacedSpec, yaw: number, pitch: number): { yaw: number; pitch: number } {
  const t = s.traverseDeg >= 180 ? Math.PI : s.traverseDeg * DEG;
  const y = wrapRad(yaw);
  return { yaw: s.traverseDeg >= 180 ? y : clamp(y, -t, t), pitch: clamp(pitch, s.elevMinDeg * DEG, s.elevMaxDeg * DEG) };
}

/** True when a direction (yaw offset from the facing, radians) lies inside the traverse arc, with a margin. */
export function inArc(s: EmplacedSpec, yawOffset: number, marginDeg = 0): boolean {
  if (s.traverseDeg >= 180) return true;
  return Math.abs(wrapRad(yawOffset)) <= (s.traverseDeg + marginDeg) * DEG;
}

// ---------------------------------------------------------------------------------------------
// Heat. A 7.92 mm round leaves roughly 3 kJ in a water jacket (about a third of its propellant's energy)
// and about 1 kJ in an air-cooled barrel (much of it goes off with the gas and the case). From cold the water
// of a ckm wz. 30 boils after some 350 rounds of continuous fire; it then boils away at 2260 kJ a litre,
// which is why water-cooled guns could fire belt after belt for many minutes, the jacket steaming, and only
// grew dangerous when the water ran out. An MG 34 barrel reaches about 500 C after 250 rounds of hard
// firing: the manual's point for a barrel change.
// ---------------------------------------------------------------------------------------------
export const AMBIENT_C = 15;
const WATER_KJ_PER_K_L = 4.18;
const BOIL_KJ_PER_L = 2260;
/** Steel of the jacket and barrel of a water-cooled gun, kJ/K. */
const JACKET_STEEL_KJ_K = 1.6;
const WATER_SHOT_KJ = 3.2;
/** Air-cooled barrel: heat per round (kJ) and heat capacity (kJ/K, about 1 kg of steel). */
const AIR_SHOT_KJ = 1.0;
const AIR_BARREL_KJ_K = 0.5;
/** Newtonian cooling rates (1/s). */
const AIR_COOL = 0.012;
const WATER_COOL = 0.0009;
const DRY_JACKET_COOL = 0.006;

/** Barrel temperature (C) at which an air-cooled barrel should be changed, and the dangerous levels. */
export const BARREL_WARN_C = 420;
export const BARREL_JAM_C = 560;
export const BARREL_RUIN_C = 760;
export const COOKOFF_C = 420;

export interface HeatState {
  /** Barrel (and, water-cooled, jacket water) temperature, C. */
  tempC: number;
  /** Water in the jacket, litres (0 for air-cooled). */
  waterL: number;
  /** Spare barrels kept at the gun and their temperatures (air-cooled). */
  spares: number[];
  /** The barrel was overheated past ruin: it shoots wide until it is changed. */
  worn: boolean;
}

export function newHeat(s: EmplacedSpec): HeatState {
  return { tempC: AMBIENT_C, waterL: s.cooling === 'water' ? s.waterL : 0, spares: Array.from({ length: s.spareBarrels }, () => AMBIENT_C), worn: false };
}

/** Heat capacity of what the round warms (kJ/K) and the energy it leaves (kJ). */
function capacity(s: EmplacedSpec, h: HeatState): { c: number; e: number } {
  if (s.cooling === 'water') return h.waterL > 0 ? { c: JACKET_STEEL_KJ_K + h.waterL * WATER_KJ_PER_K_L, e: WATER_SHOT_KJ } : { c: JACKET_STEEL_KJ_K, e: WATER_SHOT_KJ };
  return { c: AIR_BARREL_KJ_K, e: AIR_SHOT_KJ };
}

/** One round fired: the barrel warms; a water jacket at the boil loses water instead. */
export function heatShot(s: EmplacedSpec, h: HeatState): void {
  const c = capacity(s, h).c, e = capacity(s, h).e * (s.heatScale ?? 1);
  if (s.cooling === 'water' && h.waterL > 0) {
    const room = Math.max(0, (100 - h.tempC) * c);
    if (e <= room) h.tempC += e / c;
    else {
      h.tempC = 100;
      h.waterL = Math.max(0, h.waterL - (e - room) / BOIL_KJ_PER_L);
    }
  } else h.tempC += e / c;
  if (h.tempC > BARREL_RUIN_C) h.worn = true;
}

/** Cooling over dt seconds (also the spare barrels lying by the gun). Returns true while the jacket boils. */
export function coolHeat(s: EmplacedSpec, h: HeatState, dt: number, ambient = AMBIENT_C): boolean {
  const k = s.cooling === 'air' ? AIR_COOL : h.waterL > 0 ? WATER_COOL : DRY_JACKET_COOL;
  h.tempC = ambient + (h.tempC - ambient) * Math.exp(-k * dt);
  for (let i = 0; i < h.spares.length; i++) h.spares[i] = ambient + (h.spares[i] - ambient) * Math.exp(-AIR_COOL * dt);
  return s.cooling === 'water' && h.waterL > 0 && h.tempC >= 99.5;
}

/** Spread multiplier from heat: a hot barrel throws its rounds wider, a burnt-out one much wider. */
export function heatSpread(h: HeatState): number {
  const over = Math.max(0, h.tempC - 300) / 260;
  return (1 + over * over) * (h.worn ? 3 : 1);
}

// ---------------------------------------------------------------------------------------------
// The gun's working state: belt, cycling, belt change, barrel change or water refill, stoppages.
// ---------------------------------------------------------------------------------------------
export type ServiceKind = 'belt' | 'barrel' | 'water' | 'stoppage';

export class GunMechanism {
  readonly spec: EmplacedSpec;
  /** Rounds in the belt in the gun. */
  ammo: number;
  /** Full belts (or clips) still at the gun. */
  belts: number;
  waterCans: number;
  readonly heat: HeatState;
  cooldown = 0;
  /** Work in progress (belt change, barrel change, refilling, clearing a stoppage) and its time left. */
  busy: ServiceKind | null = null;
  busyLeft = 0;
  busyTotal = 0;
  /** Seconds since the last round (for effects and the HUD). */
  sinceShot = 99;
  /** Rounds fired in the current burst (trigger held). */
  burst = 0;
  /** Rounds fired since the gun was placed. */
  fired = 0;

  constructor(spec: EmplacedSpec) {
    this.spec = spec;
    this.ammo = spec.beltRounds;
    this.belts = spec.spareBelts;
    this.waterCans = spec.waterCans;
    this.heat = newHeat(spec);
  }

  get working(): boolean {
    return this.busy !== null;
  }

  /** 0..1 through the work in progress. */
  get busyPhase(): number {
    return this.busy && this.busyTotal > 0 ? 1 - this.busyLeft / this.busyTotal : 0;
  }

  /** Rounds at the gun (loaded and in spare belts). */
  get rounds(): number {
    return this.ammo + this.belts * this.spec.beltRounds;
  }

  /** The barrel or jacket needs attention: air-cooled too hot, water-cooled running dry. */
  get needsService(): boolean {
    const s = this.spec;
    if (s.cooling === 'air') return (this.heat.tempC > BARREL_WARN_C || this.heat.worn) && this.heat.spares.length > 0;
    return this.heat.waterL < s.waterL * 0.25 && this.waterCans > 0;
  }

  canFire(): boolean {
    return !this.busy && this.cooldown <= 0 && this.ammo > 0;
  }

  /**
   * Fires one round if the gun can. `roll` is a 0..1 random number for stoppages of an overheated gun.
   * Returns false when it did not fire.
   */
  fire(roll = 1): boolean {
    if (!this.canFire()) return false;
    this.ammo--;
    this.fired++;
    this.burst++;
    // Successive rounds keep the cyclic rate exactly however the frames fall (carry the remainder).
    this.cooldown += emplacedInterval(this.spec);
    this.sinceShot = 0;
    heatShot(this.spec, this.heat);
    // A very hot barrel: misfeeds and stoppages (the gunner clears them).
    if (this.heat.tempC > BARREL_JAM_C && roll < 0.004 * (this.heat.tempC - BARREL_JAM_C) / 40) this.startWork('stoppage', 2.5);
    return true;
  }

  /** Releases the trigger (ends the burst). */
  release(): void {
    this.burst = 0;
    if (this.cooldown < 0) this.cooldown = 0;
  }

  private startWork(kind: ServiceKind, seconds: number): void {
    this.busy = kind;
    this.busyLeft = this.busyTotal = seconds;
    this.burst = 0;
  }

  /** Starts a belt change; `assisted` when a loader feeds the new belt. False if there is nothing to do. */
  startReload(assisted = false): boolean {
    if (this.busy || this.belts <= 0 || this.ammo >= this.spec.beltRounds) return false;
    this.startWork('belt', this.spec.beltChangeS * (assisted ? 0.6 : 1));
    return true;
  }

  /** Starts a barrel change (air-cooled) or refills the jacket from a water can (water-cooled). */
  startService(assisted = false): boolean {
    if (this.busy) return false;
    const s = this.spec;
    if (s.cooling === 'air') {
      if (!this.heat.spares.length) return false;
      this.startWork('barrel', s.serviceS * (assisted ? 0.75 : 1));
      return true;
    }
    if (this.waterCans <= 0 || this.heat.waterL >= s.waterL - 0.05) return false;
    this.startWork('water', s.serviceS * (assisted ? 0.7 : 1));
    return true;
  }

  /**
   * Time passes. `roll` (0..1) decides a cook-off of a closed-bolt gun with a red-hot chamber; returns true
   * when a round cooked off (the entity fires it).
   */
  update(dt: number, roll = 1): boolean {
    // a negative cooldown carries the remainder of a frame into the next round while the trigger is held
    this.cooldown = Math.max(-0.25, this.cooldown - dt);
    this.sinceShot += dt;
    coolHeat(this.spec, this.heat, dt);
    if (this.busy) {
      this.busyLeft -= dt;
      if (this.busyLeft <= 0) this.finishWork();
    }
    if (this.spec.closedBolt && !this.busy && this.ammo > 0 && this.sinceShot > 0.3 && this.heat.tempC > COOKOFF_C && roll < dt * 0.25) {
      this.ammo--;
      this.fired++;
      this.sinceShot = 0;
      heatShot(this.spec, this.heat);
      return true;
    }
    return false;
  }

  private finishWork(): void {
    const kind = this.busy;
    this.busy = null;
    this.busyLeft = 0;
    if (kind === 'belt' && this.belts > 0) {
      // the part belt is taken out and kept (rounds are not lost; it is refilled by hand later)
      const left = this.ammo;
      this.ammo = this.spec.beltRounds;
      this.belts--;
      this.partial += left;
      while (this.partial >= this.spec.beltRounds) {
        this.partial -= this.spec.beltRounds;
        this.belts++;
      }
    } else if (kind === 'barrel') {
      const h = this.heat;
      // the coolest spare goes in, the hot one goes into the barrel case to cool
      let best = 0;
      for (let i = 1; i < h.spares.length; i++) if (h.spares[i] < h.spares[best]) best = i;
      const fresh = h.spares[best];
      h.spares[best] = h.worn ? AMBIENT_C : h.tempC;
      if (h.worn) h.spares.splice(best, 1); // a burnt-out barrel is not used again
      h.tempC = fresh;
      h.worn = false;
    } else if (kind === 'water') {
      this.waterCans--;
      this.heat.waterL = this.spec.waterL;
      // fresh water cools the jacket
      this.heat.tempC = Math.min(this.heat.tempC, 60);
    }
  }

  /** Rounds from part-used belts, gathered until they make a full belt again. */
  partial = 0;
}

// ---------------------------------------------------------------------------------------------
// Laying a machine gun on a man at range (the AI crews). The gun's own cone on the tripod is small (the
// spec's dispersionDeg: about 0.1 degree, some 0.4 m at 250 m), so how soon a burst finds a man is
// decided by the gunner's laying. His first burst on a new target goes where he judged it: off in line
// and in height by a fraction of a degree, more for a poorer gunner and for a small target far off (half
// a degree is two metres at 250 m). He then corrects from the strike of his rounds (dust, tracer) and
// walks the next burst in; the strikes are harder to read the further off they fall, and the hand on the
// traversing handles never gets him closer than a residual error that also grows with the range.
// The angles are standard deviations of the error in each axis, in degrees.
// ---------------------------------------------------------------------------------------------

/** Laying error of the first burst on a new target at `range` metres (degrees, per axis). `skill` 0..1. */
export function firstLayDeg(skill: number, range: number): number {
  return (0.4 + 0.5 * (1 - skill)) * (1 + range / 400);
}

/** Error left after walking the bursts in (degrees, per axis): the floor the corrections settle on. */
export function settledLayDeg(skill: number, range: number): number {
  return (0.12 + 0.16 * (1 - skill)) * (1 + range / 200);
}

/** Share of the error that remains after one correction from the strikes (0..1). */
export function walkInFactor(range: number): number {
  return 0.6 + 0.25 * Math.min(1, range / 400);
}

/**
 * The error of the next burst from the last one (degrees, one axis): the remaining part of the old error
 * plus a fresh error of the size the corrections settle on. `n` draws a standard normal. `over`: the burst
 * went high, over the target, where its strikes cannot be seen (they fall far beyond): the gunner can
 * hardly tell by how much, and corrects little (gunners bracket with a short burst for that reason).
 */
export function walkIn(prevDeg: number, skill: number, range: number, n: () => number, over = false): number {
  const k = over ? Math.max(0.9, walkInFactor(range)) : walkInFactor(range);
  return prevDeg * k + n() * settledLayDeg(skill, range) * Math.sqrt(1 - k * k);
}
