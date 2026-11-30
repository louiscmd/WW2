// AI anti-tank soldiers with an anti-tank bundle (geballte Ladung / wiązka granatów): when an enemy
// tank's engine deck comes within throwing reach (10-11 m for a 3 kg bundle) and in view, the soldier
// throws the bundle onto it, leading a moving tank, then gets down. Not closer than 7 m (the blast would
// reach him) and not when a comrade is next to the tank.
import { Vector3 } from 'three';
import { findGrenade, type GrenadeSpec } from '../sim/infantry';
import { isAntiTankGrenade } from '../sim/atGrenade';
import type { BattleContext } from '../entities/types';
import type { Soldier } from '../entities/soldier';
import type { Tank } from '../entities/tank';

/** Closest the thrower should be to the point he throws at (m). */
export const BUNDLE_MIN = 7;
/** Horizontal reach of a throw at `speed` m/s: the flat 45-degree range (the hand is above the deck). */
export const bundleReach = (speed: number): number => (speed * speed) / 9.81;

export class AntiTankGrenadiers {
  private timer = 0;

  /** `live`: grenades in the air or on the ground (no second bundle at a tank that already has one coming). */
  update(dt: number, ctx: BattleContext, live: readonly { pos: Vector3; spec: GrenadeSpec }[] = []): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.4;
    const tanks: Tank[] = [];
    const soldiers: Soldier[] = [];
    for (const c of ctx.combatants()) {
      if (!c.alive) continue;
      if (c.kind === 'tank') {
        if (!(c as Tank).damage.destroyed) tanks.push(c as Tank);
      } else if (c.kind === 'soldier') soldiers.push(c as Soldier);
    }
    if (!tanks.length) return;
    for (const s of soldiers) {
      if (s.grenades <= 0 || s.remote || s.inVehicle || s.busy > 0 || ctx.isPlayer(s)) continue;
      if (!isAntiTankGrenade(findGrenade(s.grenadeId))) continue;
      const pick = pickTank(s, bundleReach(findGrenade(s.grenadeId).throwSpeed), tanks, soldiers, ctx);
      if (!pick) continue;
      const { t, aim } = pick;
      if (live.some((g) => isAntiTankGrenade(g.spec) && g.pos.distanceTo(t.center) < t.boundRadius + 4)) continue;
      if (s.throwGrenadeAt(ctx, aim, true)) {
        // down behind whatever is there before it goes off
        s.stance = 'prone';
      }
    }
  }
}

function pickTank(s: Soldier, reach: number, tanks: Tank[], soldiers: Soldier[], ctx: BattleContext): { t: Tank; aim: Vector3 } | null {
  let best: { t: Tank; aim: Vector3 } | null = null;
  let bd = reach;
  for (const t of tanks) {
    if (t.faction === s.faction) continue;
    if (Math.abs(t.pos.x - s.pos.x) > 20 || Math.abs(t.pos.z - s.pos.z) > 20) continue;
    const aim = aimPoint(s, t);
    const d = Math.hypot(aim.x - s.pos.x, aim.z - s.pos.z);
    if (d > bd || d < BUNDLE_MIN) continue;
    // comrades next to the tank would be caught by the blast
    if (soldiers.some((o) => o !== s && o.faction === s.faction && !o.inVehicle && o.pos.distanceTo(t.pos) < 5)) continue;
    // Must have a clear lob: the arc passes about a metre over the tank's top, so a fence or a hedge
    // in between does not stop it, a wall or a house does.
    const eye = s.eye();
    const over = t.center.clone().setY(t.pos.y + t.spec.height + 1);
    const dir = over.sub(eye);
    const len = dir.length();
    if (ctx.world.col.raycast(eye, dir.divideScalar(len), Math.max(0.5, len - t.spec.length * 0.5))) continue;
    best = { t, aim };
    bd = d;
  }
  return best;
}

/** The engine deck (rear third of the hull), where the plate is thinnest, led for the tank's motion. */
function aimPoint(s: Soldier, t: Tank): Vector3 {
  const hullTop = Math.max(0.95, t.spec.height - t.spec.turret[2]);
  const p = new Vector3(0, hullTop, t.spec.length * 0.3).applyQuaternion(t.quat).add(t.pos);
  const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
  const flight = d / 8.5;
  p.addScaledVector(t.forward(), t.drive.speed * flight);
  return p;
}
