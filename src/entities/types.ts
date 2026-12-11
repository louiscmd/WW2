// Shared entity contracts. Kept free of concrete classes to avoid circular imports.
import type { Vector3 } from 'three';
import type { Realism } from '../core/settings';
import type { Rng } from '../core/math';
import type { Faction, Munition } from '../sim/ballistics';
import type { GrenadeSpec } from '../sim/infantry';
import type { World } from '../world/world';
import type { Collider, RayHit } from '../world/collision';
import type { Effects } from './effects';

export type EntityKind = 'soldier' | 'tank' | 'aircraft' | 'emplacement' | 'vehicle' | 'horse' | 'boat';

/**
 * A landing craft a soldier stands in (src/entities/boat.ts): it carries him (his position is pinned to his place in
 * the well each frame, like a rider to his saddle) until the ramp is down.
 */
export interface BoatRide {
  readonly alive: boolean;
  /** How much of a blast at this point reaches the men in the well (the steel sides take the fragments): 0..1. */
  shield(point: Vector3): number;
}

export interface EntityHit {
  /** Distance along the ray. */
  t: number;
  point: Vector3;
  normal: Vector3;
  zone: string;
}

/** What happens to a projectile after hitting an entity. */
export interface HitResponse {
  stop: boolean;
  /** New velocity when the projectile continues (over-penetration or ricochet). */
  velocity?: Vector3;
  /** Text for the player's hit feedback ("Penetration", "Ricochet", ...). */
  feedback?: string;
}

export interface Combatant {
  readonly id: number;
  readonly kind: EntityKind;
  faction: Faction;
  alive: boolean;
  name: string;
  /** Mission tag for destroy/protect objectives. */
  tag?: string;
  /** Centre of the bounding sphere. */
  readonly center: Vector3;
  readonly boundRadius: number;
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null;
  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse;
  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void;
}

export interface ProjectileSpawn {
  origin: Vector3;
  velocity: Vector3;
  munition: Munition;
  source: Combatant | null;
  tracer?: boolean;
  /**
   * Self-destroying element (anti-aircraft shells): seconds after firing at which a shell that has hit
   * nothing bursts in the air. Omitted: none.
   */
  fuseS?: number;
  /** Entities the projectile must not hit (the shooter, its vehicle). */
  ignore?: Combatant[];
}

export interface BattleContext {
  readonly world: World;
  readonly effects: Effects;
  readonly rng: Rng;
  readonly realism: Realism;
  time: number;
  combatants(): Iterable<Combatant>;
  fire(p: ProjectileSpawn): void;
  /** walls: a heavy burst (artillery, a bomb) also breaches the walls in reach (world/breach.ts blastWalls). */
  explode(point: Vector3, explosiveKg: number, source: Combatant | null, opts?: { walls?: boolean }): void;
  throwGrenade(origin: Vector3, velocity: Vector3, spec: GrenadeSpec, source: Combatant): void;
  /** Nearest live grenade within radius (AI uses it to scatter), or null. */
  grenadeNear?(pos: Vector3, radius: number): Vector3 | null;
  /** A combatant was killed or destroyed. */
  reportKill(victim: Combatant, killer: Combatant | null, how: string): void;
  /** For hit markers / damage indicators. */
  reportHit(source: Combatant | null, victim: Combatant, feedback: string): void;
  isPlayer(c: Combatant | null | undefined): boolean;
  /** Online: false when the victim is simulated on another machine (it applies its own damage). */
  ownsDamage?(c: Combatant): boolean;
  /** A round struck a window pane (a COL_glass box): it shatters (world/breach.ts). */
  breakGlass?(c: Collider, point: Vector3, dir: Vector3): void;
  /**
   * A shell struck a wall: an HE shell may blow a hole through it and burst inside (the burst point is
   * returned, else null: it bursts on the face); an AP shot that penetrated leaves a small hole.
   */
  shellOnWall?(hit: RayHit, m: Munition, dir: Vector3, penetrated: boolean): Vector3 | null;
}
