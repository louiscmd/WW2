// Projectile flight and impact resolution. Every bullet and shell is simulated with drag and gravity;
// hits are resolved against the static world (with material penetration) and against entities.
import { Color, Object3D, Vector3 } from 'three';
import { boxFaceNormal, DecalCell, type ImpactMaterial } from '../world/decals';
import type { Soldier } from './soldier';
import { audio } from '../core/audio';
import type { ImpactKind } from '../core/soundbank';
import { pointSegmentDistance } from '../core/math';
import { isExplosive, Munition, penetrateMaterial, ProjectileState, stepProjectile } from '../sim/ballistics';
import type { Faction } from '../sim/ballistics';
import type { TracerSegment } from './effects';
import type { BattleContext, Combatant, ProjectileSpawn } from './types';

interface Projectile extends ProjectileState {
  m: Munition;
  source: Combatant | null;
  faction: Faction;
  tracer: boolean;
  color: Color;
  ignore: Set<Combatant>;
  alive: boolean;
  /** The crack has been played for the listener. */
  heard?: boolean;
  /** Self-destruct time of an anti-aircraft shell (s after firing), 0 for none. */
  fuse: number;
  /** Went in through a window: the next wall it meets is the room's own (it bursts there, no new breach). */
  inside?: boolean;
}

/** Sound of a bullet strike by surface. */
function impactSound(material: string, terrainSurface: string | null): ImpactKind {
  if (terrainSurface) return terrainSurface === 'sand' ? 'sand' : 'dirt';
  if (material === 'steel') return 'metal';
  if (material === 'wood' || material === 'foliage') return 'wood';
  if (material === 'brick' || material === 'concrete' || material === 'glass') return 'masonry';
  if (material === 'sand' || material === 'sandbag') return 'sand';
  return 'dirt';
}

const TRACER_PL = new Color(1.0, 0.45, 0.25);
const TRACER_DE = new Color(1.0, 0.75, 0.35);
const TRACER_SHELL = new Color(1.0, 0.85, 0.55);
/** A rocket or Panzerfaust bomb: no tracer, only the dull glint of its body (the smoke trail does the rest). */
const ROCKET_BODY = new Color(0.42, 0.38, 0.3);
const _exit = new Vector3();
const _exitN = new Vector3();
const _from = new Vector3();

/** Visual marks of a hit on a soldier or a vehicle: a stain on the uniform, a dent or scorch on armour. */
function markEntity(c: Combatant, point: Vector3, dir: Vector3, m: Munition, ctx: BattleContext): void {
  const decals = ctx.effects.decals;
  _from.copy(point).addScaledVector(dir, -0.6);
  if (c.kind === 'soldier') {
    const s = c as unknown as Soldier;
    if (s.inVehicle) return;
    // a darker stain on the uniform where the round went in; it is parented to the bone, so it stays
    // with the body and its ragdoll
    const wound = decals.attachMark(s.model.root, _from, dir, 1.4, DecalCell.bloodCloth, 0.08 + Math.random() * 0.05, { skip: s.model.gun, soldier: true });
    decals.trackWounded(s, ctx.world.col, wound);
    return;
  }
  const root = (c as unknown as { model?: Object3D }).model;
  if (!root || (c.kind !== 'tank' && c.kind !== 'vehicle')) return;
  const big = m.diameterMm >= 20;
  if (isExplosive(m)) {
    decals.attachMark(root, _from, dir, 3, DecalCell.scorch, 0.5 + Math.cbrt(Math.max(m.explosiveKg, 0.01)) * 0.7);
    return;
  }
  // a dark dent in metal (splinters in a wooden bed, a crack in glass, a tear in canvas); cannon rounds gouge wider
  decals.attachMark(root, _from, dir, 3, Math.random() < 0.6 ? DecalCell.steelA : DecalCell.steelB, (big ? 0.18 : 0.085) * (0.85 + Math.random() * 0.35), { byPart: true });
}

const _end = new Vector3();

export class ProjectileSystem {
  private readonly list: Projectile[] = [];
  private readonly segs: TracerSegment[] = [];
  /** Soldiers that may be suppressed by near misses (filled by the battle each frame). */
  suppressible: { center: Vector3; faction: Faction; suppress: (amount: number) => void; isPlayer: boolean }[] = [];

  get count(): number {
    return this.list.length;
  }

  fire(p: ProjectileSpawn): void {
    const shell = p.munition.diameterMm >= 20;
    this.list.push({
      pos: p.origin.clone(),
      vel: p.velocity.clone(),
      time: 0,
      distance: 0,
      m: p.munition,
      source: p.source,
      faction: p.source?.faction ?? 0,
      tracer: !!p.tracer,
      color: p.munition.kind === 'heat' ? ROCKET_BODY : shell ? TRACER_SHELL : (p.source?.faction ?? 0) === 1 ? TRACER_PL : TRACER_DE,
      ignore: new Set(p.ignore ?? (p.source ? [p.source] : [])),
      alive: true,
      fuse: p.fuseS ?? 0,
    });
  }

  update(dt: number, ctx: BattleContext): void {
    this.segs.length = 0;
    const a = new Vector3();
    const dir = new Vector3();
    const combatants = [...ctx.combatants()];
    for (const p of this.list) {
      if (!p.alive) continue;
      const maxAge = p.fuse > 0 ? p.fuse + 0.1 : p.m.kind === 'bomb' ? 60 : 8;
      const speed = p.vel.length();
      const sub = Math.max(1, Math.min(8, Math.ceil((speed * dt) / 40)));
      const h = dt / sub;
      for (let s = 0; s < sub && p.alive; s++) {
        a.copy(p.pos);
        stepProjectile(p, p.m, h);
        dir.copy(p.pos).sub(a);
        const len = dir.length();
        if (len < 1e-6) continue;
        dir.multiplyScalar(1 / len);
        this.resolveSegment(p, a, dir, len, combatants, ctx);
        if (p.alive) this.nearMisses(p, a, ctx);
        if (p.alive && p.fuse > 0 && p.time >= p.fuse) this.selfDestruct(p, ctx);
      }
      if (p.time > maxAge || p.pos.y < ctx.world.terrain.waterLevel - 50) p.alive = false;
      if (p.alive && p.m.kind === 'heat') ctx.effects.rocketTrail(p.pos, p.vel, dt);
      if (p.alive && p.tracer) {
        const v = p.vel.length();
        const tail = p.m.kind === 'heat' ? 0.5 : Math.min(18, v * 0.025);
        this.segs.push({ a: p.pos.clone().addScaledVector(p.vel, -tail / Math.max(v, 1)), b: p.pos.clone(), color: p.color });
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (!this.list[i].alive) this.list.splice(i, 1);
    ctx.effects.setTracers(this.segs);
  }

  private resolveSegment(p: Projectile, a: Vector3, dir: Vector3, len: number, combatants: Combatant[], ctx: BattleContext): void {
    let guard = 0;
    let origin = a.clone();
    let remaining = len;
    while (p.alive && remaining > 1e-4 && guard++ < 4) {
      const stat = ctx.world.col.raycast(origin, dir, remaining, { water: true });
      let best: { c: Combatant; t: number } | null = null;
      let bestT = stat ? stat.distance : remaining;
      // the segment's box (a cheap test before the distance to the segment: hundreds of men, hundreds of bullets)
      const ex = origin.x + dir.x * bestT, ey = origin.y + dir.y * bestT, ez = origin.z + dir.z * bestT;
      const x0 = Math.min(origin.x, ex), x1 = Math.max(origin.x, ex), y0 = Math.min(origin.y, ey), y1 = Math.max(origin.y, ey);
      const z0 = Math.min(origin.z, ez), z1 = Math.max(origin.z, ez);
      for (const c of combatants) {
        if (!c.alive) continue;
        const r = c.boundRadius, cc = c.center;
        if (cc.x < x0 - r || cc.x > x1 + r || cc.z < z0 - r || cc.z > z1 + r || cc.y < y0 - r || cc.y > y1 + r) continue;
        if (p.ignore.has(c)) continue;
        _end.copy(origin).addScaledVector(dir, bestT);
        if (pointSegmentDistance(cc, origin, _end) > r) continue;
        const hit = c.raycast(origin, dir, bestT);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          best = { c, t: hit.t };
        }
      }
      if (best) {
        const hit = best.c.raycast(origin, dir, bestT + 0.01)!;
        const velocity = p.vel.clone();
        if (ctx.ownsDamage && !ctx.ownsDamage(best.c)) {
          // simulated elsewhere: show the hit, the owner applies the damage
          if (best.c.kind === 'soldier') ctx.effects.blood(hit.point, dir);
          markEntity(best.c, hit.point, dir, p.m, ctx);
          if (!isExplosive(p.m)) audio.impactOn(hit.point, best.c.kind === 'soldier' ? 'flesh' : 'metal');
          p.alive = false;
          if (isExplosive(p.m)) ctx.explode(hit.point.clone().addScaledVector(dir, -0.2), p.m.explosiveKg, p.source);
          return;
        }
        const resp = best.c.onProjectile(hit, p.m, velocity, p.source, ctx);
        markEntity(best.c, hit.point, dir, p.m, ctx);
        if (!isExplosive(p.m)) audio.impactOn(hit.point, best.c.kind === 'soldier' ? 'flesh' : 'metal');
        if (resp.feedback) ctx.reportHit(p.source, best.c, resp.feedback);
        if (resp.stop) {
          p.alive = false;
          if (isExplosive(p.m)) ctx.explode(hit.point.clone().addScaledVector(dir, -0.2), p.m.explosiveKg, p.source);
          return;
        }
        p.ignore.add(best.c);
        if (resp.velocity) p.vel.copy(resp.velocity);
        p.pos.copy(hit.point).addScaledVector(p.vel.clone().normalize(), 0.05);
        dir.copy(p.vel).normalize();
        origin = p.pos.clone();
        remaining = Math.max(0, remaining - hit.t);
        continue;
      }
      if (!stat) return;
      const speed = p.vel.length();
      if (stat.water) {
        ctx.effects.splash(stat.point, p.m.kind === 'bomb' ? 4 : p.m.diameterMm >= 20 ? 1.5 : 0.5);
        if (!isExplosive(p.m)) audio.impactOn(stat.point, 'water');
        p.alive = false;
        if (p.m.kind === 'bomb') ctx.explode(stat.point, p.m.explosiveKg * 0.6, p.source);
        return;
      }
      if (stat.collider && stat.collider.material === 'glass' && ctx.breakGlass) {
        // a window pane: it shatters and the round flies on (a shell goes into the room and bursts there)
        ctx.breakGlass(stat.collider, stat.point, dir);
        p.inside = true;
        if (isExplosive(p.m) && p.m.kind !== 'bomb') {
          // the pane sets off the nose fuze: the shell bursts just inside the room (about 1 ms on, or on
          // whatever stands nearer behind the glass)
          const from = _exit.copy(stat.point).addScaledVector(dir, stat.thickness + 0.02);
          const behind = ctx.world.col.raycast(from, dir, 0.8);
          const at = from.clone().addScaledVector(dir, behind ? Math.max(0, behind.distance - 0.3) : 0.8);
          p.alive = false;
          ctx.explode(at, p.m.explosiveKg, p.source);
          return;
        }
        if (!isExplosive(p.m) && p.m.diameterMm < 20) p.vel.multiplyScalar(0.96);
        p.pos.copy(stat.point).addScaledVector(dir, stat.thickness + 0.02);
        origin = p.pos.clone();
        remaining = Math.max(0, remaining - stat.distance - stat.thickness);
        continue;
      }
      const thicknessCm = stat.thickness * 100;
      const pen = stat.terrain ? { penetrated: false, residualVelocity: 0 } : penetrateMaterial(p.m, speed, stat.material, thicknessCm);
      const big = p.m.diameterMm >= 20;
      let mat: ImpactMaterial = stat.material;
      if (!isExplosive(p.m)) {
        const ground = stat.terrain ? ctx.world.terrain.surface(stat.point.x, stat.point.z, stat.point.y) : null;
        if (ground) mat = ground === 'sand' ? 'sand' : ground === 'concrete' ? 'concrete' : 'earth';
        // particles and a hole matching the surface: brick, concrete, wood, steel, glass, earth, sandbags
        ctx.effects.bulletImpact(stat.point, stat.normal, mat, dir, big);
        ctx.effects.decals.bulletHole(stat.point, stat.normal, mat, big, stat.collider, stat.terrain, dir);
        audio.impactOn(stat.point, impactSound(stat.material, ground));
      } else if (p.m.kind !== 'bomb') {
        // a shell bursting on a surface blackens it
        ctx.effects.decals.scorch(stat.point, stat.normal, 0.5 + Math.cbrt(Math.max(p.m.explosiveKg, 0.01)) * 0.9, stat.collider, stat.terrain, dir);
      }
      if (big && p.m.kind !== 'bomb' && !stat.terrain && !(p.inside && isExplosive(p.m)) && ctx.shellOnWall) {
        // a shell on a wall: an HE shell that blows a hole through it bursts inside the room
        const burst = ctx.shellOnWall(stat, p.m, dir, pen.penetrated && !isExplosive(p.m));
        if (burst && isExplosive(p.m)) {
          p.alive = false;
          ctx.explode(burst, p.m.explosiveKg, p.source);
          return;
        }
      }
      if (pen.penetrated && !isExplosive(p.m)) {
        p.vel.multiplyScalar(pen.residualVelocity / Math.max(speed, 1));
        const exit = _exit.copy(stat.point).addScaledVector(dir, stat.thickness);
        if (stat.collider) {
          ctx.effects.decals.exitHole(stat.collider, exit, mat, big, dir);
          ctx.effects.bulletImpact(exit, boxFaceNormal(stat.collider, exit, _exitN), mat, dir, false);
        }
        p.pos.copy(stat.point).addScaledVector(dir, stat.thickness + 0.02);
        origin = p.pos.clone();
        remaining = Math.max(0, remaining - stat.distance - stat.thickness);
        continue;
      }
      // Bullets skip off the ground at very shallow angles.
      const cosI = -dir.dot(stat.normal);
      if (stat.terrain && !isExplosive(p.m) && p.m.kind !== 'bomb' && cosI < 0.12 && speed > 200 && ctx.rng.next() < 0.6) {
        p.vel.reflect(stat.normal).multiplyScalar(0.5);
        p.pos.copy(stat.point).addScaledVector(stat.normal, 0.05);
        audio.ricochet(stat.point);
        return;
      }
      p.alive = false;
      if (isExplosive(p.m)) ctx.explode(stat.point.clone().addScaledVector(stat.normal, 0.3), p.m.explosiveKg, p.source, p.m.kind === 'bomb' ? { walls: true } : undefined);
      return;
    }
  }

  /**
   * The self-destroying element of an anti-aircraft shell fires: a puff of black smoke in the sky. The
   * splinters can still damage an aircraft close by (a near burst); nothing else is near at that height.
   */
  private selfDestruct(p: Projectile, ctx: BattleContext): void {
    p.alive = false;
    ctx.effects.flakBurst(p.pos.clone());
    audio.explosion(p.pos, p.m.explosiveKg * 0.5);
    for (const c of ctx.combatants()) {
      if (!c.alive || c.kind !== 'aircraft' || c.faction === p.faction) continue;
      if (c.center.distanceTo(p.pos) < 25 && (!ctx.ownsDamage || ctx.ownsDamage(c))) c.onBlast(p.pos, p.m.explosiveKg, p.source, ctx);
    }
  }

  private nearMisses(p: Projectile, a: Vector3, ctx: BattleContext): void {
    if (p.m.kind === 'bomb') return;
    // The crack is heard where the bullet passes the listener, once, at its closest approach.
    if (!p.heard && !ctx.isPlayer(p.source)) {
      const L = audio.listenerPos;
      const seg = p.pos.clone().sub(a);
      const len2 = seg.lengthSq();
      if (len2 > 1e-6) {
        const t = L.clone().sub(a).dot(seg) / len2;
        if (t > 0 && t <= 1) {
          const closest = a.clone().addScaledVector(seg, t);
          const miss = closest.distanceTo(L);
          if (miss < 12) {
            p.heard = true;
            audio.bulletPass(closest, miss, p.vel.length());
          }
        }
      }
    }
    const x0 = Math.min(a.x, p.pos.x) - 3, x1 = Math.max(a.x, p.pos.x) + 3, z0 = Math.min(a.z, p.pos.z) - 3, z1 = Math.max(a.z, p.pos.z) + 3;
    for (const s of this.suppressible) {
      if (s.faction === p.faction) continue;
      const c = s.center;
      if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
      const d = pointSegmentDistance(s.center, a, p.pos);
      if (d < 3) {
        s.suppress(p.m.diameterMm >= 20 ? 0.35 : 0.12);

      }
    }
    void ctx;
  }
}
