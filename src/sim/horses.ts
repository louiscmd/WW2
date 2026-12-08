// Cavalry horses of 1939: the gaits, a drive model (acceleration, a turning radius that grows with speed, stamina
// for the gallop, slopes and going) and the horse's wounds. Pure simulation (no rendering).
//
// The Polish cavalry of 1939 rode sturdy half-bred warmbloods (wielkopolski, małopolski types), about 1.60 m at the
// withers and 500-600 kg. A troop horse walked at ~6 km/h, trotted at ~14, cantered at ~25 and galloped at 40-45 km/h,
// a gallop it could hold for a minute or two at most before it was blown. The Germans had riding horses too in 1939
// (the mounted squadron of each infantry division's reconnaissance battalion, the 1st Cavalry Brigade in East
// Prussia), but most of their horses pulled guns and wagons; as a gameplay choice only the Polish side rides here.
import { Faction } from './ballistics';
import type { MapId } from '../game/scenarios';
import type { WeaponCategory } from './infantry';

export type Gait = 'idle' | 'walk' | 'trot' | 'canter' | 'gallop';
export const GAITS: readonly Gait[] = ['idle', 'walk', 'trot', 'canter', 'gallop'];
/** Speed of each gait on firm level going, m/s. */
export const GAIT_SPEED: Record<Gait, number> = { idle: 0, walk: 1.7, trot: 4, canter: 7, gallop: 12 };

export interface HorseSpec {
  id: string;
  name: string;
  side: Faction;
  massKg: number;
  /** Height at the withers, m. */
  withers: number;
  length: number;
  width: number;
  /** Hit points (a soldier has 100). */
  health: number;
  /** Seconds of flat-out gallop from fresh until blown. */
  gallopS: number;
  note: string;
}

export const HORSE_PL: HorseSpec = {
  id: 'horse_pl', name: 'Cavalry horse', side: Faction.Poland, massKg: 560, withers: 1.6, length: 2.4, width: 0.7, health: 260, gallopS: 50,
  note: 'Half-bred troop horse of a Polish cavalry regiment, with the wz. 25 cavalry saddle, saddlebags, a rolled blanket and the carbine scabbard.',
};

/** Maps where Polish cavalry fought in September 1939: horses wait at every Polish spawn there. */
export const CAVALRY_MAPS: readonly MapId[] = ['mokra', 'bzura', 'kock', 'wizna', 'countryside', 'mlawa', 'tomaszow'];

export function horsesOnMap(map: MapId, mode: string): boolean {
  return mode === 'infantry' && CAVALRY_MAPS.includes(map);
}

/** Horses kept ready at a spawn: two at every Polish spawn, four more at the base's hitching line. */
export function horsesWanted(side: Faction, spawnKind: string): number {
  if (side !== Faction.Poland || spawnKind === 'airfield') return 0;
  return spawnKind === 'base' ? 2 + HITCH_SLOTS : 2;
}
export const HITCH_SLOTS = 4;

/**
 * Weapons a rider can fire from the saddle: a pistol, a sub-machine gun or a carbine/rifle, with much less accuracy
 * than on foot (see MOUNTED_SPREAD). Machine guns, anti-tank rifles and scoped rifles need the ground.
 */
export function canFireMounted(category: WeaponCategory, scoped = false): boolean {
  return (category === 'pistol' || category === 'smg' || category === 'rifle') && !scoped;
}
/** Spread multiplier for a shot from the saddle (on top of the shooter's speed). */
export const MOUNTED_SPREAD = 2.2;

export type HorseGround = 'road' | 'field' | 'sand' | 'forest' | 'mud';
/** Top speed fraction by going. */
export const GOING: Record<HorseGround, number> = { road: 1, field: 0.95, sand: 0.75, forest: 0.6, mud: 0.55 };

export interface HorseDrive {
  speed: number;
  yawRate: number;
  /** 1 fresh .. 0 blown. */
  stamina: number;
  /** Blown: no gallop until the stamina is back above 0.35. */
  blown: boolean;
  /** The gait the rider asks for. */
  gait: Gait;
  /** Leg wound: no faster than a trot. */
  lame: boolean;
}

export interface HorseInput {
  gait: Gait;
  /** -1 left .. +1 right. */
  turn: number;
  /** Shift: gallop while held. */
  gallop: boolean;
}

export const newHorseDrive = (): HorseDrive => ({ speed: 0, yawRate: 0, stamina: 1, blown: false, gait: 'idle', lame: false });

/** One gait up or down (W / S). */
export function shiftGait(g: Gait, dir: 1 | -1): Gait {
  const i = GAITS.indexOf(g);
  return GAITS[Math.max(0, Math.min(GAITS.length - 1, i + dir))];
}

/** The gait the horse actually goes at: no gallop when blown, no more than a trot when lame. */
export function effectiveGait(d: HorseDrive, input: HorseInput): Gait {
  let g = input.gallop && input.gait !== 'idle' ? 'gallop' : input.gait;
  if (g === 'gallop' && (d.blown || d.stamina <= 0.02)) g = 'canter';
  if (d.lame && (g === 'canter' || g === 'gallop')) g = 'trot';
  return g;
}

/**
 * The gait the legs show at a speed: the gait ridden when the speed suits it (a trot in mud is a slow trot, not a
 * walk), otherwise the gait whose natural speed is nearest (speeding up or pulling up through the gaits). `current`
 * gives the halt a little hysteresis.
 */
export function gaitForSpeed(ridden: Gait, speed: number, current: Gait = 'idle'): Gait {
  const v = Math.abs(speed);
  if (v < (current === 'idle' ? 0.35 : 0.2)) return 'idle';
  if (ridden !== 'idle' && v >= GAIT_SPEED[ridden] * 0.5 && v <= GAIT_SPEED[ridden] * 1.35) return ridden;
  let best: Gait = 'walk', bestE = Infinity;
  for (const g of GAITS) {
    if (g === 'idle') continue;
    const e = Math.abs(Math.log(v / GAIT_SPEED[g]));
    if (e < bestE) {
      bestE = e;
      best = g;
    }
  }
  return best;
}

/** Speed limit on a slope (rise over run, + uphill): steep climbs slow to a walk, cliffs stop. */
export function slopeFactor(slope: number): number {
  const up = Math.max(0, slope), down = Math.max(0, -slope);
  if (up > 0.75) return 0;
  const fu = up < 0.12 ? 1 : Math.max(0.15, 1 - (up - 0.12) * 2.2);
  const fd = down < 0.25 ? 1 : Math.max(0.2, 1 - (down - 0.25) * 1.6); // careful going down steep ground
  return Math.min(fu, fd);
}

/** Highest turn rate at a speed, rad/s: on the spot a horse turns about 1.3 rad/s; faster it needs room
 *  (about 6 m/s^2 of sideways grip, so a 24 m radius at the gallop, 8 m at the canter). */
export function maxTurnRate(speed: number): number {
  const v = Math.abs(speed);
  return Math.min(1.3, 6 / Math.max(0.1, v));
}

/** Turning radius (m) at a speed with the reins hard over. */
export const turnRadius = (speed: number): number => Math.abs(speed) / maxTurnRate(speed);

/** Advances the horse's speed, turn and stamina. */
export function stepHorse(spec: HorseSpec, d: HorseDrive, input: HorseInput, ground: HorseGround, slope: number, dt: number): void {
  d.gait = input.gait;
  const g = effectiveGait(d, input);
  const target = GAIT_SPEED[g] * GOING[ground] * slopeFactor(slope);
  // a horse picks up speed briskly (0 to the gallop in about 5 s) and pulls up harder
  const accel = d.speed < target ? 2.6 : 4.5;
  const dv = target - d.speed;
  d.speed += Math.sign(dv) * Math.min(Math.abs(dv), accel * dt);
  // stamina: the gallop spends it, the canter a little, the slower gaits restore it
  // (galloping in heavy going is just as tiring though slower)
  const fast = d.speed > GAIT_SPEED.canter + 0.5 || (g === 'gallop' && d.speed > GAIT_SPEED.trot + 0.5);
  if (fast) d.stamina -= dt / spec.gallopS;
  else if (d.speed > GAIT_SPEED.trot + 0.5) d.stamina -= dt / (spec.gallopS * 6);
  else d.stamina += dt / (d.speed > GAIT_SPEED.walk + 0.5 ? 140 : d.speed > 0.3 ? 60 : 35);
  d.stamina = Math.max(0, Math.min(1, d.stamina));
  if (d.stamina <= 0.02) d.blown = true;
  else if (d.blown && d.stamina > 0.35) d.blown = false;
  // turning: no strafing, the rate eases in, and the radius grows with speed
  const want = Math.max(-1, Math.min(1, input.turn)) * maxTurnRate(d.speed);
  const dr = -want - d.yawRate; // + turn (right) = clockwise seen from above = negative yaw
  d.yawRate += Math.sign(dr) * Math.min(Math.abs(dr), 4 * dt);
}

// ---------------------------------------------------------------------------------------------
// Wounds
// ---------------------------------------------------------------------------------------------
export type HorseZone = 'head' | 'neck' | 'body' | 'leg';

/** Zone name from a hit box (the model's names: 'head', 'neck', 'body', 'legs', 'leg_FL' ...). */
export function horseZone(name: string): HorseZone {
  const n = name.toLowerCase();
  if (n.startsWith('leg')) return 'leg';
  if (n.startsWith('head')) return 'head';
  if (n.startsWith('neck')) return 'neck';
  return 'body';
}

/** Damage multiplier by zone: the head and the heart-lung area under the saddle kill; legs lame. */
export const ZONE_DAMAGE: Record<HorseZone, number> = { head: 3, neck: 1.4, body: 1, leg: 0.5 };
