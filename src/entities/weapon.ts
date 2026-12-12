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
  /**
   * Elevation (rad) of the bore relative to the sight line, zeroed at 300 m (75 m for pistols/SMGs), or at the
   * range mark set on a launcher's sight.
   */
  zero: number;
  /** Cyclic rate in use (the BAR's slow or fast rate). */
  rpm: number;
  /** Range (m) the sight is set for. */
  sightRange: number;
  /** The en-bloc clip has just been thrown out (the M1's "ping"); the soldier plays the sound and clears it. */
  clipEjected = false;

  constructor(spec: WeaponSpec) {
    this.spec = spec;
    this.munition = findMunition(spec.munition);
    this.ammo = spec.magazine;
    this.reserve = spec.reserve;
    this.rpm = spec.rpm;
    this.sightRange = spec.sightRanges?.[0] ?? (spec.category === 'pistol' || spec.category === 'smg' ? 75 : 300);
    this.zero = this.zeroFor(this.sightRange);
  }

  /** Bore elevation for a range (cached per weapon and 5 m step). */
  private zeroFor(range: number): number {
    const r = Math.max(5, Math.round(range / 5) * 5);
    const key = `${this.spec.id}@${r}`;
    let z = zeroCache.get(key);
    if (z === undefined) {
      // slow rockets need a high elevation for their longer ranges
      z = zeroElevation(this.munition, this.spec.muzzleVelocity, r, this.spec.category === 'launcher' ? 0.75 : 0.2);
      zeroCache.set(key, z);
    }
    return z;
  }

  /** Sets the sight for a range (launchers: the AI's estimate of the range, or the mark the player picks). */
  setSightRange(range: number): void {
    if (Math.abs(range - this.sightRange) < 2.5) return;
    this.sightRange = range;
    this.zero = this.zeroFor(range);
  }

  /**
   * The fire-mode key: the next rate of a weapon with several (BAR: slow / fast), or the next range mark of a
   * launcher's sight. Returns a short label for the HUD, or null if the weapon has nothing to change.
   */
  cycleMode(): string | null {
    const rates = this.spec.rates;
    if (rates && rates.length > 1) {
      const i = rates.indexOf(this.rpm);
      this.rpm = rates[(i + 1) % rates.length];
      return rateLabel(this.spec, this.rpm);
    }
    const marks = this.spec.sightRanges;
    if (marks && marks.length > 1) {
      const i = marks.findIndex((m) => Math.abs(m - this.sightRange) < 2.5);
      this.setSightRange(marks[(i + 1) % marks.length]);
      return rangeLabel(this.spec, this.sightRange);
    }
    return null;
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
    return this.reloading && this.reloadTotal > 0 ? 1 - this.reloadTimer / this.reloadTotal : 1;
  }

  canFire(): boolean {
    return !this.reloading && this.cooldown <= 0 && this.ammo > 0;
  }

  /** Consumes a round and starts the cycle. Returns false if the weapon could not fire. */
  fire(): boolean {
    if (!this.canFire()) return false;
    this.ammo--;
    if (this.spec.enBloc && this.ammo === 0) this.clipEjected = true;
    const iv = fireInterval(this.spec, this.rpm);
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
    if (this.spec.enBloc && this.ammo > 0) {
      // M1: a part-used clip cannot be topped up; it is ejected (the rounds go back in the pouch) and a full one loaded
      this.reserve += this.ammo;
      this.ammo = 0;
      this.clipEjected = true;
    }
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

/** HUD label of a rate of fire ('slow 300/min'). */
export function rateLabel(spec: WeaponSpec, rpm: number): string {
  const rates = spec.rates ?? [spec.rpm];
  const name = rates.length === 2 ? (rpm === Math.min(...rates) ? 'slow' : 'fast') : 'rate';
  return `${name} ${rpm}/min`;
}

/** HUD label of a sight range mark: yards on US and British sights (the bazooka's studs, the Boys), metres otherwise. */
export function rangeLabel(spec: WeaponSpec, m: number): string {
  return spec.nation === 'US' || spec.nation === 'UK' ? `${Math.round(m / 0.9144 / 10) * 10} yd` : `${Math.round(m)} m`;
}
