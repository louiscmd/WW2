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
  /** Length of the reload in progress and of the current firing cycle (for the third-person hand motions). */
  reloadTotal = 0;
  cycleTotal = 0;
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

  /** 0..1 through the reload in progress (0 when not reloading). */
  get reloadPhase(): number {
    return this.reloading && this.reloadTotal > 0 ? 1 - this.reloadTimer / this.reloadTotal : 0;
  }

  /** 0..1 through the cycle after a shot (1 when ready). */
  get cyclePhase(): number {
    return this.cooldown > 0 && this.cycleTotal > 0 ? 1 - this.cooldown / this.cycleTotal : 1;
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
    const iv = fireInterval(this.spec);
    // Held trigger: carry the part of the frame already past the last cycle so the cyclic rate holds
    // whatever the frame rate (a fresh pull starts clean).
    const carry = this.cooldown < 0 && this.sinceShot < iv * 1.5 ? Math.max(this.cooldown, -iv * 0.5) : 0;
    this.cooldown = iv + carry;
    this.cycleTotal = iv;
    this.sinceShot = 0;
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.reserve <= 0 || this.ammo >= this.spec.magazine) return false;
    // Bolt actions with stripper clips reload faster when partly loaded.
    const frac = this.spec.mode === 'bolt' ? 0.45 + 0.55 * (1 - this.ammo / this.spec.magazine) : 1;
    this.reloadTimer = this.spec.reloadS * frac;
    this.reloadTotal = this.reloadTimer;
    return true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(-0.25, this.cooldown - dt);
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
