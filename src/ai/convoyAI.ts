// AI driver for wheeled vehicles: follows a road route at convoy speed, keeps its distance to the
// vehicle in front, slows for bends, and stops when ambushed (the troops in the back dismount and
// fight). At the end of the route the vehicle parks and unloads.
import { clamp, wrapRad } from '../core/math';
import type { Vec2 } from '../sim/terrain';
import type { WheeledVehicle } from '../entities/vehicle';
import type { BattleContext } from '../entities/types';

export class ConvoyAI {
  private idx = 1;
  /** Halted: ambushed, driver dead, or at the destination. */
  halted = false;
  unloaded = false;
  private haltTimer = 0;
  private stuck = 0;
  private reverseTimer = 0;
  private detourSide = 1;
  /** Seconds spent standing still behind a stopped vehicle. */
  private queued = 0;
  private readonly route: Vec2[];

  constructor(
    readonly v: WheeledVehicle,
    route: Vec2[],
    public leader: WheeledVehicle | null,
    public cruiseKmh = 35,
    /** Called once when the troops in the back should get out. */
    readonly onUnload: (v: WheeledVehicle) => void = () => undefined,
  ) {
    this.route = route.map((p) => ({ x: p.x, z: p.z }));
  }

  update(dt: number, ctx: BattleContext): void {
    const v = this.v;
    if (!v.alive) return;
    const inp = v.input;
    if (!v.hasDriver) {
      inp.throttle = 0;
      inp.brake = true;
      this.unload();
      return;
    }
    v.drive.engineOn = true;
    // Ambush: hit recently, or the vehicle ahead stopped because it was.
    if (ctx.time - v.lastHitTime < 2 || (this.leader && !this.leader.alive)) {
      this.halted = true;
      this.haltTimer = 25;
    }
    if (this.halted) {
      this.haltTimer -= dt;
      inp.throttle = 0;
      inp.brake = true;
      if (Math.abs(v.drive.speed) < 1.5) this.unload();
      if (this.haltTimer <= 0 && this.idx < this.route.length && ctx.time - v.lastHitTime > 20) this.halted = false;
      return;
    }
    // Route following (pure pursuit on the next waypoint).
    while (this.idx < this.route.length && Math.hypot(this.route[this.idx].x - v.pos.x, this.route[this.idx].z - v.pos.z) < 9) this.idx++;
    if (this.idx >= this.route.length) {
      inp.throttle = 0;
      inp.brake = true;
      if (Math.abs(v.drive.speed) < 0.5) this.unload();
      return;
    }
    // Blocked by something on the road: back up, then steer around it on a detour waypoint.
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      inp.throttle = -0.6;
      inp.brake = false;
      inp.steer = -this.detourSide;
      if (this.reverseTimer <= 0) {
        const f = v.forward();
        const right = { x: -f.z, z: f.x };
        this.route.splice(this.idx, 0, { x: v.pos.x + f.x * 12 + right.x * 7 * this.detourSide, z: v.pos.z + f.z * 12 + right.z * 7 * this.detourSide });
        this.detourSide = -this.detourSide;
      }
      return;
    }
    const wp = this.route[this.idx];
    const want = Math.atan2(-(wp.x - v.pos.x), -(wp.z - v.pos.z));
    const err = wrapRad(want - v.yaw);
    inp.steer = clamp(err * 2.2, -1, 1);
    const leaderClose = !!this.leader && this.leader.alive && this.leader.pos.distanceTo(v.pos) < 20;
    if (inp.throttle > 0.3 && Math.abs(v.drive.speed) < 0.4 && !leaderClose) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt);
    if (this.stuck > 1.5) {
      this.stuck = 0;
      this.reverseTimer = 1.6;
    }
    let target = this.cruiseKmh / 3.6;
    if (Math.abs(err) > 0.35) target = Math.min(target, 4);
    // Keep station behind the leader.
    if (this.leader && this.leader.alive) {
      const gap = this.leader.pos.distanceTo(v.pos);
      if (gap < 16) target = 0;
      else if (gap < 30) target = Math.min(target, Math.max(0, this.leader.drive.speed));
      else if (gap > 50) target *= 1.15;
    }
    // Stuck in a queue behind a vehicle that has stopped for good: unload here.
    if (target === 0 && Math.abs(v.drive.speed) < 0.3 && this.leader && Math.abs(this.leader.drive.speed) < 0.3) this.queued += dt;
    else this.queued = 0;
    if (this.queued > 6) this.unload();
    const sp = v.drive.speed;
    inp.brake = sp > target + 1.5;
    inp.throttle = sp < target ? clamp((target - sp) * 0.5, 0.15, 1) : 0;
  }

  private unload(): void {
    if (this.unloaded) return;
    this.unloaded = true;
    if (this.v.cargo > 0) this.onUnload(this.v);
  }
}
