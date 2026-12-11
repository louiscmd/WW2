// Cavalry: the Polish side's riding horses in an infantry battle (see sim/horses.ts for the history). Every Polish
// spawn on the cavalry maps keeps two horses ready (refilled like the motorcycles), and the Polish base has a
// hitching line with four more. A few Polish AI soldiers ride from the base toward a distant objective and get down
// short of the fight (dragoon fashion: the Polish cavalry of 1939 fought dismounted); they never ride at tanks.
import { BoxGeometry, CylinderGeometry, Group, Mesh } from 'three';
import { audio } from '../core/audio';
import { clamp, wrapRad } from '../core/math';
import { Faction } from '../sim/ballistics';
import { profileOf } from '../sim/nations';
import { HITCH_SLOTS, horsesOnMap, horsesWanted } from '../sim/horses';
import { Horse, loadHorseModels } from '../entities/horse';
import type { Soldier } from '../entities/soldier';
import { mat, PALETTE } from '../world/assets';
import type { Battle, SpawnState } from './battle';

/** At most this many AI soldiers ride at once. */
export const MAX_AI_RIDERS = 6;
/** AI soldiers take a horse only when the objective is at least this far (m). */
export const AI_RIDE_MIN_DISTANCE = 250;
/** They get down this far short of the objective's edge, or when the enemy is this close. */
const DISMOUNT_SHORT = 120;
const ENEMY_NEAR = 150;
/** A German tank this close ends the ride at once: cavalry did not charge armour. */
const TANK_NEAR = 450;
/** Dead horses left lying on the field at most (the oldest are cleared away). */
const MAX_BODIES = 8;
/** A riderless horse standing this long away from the spawns, out of sight, is led away (cleared). */
const STRAY_S = 60;

interface RideOrder {
  horse: Horse;
  phase: 'walk' | 'ride';
  t: number;
  stuck: number;
  avoid: number;
  avoidDir: number;
  scan: number;
  /** Stuck episodes so far (each turns the other way; three and he gets down). */
  tries: number;
  /** The ride is over: pulling up to get down (stays decided). */
  stopping: boolean;
  /** Route round the houses and walls (navigation grid waypoints), or empty: straight at the objective. */
  path: { x: number; z: number }[];
}

interface HitchLine {
  spawn: SpawnState;
  slots: { x: number; z: number; yaw: number }[];
}

export class Cavalry {
  readonly horses: Horse[] = [];
  private readonly lines: HitchLine[] = [];
  private readonly orders = new Map<Soldier, RideOrder>();
  /** Soldiers who gave up a ride (stuck), and until when they stay on foot. */
  private readonly onFoot = new Map<Soldier, number>();
  private assignT = 3;
  private readonly enabled: boolean;

  constructor(private readonly b: Battle) {
    // horses only where the Polish Army of 1939 fights (the nation's profile says whether it has cavalry)
    this.enabled = horsesOnMap(b.scenario.map, b.scenario.mode) && profileOf(Faction.Poland).cavalry;
    if (this.enabled) void loadHorseModels();
  }

  /** An AI soldier on his way to a horse or riding one: the infantry AI leaves him alone meanwhile. */
  busy(s: Soldier): boolean {
    return this.orders.has(s);
  }

  get aiRiders(): number {
    return this.orders.size;
  }

  // ------------------------------------------------------------------------------------------
  // Horses at the spawns
  // ------------------------------------------------------------------------------------------
  /** The hitching lines at the Polish bases (every machine builds them: they are scenery). */
  init(): void {
    if (!this.enabled) return;
    for (const s of this.b.spawns) {
      if (s.def.faction !== Faction.Poland || s.def.kind !== 'base') continue;
      const line = this.hitchLine(s);
      if (line) this.lines.push(line);
    }
  }

  /** Keeps each Polish spawn stocked (host / offline only). */
  stock(): void {
    if (!this.enabled) return;
    const b = this.b;
    const claimed = new Set([...this.orders.values()].map((o) => o.horse));
    this.clearUp(claimed);
    const alive = this.horses.filter((h) => h.alive);
    if (alive.length > b.spawns.length * (2 + HITCH_SLOTS) + 16) return;
    const front = b.scenario.zones[0];
    for (const s of b.spawns) {
      const want = horsesWanted(s.def.faction, s.def.kind);
      if (want <= 0) continue;
      let ready = alive.filter((h) => !h.rider && !claimed.has(h) && Math.hypot(h.pos.x - s.pos.x, h.pos.z - s.pos.z) < 30).length;
      if (ready >= want) continue;
      const to = front ? { x: front.x - s.pos.x, z: front.z - s.pos.z } : { x: 1, z: 0 };
      const yaw = Math.atan2(-to.x, -to.z);
      const line = this.lines.find((l) => l.spawn === s);
      for (let n = 0; ready < want && n < want * 2; n++) {
        let placed: Horse | null = null;
        const slot = line?.slots.findIndex((p) => !this.horses.some((h) => Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < 1.2)) ?? -1;
        if (line && slot >= 0) {
          const p = line.slots[slot];
          placed = this.spawn(p.x, p.z, p.yaw);
          placed.hitch = slot;
        } else {
          const p = this.spot(s.pos.x, s.pos.z, n);
          if (p) placed = this.spawn(p.x, p.z, yaw);
        }
        if (!placed) break;
        alive.push(placed);
        ready++;
      }
    }
  }

  /** Keeps the herd from growing over a long battle: old bodies and strays far from the spawns are cleared. */
  private clearUp(claimed: Set<Horse>): void {
    const dead = this.horses.filter((h) => !h.alive && !h.remote).sort((a, c) => a.diedAt - c.diedAt);
    for (let i = 0; i < dead.length - MAX_BODIES; i++) if (dead[i].viewD > 60) this.remove(dead[i]);
    for (const h of [...this.horses]) {
      if (!h.alive || h.remote || h.rider || claimed.has(h) || h.idleT < STRAY_S || h.viewD < 80) continue;
      const home = this.b.spawns.some((s) => horsesWanted(s.def.faction, s.def.kind) > 0 && Math.hypot(h.pos.x - s.pos.x, h.pos.z - s.pos.z) < 40);
      if (!home) this.remove(h);
    }
  }

  /** Takes a horse off the field (online the other machines drop it when it is no longer in our list). */
  remove(h: Horse): void {
    const i = this.horses.indexOf(h);
    if (i < 0) return;
    this.horses.splice(i, 1);
    this.b.world.scene.remove(h.model);
    if (h.rider && h.rider.mount === h) h.rider.mount = null;
    h.rider = null;
  }

  spawn(x: number, z: number, yaw: number, coat?: number): Horse {
    const h = new Horse(undefined, Faction.Poland, coat);
    h.place(x, z, yaw, this.b);
    this.adopt(h);
    return h;
  }

  adopt(h: Horse): void {
    this.b.world.scene.add(h.model);
    this.horses.push(h);
  }

  /** Open ground 6-16 m from a spawn: walkable, not in a building or water, clear of colliders, vehicles and horses. */
  private spot(x: number, z: number, n: number): { x: number; z: number } | null {
    for (let r = 6; r <= 16; r += 2) {
      for (let k = 0; k < 12; k++) {
        const a = ((k + n * 5 + 3) / 12) * Math.PI * 2 + r * 0.45;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!this.clear(px, pz, a)) continue;
        return { x: px, z: pz };
      }
    }
    return null;
  }

  private clear(px: number, pz: number, yaw: number): boolean {
    const w = this.b.world;
    if (w.nav && !w.nav.isFree(px, pz)) return false;
    if (w.insideBuilding(px, pz, 1.5) || w.heightAt(px, pz) < w.terrain.waterLevel + 0.3) return false;
    const g = w.col.heightAt(px, pz);
    if (w.col.overlapsFootprint(px, pz, 0.45, 1.3, yaw, g + 0.4, g + 1.9, true)) return false;
    if (this.b.vehicles.some((v) => Math.hypot(v.pos.x - px, v.pos.z - pz) < 3.5)) return false;
    if (this.horses.some((h) => Math.hypot(h.pos.x - px, h.pos.z - pz) < 2.4)) return false;
    // a gentle slope only
    const e = 1.2;
    return Math.abs(w.col.heightAt(px + e, pz) - w.col.heightAt(px - e, pz)) < 0.7 && Math.abs(w.col.heightAt(px, pz + e) - w.col.heightAt(px, pz - e)) < 0.7;
  }

  /** A rail on two posts 10-20 m from the base, with room for four horses standing nose to it. */
  private hitchLine(s: SpawnState): HitchLine | null {
    const w = this.b.world;
    const gap = 1.7, len = gap * HITCH_SLOTS;
    for (let r = 10; r <= 22; r += 3) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + 0.3;
        const cx = s.pos.x + Math.cos(a) * r, cz = s.pos.z + Math.sin(a) * r;
        // the rail runs across the line to the spawn; the horses stand on the spawn side, facing it
        const ax = -Math.sin(a), az = Math.cos(a);
        const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)); // facing away from the spawn, nose to the rail
        const slots: { x: number; z: number; yaw: number }[] = [];
        let ok = true;
        for (let i = 0; i < HITCH_SLOTS && ok; i++) {
          const o = (i - (HITCH_SLOTS - 1) / 2) * gap;
          const x = cx + ax * o - Math.cos(a) * 1.35, z = cz + az * o - Math.sin(a) * 1.35;
          if (!this.clear(x, z, yaw) || w.insideBuilding(cx + ax * o, cz + az * o, 0.5)) ok = false;
          slots.push({ x, z, yaw });
        }
        if (!ok) continue;
        this.buildRail(cx, cz, ax, az, len);
        return { spawn: s, slots };
      }
    }
    return null;
  }

  private buildRail(cx: number, cz: number, ax: number, az: number, len: number): void {
    const w = this.b.world;
    const wood = mat(PALETTE.wood, { roughness: 0.9 });
    const g = new Group();
    const y0 = w.col.heightAt(cx, cz);
    g.position.set(cx, y0, cz);
    g.rotation.y = Math.atan2(-az, ax);
    const rail = new Mesh(new CylinderGeometry(0.05, 0.05, len + 0.4, 6), wood);
    rail.rotation.z = Math.PI / 2;
    rail.position.y = 1.1;
    g.add(rail);
    for (const sx of [-1, 1]) {
      const x = sx * (len / 2 + 0.1);
      const post = new Mesh(new BoxGeometry(0.12, 1.25, 0.12), wood);
      post.position.set(x, 0.55 + (w.col.heightAt(cx + ax * x, cz + az * x) - y0), 0);
      g.add(post);
    }
    g.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    w.scene.add(g);
  }

  // ------------------------------------------------------------------------------------------
  // Per frame
  // ------------------------------------------------------------------------------------------
  /** AI riders, then the horses (before the soldiers, so riders are drawn where their horse is). */
  update(dt: number): void {
    if (!this.horses.length) return;
    const b = this.b;
    if (!b.netClient) this.ai(dt);
    for (const h of this.horses) h.update(dt, b);
    const cam = audio.listenerPos;
    for (const h of this.horses) h.setViewDistance(Math.hypot(h.pos.x - cam.x, h.pos.z - cam.z));
  }

  /** Soldier removed from the battle (a puppet gone, a body cleared): out of the saddle. */
  forget(s: Soldier): void {
    this.orders.delete(s);
    const h = s.mount;
    if (h && h.rider === s) h.rider = null;
    s.mount = null;
  }

  private target(): { x: number; z: number; r: number } | null {
    const z = this.b.mission.activeCapture?.zone?.def;
    return z ? { x: z.x, z: z.z, r: z.radius } : null;
  }

  private ai(dt: number): void {
    const b = this.b;
    // orders that ended
    for (const [s, o] of this.orders) {
      const h = o.horse;
      if (!s.alive || !h.alive || h.remote || (o.phase === 'walk' && h.rider) || (o.phase === 'ride' && h.rider !== s) || !b.soldiers.includes(s)) {
        this.orders.delete(s);
        if (h.rider === s && h.alive) h.dismount(b);
      }
    }
    // new riders now and then
    this.assignT -= dt;
    if (this.assignT <= 0) {
      this.assignT = 2.5;
      this.assign();
    }
    const tgt = this.target();
    for (const [s, o] of this.orders) {
      const h = o.horse;
      o.t += dt;
      if (o.phase === 'walk') {
        const dx = h.pos.x - s.pos.x, dz = h.pos.z - s.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.7) {
          if (h.mount(s)) {
            o.phase = 'ride';
            o.t = 0;
            this.route(o);
          } else this.orders.delete(s);
          continue;
        }
        if (o.t > 20) {
          this.orders.delete(s);
          this.onFoot.set(s, b.time + 60); // could not reach it: not again for a while
          continue;
        }
        s.yaw = Math.atan2(-dx, -dz);
        s.pitch = 0;
        s.move({ forward: 1, right: 0, sprint: d > 6, jump: false }, dt, b);
        continue;
      }
      // riding
      if (!tgt) {
        this.endRide(s, o);
        continue;
      }
      const dx = tgt.x - h.pos.x, dz = tgt.z - h.pos.z;
      const dist = Math.hypot(dx, dz);
      o.scan -= dt;
      let stop = o.stopping || dist < tgt.r + DISMOUNT_SHORT || o.t > 180 || h.health < h.spec.health * 0.5;
      if (!stop && o.scan <= 0) {
        o.scan = 0.5;
        stop = this.danger(h);
      }
      if (stop) {
        o.stopping = true;
        this.endRide(s, o);
        continue;
      }
      // the next waypoint of the route, if there is one
      while (o.path.length && Math.hypot(o.path[0].x - h.pos.x, o.path[0].z - h.pos.z) < 6) o.path.shift();
      const wp = o.path[0];
      const want = wp ? Math.atan2(-(wp.x - h.pos.x), -(wp.z - h.pos.z)) : Math.atan2(-dx, -dz);
      let diff = wrapRad(want - h.yaw);
      // stuck (a wall, a house, a river): turn away for a while; give up after a few tries
      if (o.avoid <= 0 && h.input.gait !== 'idle' && h.drive.speed < 0.4) o.stuck += dt;
      else o.stuck = Math.max(0, o.stuck - dt * 0.5);
      if (o.stuck > 2.5) {
        o.stuck = 0;
        o.tries++;
        // pull up and turn away on the spot (a horse against a wall turns best from a halt), the other way each time
        o.avoid = 3.8;
        o.avoidDir = o.tries === 1 ? (Math.random() < 0.5 ? -1 : 1) : -o.avoidDir;
        this.route(o); // and find a way round from here
        if (o.tries >= 3) {
          o.stopping = true;
          this.onFoot.set(s, this.b.time + 90);
          this.endRide(s, o);
          continue;
        }
      }
      if (o.avoid > 0) {
        o.avoid -= dt;
        h.input.gallop = false;
        // first a halt and a quarter turn on the spot, then a few steps straight on along the obstacle
        const turning = o.avoid > 2.6;
        h.input.turn = turning ? -o.avoidDir : 0;
        h.input.gait = turning ? 'idle' : 'walk';
        s.yaw = h.yaw;
        s.pitch = 0;
        continue;
      }
      h.input.turn = clamp(-diff * 1.6, -1, 1);
      const sharp = Math.abs(diff) > 0.9;
      h.input.gait = sharp ? 'walk' : dist > 400 ? 'canter' : 'trot';
      h.input.gallop = !sharp && dist > 400 && h.drive.stamina > 0.55 && !h.drive.blown;
      // the rider looks where the horse goes
      s.yaw = h.yaw;
      s.pitch = 0;
    }
  }

  /** A route from the horse toward the objective round buildings and walls (the infantry navigation grid). */
  private route(o: RideOrder): void {
    o.path = [];
    const tgt = this.target(), nav = this.b.world.nav;
    if (!tgt || !nav) return;
    const h = o.horse;
    const dx = tgt.x - h.pos.x, dz = tgt.z - h.pos.z, d = Math.hypot(dx, dz);
    // aim at the point where he would get down, short of the objective
    const k = d > 1 ? Math.max(0, d - tgt.r - DISMOUNT_SHORT * 0.8) / d : 0;
    const to = { x: h.pos.x + dx * k, z: h.pos.z + dz * k };
    o.path = nav.findPath({ x: h.pos.x, z: h.pos.z }, to, 40000) ?? [];
  }

  /** An enemy close by, or a German tank in sight range: time to get down. */
  private danger(h: Horse): boolean {
    for (const c of this.b.combatants()) {
      if (!c.alive || c.faction === h.faction || c.faction === Faction.None) continue;
      const d = c.center.distanceTo(h.center);
      if (c.kind === 'tank' && d < TANK_NEAR) return true;
      if ((c.kind === 'soldier' || c.kind === 'vehicle' || c.kind === 'emplacement') && d < ENEMY_NEAR) return true;
    }
    return false;
  }

  private endRide(s: Soldier, o: RideOrder): void {
    const h = o.horse;
    h.input.gait = 'idle';
    h.input.turn = 0;
    h.input.gallop = false;
    // pull up first; get down once the horse has slowed
    if (h.drive.speed > 2.5) return;
    h.dismount(this.b);
    this.orders.delete(s);
  }

  /** A Polish AI soldier near a free horse, with the objective far away, goes to it. */
  private assign(): void {
    const b = this.b;
    if (this.orders.size >= MAX_AI_RIDERS) return;
    const tgt = this.target();
    if (!tgt) return;
    const taken = new Set([...this.orders.values()].map((o) => o.horse));
    const free = this.horses.filter((h) => h.alive && !h.rider && !h.remote && !taken.has(h)
      && Math.hypot(tgt.x - h.pos.x, tgt.z - h.pos.z) > AI_RIDE_MIN_DISTANCE + tgt.r);
    if (!free.length) return;
    for (const [s] of b.soldierAI) {
      if (this.orders.size >= MAX_AI_RIDERS || !free.length) return;
      if ((this.onFoot.get(s) ?? -1) > b.time) continue;
      if (s.faction !== Faction.Poland || !s.alive || s.inVehicle || s.mount || s.remote || s.isPlayer || s.busy > 0 || b.crews.busy(s) || this.orders.has(s)) continue;
      if (Math.hypot(tgt.x - s.pos.x, tgt.z - s.pos.z) < AI_RIDE_MIN_DISTANCE + tgt.r) continue;
      let best = -1, bestD = 22;
      free.forEach((h, i) => {
        const d = Math.hypot(h.pos.x - s.pos.x, h.pos.z - s.pos.z);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best < 0) continue;
      const h = free.splice(best, 1)[0];
      this.orders.set(s, { horse: h, phase: 'walk', t: 0, stuck: 0, avoid: 0, avoidDir: 1, scan: 0, tries: 0, stopping: false, path: [] });
    }
  }
}
