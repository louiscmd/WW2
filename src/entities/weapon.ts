// Runtime state of one carried weapon: ammunition, cycling, reloading.
import { findMunition, Munition, zeroElevation } from '../sim/ballistics';
import { fireInterval, WeaponSpec } from '../sim/infantry';

const zeroCache = new Map<string, number>();

export class WeaponState {
  readonly spec: WeaponSpec;
  /** Ammunition loaded (can be swapped at a supply crate, e.g. ball or AP belts). */
  munition: Munition;
  ammo: number;
  reserve: number;
  cooldown = 0;
  reloadTimer = 0;
  /** Seconds since the last shot (for procedural animation). */
  sinceShot = 99;
  /** Elevation (rad) of the bore relative to the sight line, zeroed at 300 m (100 m for pistols/SMGs). */
  readonly zero: number;

  constructor(spec: WeaponSpec) {
    this.spec = spec;
    this.munition = findMunition(spec.munition);
    this.ammo = spec.magazine;
    this.reserve = spec.reserve;
    const range = spec.category === 'pistol' || spec.category === 'smg' ? 75 : 300;
    const key = `${spec.id}@${range}`;
    let z = zeroCache.get(key);
    if (z === undefined) {
      z = zeroElevation(this.munition, spec.muzzleVelocity, range);
      zeroCache.set(key, z);
    }
    this.zero = z;
  }

  get reloading(): boolean {
    return this.reloadTimer > 0;
  }

  get reloadProgress(): number {
    return this.reloading ? 1 - this.reloadTimer / this.spec.reloadS : 1;
  }

  canFire(): boolean {
    return !this.reloading && this.cooldown <= 0 && this.ammo > 0;
  }

  /** Consumes a round and starts the cycle. Returns false if the weapon could not fire. */
  fire(): boolean {
    if (!this.canFire()) return false;
    this.ammo--;
    this.cooldown = fireInterval(this.spec);
    this.sinceShot = 0;
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.reserve <= 0 || this.ammo >= this.spec.magazine) return false;
    // Bolt actions with stripper clips reload faster when partly loaded.
    const frac = this.spec.mode === 'bolt' ? 0.45 + 0.55 * (1 - this.ammo / this.spec.magazine) : 1;
    this.reloadTimer = this.spec.reloadS * frac;
    return true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sinceShot += dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const need = this.spec.magazine - this.ammo;
        const take = Math.min(need, this.reserve);
        this.ammo += take;
        this.reserve -= take;
      }
    }
  }
}
