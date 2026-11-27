// Anti-aircraft gun emplacement (Polish 40 mm Bofors wz. 36, German 2 cm Flak 30). The crew leads its
// target, and shells burst at the predicted point after their time of flight with an aiming error that
// shrinks as the crew tracks the same target. Destroyable by bombs, cannon fire and strafing.
import { BoxGeometry, CylinderGeometry, Group, Mesh, Vector3 } from 'three';
import { audio } from '../core/audio';
import { clamp, Rng } from '../core/math';
import { blastDamage, Faction, Munition } from '../sim/ballistics';
import { mat, PALETTE } from '../world/assets';
import type { Aircraft } from './aircraft';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';

let nextId = 30000;

export interface AASpec {
  name: string;
  shellSpeed: number;
  rpm: number;
  range: number;
  explosiveKg: number;
}

export const AA_SPECS: Record<number, AASpec> = {
  [Faction.Poland]: { name: '40 mm Bofors wz. 36', shellSpeed: 850, rpm: 120, range: 3200, explosiveKg: 0.07 },
  [Faction.Germany]: { name: '2 cm Flak 30', shellSpeed: 900, rpm: 240, range: 2200, explosiveKg: 0.006 },
};

export class AAGun implements Combatant {
  readonly id = nextId++;
  readonly kind = 'emplacement' as const;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  readonly center: Vector3;
  readonly boundRadius = 4;
  readonly model = new Group();
  readonly spec: AASpec;
  health = 1;
  private readonly barrel = new Group();
  private timer = 0;
  private target: Aircraft | null = null;
  private track = 0;
  private readonly rng: Rng;
  private readonly pending: { at: number; pos: Vector3 }[] = [];

  constructor(faction: Faction, pos: Vector3) {
    this.faction = faction;
    this.spec = AA_SPECS[faction];
    this.name = this.spec.name;
    this.center = pos.clone().setY(pos.y + 1.2);
    this.rng = new Rng(this.id * 97);
    const sand = mat(PALETTE.sandbag);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const bag = new Mesh(new BoxGeometry(1.6, 0.9, 0.6), sand);
      bag.position.set(Math.cos(a) * 3, 0.45, Math.sin(a) * 3);
      bag.rotation.y = -a + Math.PI / 2;
      bag.castShadow = true;
      this.model.add(bag);
    }
    const steel = mat(faction === Faction.Poland ? 0x55593a : 0x4b4f4d, { metalness: 0.4, roughness: 0.6 });
    const base = new Mesh(new CylinderGeometry(0.9, 1.1, 0.6, 10), steel);
    base.position.y = 0.3;
    this.model.add(base);
    const mount = new Mesh(new BoxGeometry(1.0, 0.8, 1.2), steel);
    mount.position.y = 0.9;
    this.model.add(mount);
    this.barrel.position.y = 1.3;
    const tube = new Mesh(new CylinderGeometry(0.06, 0.07, faction === Faction.Poland ? 2.6 : 1.8, 8), steel);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = -1.1;
    this.barrel.add(tube);
    this.model.add(this.barrel);
    this.model.position.copy(pos);
  }

  update(dt: number, ctx: BattleContext): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (ctx.time >= this.pending[i].at) {
        const p = this.pending[i].pos;
        ctx.effects.flakBurst(p);
        audio.explosion(p, 0.4);
        for (const c of ctx.combatants()) {
          if (c.kind === 'aircraft' && c.alive && c.center.distanceTo(p) < 25) c.onBlast(p, this.spec.explosiveKg * 6, this, ctx);
        }
        this.pending.splice(i, 1);
      }
    }
    if (!this.alive) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    // Choose the nearest enemy aircraft in range.
    let best: Aircraft | null = null;
    let bestD = this.spec.range;
    for (const c of ctx.combatants()) {
      if (c.kind !== 'aircraft' || !c.alive || c.faction === this.faction) continue;
      const a = c as Aircraft;
      if (a.state.onGround) continue;
      const d = a.pos.distanceTo(this.center);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    if (best !== this.target) this.track = 0;
    this.target = best;
    if (!best) {
      this.timer = 0.8;
      return;
    }
    this.track = Math.min(1, this.track + 0.08);
    const tof = bestD / this.spec.shellSpeed;
    const aim = best.pos.clone().addScaledVector(best.state.vel, tof);
    const dir = aim.clone().sub(this.center).normalize();
    this.barrel.lookAt(this.model.position.clone().add(new Vector3(0, 1.3, 0)).add(dir));
    this.barrel.rotateY(Math.PI);
    // Aiming error: large at first, improving while tracking; worse at long range and for fast targets.
    const err = (60 - 45 * this.track) * (bestD / this.spec.range) + best.state.vel.length() * 0.08;
    aim.add(new Vector3(this.rng.gaussian(), this.rng.gaussian() * 0.6, this.rng.gaussian()).multiplyScalar(err * 0.5));
    this.pending.push({ at: ctx.time + tof, pos: aim });
    this.timer = 60 / this.spec.rpm * (1 + this.rng.next() * 0.5);
    ctx.effects.muzzleFlash(this.center.clone().addScaledVector(dir, 2), dir, 1.4);
    audio.shot(this.faction === Faction.Poland ? 'cannon' : 'aircraftGun', this.center);
  }

  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    if (!this.alive) return null;
    const oc = origin.clone().sub(this.center);
    const b = oc.dot(dir);
    const disc = b * b - (oc.lengthSq() - 3.2 * 3.2);
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0 || t > maxDist) return null;
    const point = origin.clone().addScaledVector(dir, t);
    return { t, point, normal: point.clone().sub(this.center).normalize(), zone: 'gun' };
  }

  onProjectile(hit: EntityHit, m: Munition, _velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    // The crew behind sandbags: rifle-calibre hits rarely silence the gun, cannon and bombs do.
    const dmg = m.diameterMm >= 20 ? 0.35 : 0.03;
    this.damage(dmg, source, ctx);
    ctx.effects.sparks(hit.point);
    return { stop: true, feedback: m.diameterMm >= 20 ? 'AA hit' : undefined };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (source === this) return;
    const d = blastDamage(explosiveKg, center.distanceTo(this.center));
    if (d > 0) this.damage(clamp(d / 200, 0, 1), source, ctx);
  }

  private damage(amount: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    this.health -= amount;
    if (this.health <= 0) {
      this.alive = false;
      this.barrel.rotation.x = -0.6;
      ctx.effects.burn(() => this.center, 60, 'smoke', 1);
      ctx.reportKill(this, source, 'AA position destroyed');
    }
  }
}
