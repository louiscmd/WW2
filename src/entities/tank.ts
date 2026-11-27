// Tank entity: tracked drive with terrain following, turret and gun laying, main gun + coaxial MG,
// armour plates with angle-dependent penetration, ricochets and module/crew damage.
import { BoxGeometry, CylinderGeometry, Euler, Group, Mesh, Object3D, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { audio } from '../core/audio';
import { clamp, DEG, Rng } from '../core/math';
import { blastRadius, Faction, findMunition, isExplosive, Munition, zeroElevation } from '../sim/ballistics';
import {
  applyBlast, applyNonPenetration, applyPenetration, ArmorZone, canDrive, canFire, DriveState, evaluateArmorHit, fieldRepair,
  newTankDamage, reloadFactor, stepDrive, TankDamage, TankSpec, tickFire, traverse,
} from '../sim/armor';
import { findWeapon, WeaponSpec } from '../sim/infantry';
import { mat, tankCrossMaterial } from '../world/assets';
import { tankScheme } from '../world/liveries';
import type { Soldier } from './soldier';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';

let nextId = 20000;

export class Tank implements Combatant {
  readonly id = nextId++;
  readonly kind = 'tank' as const;
  readonly spec: TankSpec;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  readonly quat = new Quaternion();
  drive: DriveState = { speed: 0, yawRate: 0 };
  throttle = 0;
  steer = 0;
  damage: TankDamage;
  turretYaw = 0;
  /** Online: a puppet of a tank simulated by the host. */
  remote = false;
  gunPitch = 0;
  readonly aimPoint = new Vector3();
  hasAim = false;
  /** Automatically compensate bullet drop for the aim point (arcade / AI). */
  autoRange = true;
  ammoIndex = 0;
  ammo: number[];
  readonly munitions: Munition[];
  reloadTimer = 0;
  clipLeft: number;
  mgAmmo: number;
  mgTimer = 0;
  mgTrigger = false;
  readonly mg: WeaponSpec;
  readonly mgMunition: Munition;
  occupant: Soldier | null = null;
  playerControlled = false;
  lastAttacker: Combatant | null = null;
  readonly model = new Group();
  readonly turret = new Group();
  readonly gun = new Group();
  readonly center = new Vector3();
  readonly boundRadius: number;
  private readonly hullBoxes: HitBox[];
  private readonly turretBoxes: HitBox[];
  private readonly hullH: number;
  private readonly rng: Rng;
  private recoilAnim = 0;
  private readonly zeroCache = new Map<string, number>();

  /** Camouflage scheme index (liveries.ts). */
  readonly camo: number;

  constructor(spec: TankSpec, faction: Faction, camo = 0) {
    this.spec = spec;
    this.camo = camo;
    this.faction = faction;
    this.name = spec.name;
    this.damage = newTankDamage(spec);
    this.ammo = spec.ammo.map((a) => a.count);
    this.munitions = spec.ammo.map((a) => findMunition(a.munition));
    this.clipLeft = spec.clipSize;
    this.mg = findWeapon(spec.mg);
    this.mgMunition = findMunition(this.mg.munition);
    this.mgAmmo = spec.mgAmmo;
    this.rng = new Rng(this.id * 31);
    this.boundRadius = Math.hypot(spec.length, spec.width, spec.height) * 0.55;
    this.hullH = Math.max(0.6, spec.height - spec.turret[2] - 0.35);
    const W = spec.width, L = spec.length;
    this.hullBoxes = [
      { zone: 'hull', c: new Vector3(0, 0.35 + this.hullH / 2, 0), h: new Vector3(W / 2 - 0.42, this.hullH / 2, L / 2) },
      { zone: 'trackL', c: new Vector3(-W / 2 + 0.21, 0.4, 0), h: new Vector3(0.21, 0.4, L / 2 - 0.05) },
      { zone: 'trackR', c: new Vector3(W / 2 - 0.21, 0.4, 0), h: new Vector3(0.21, 0.4, L / 2 - 0.05) },
    ];
    const [tw, tl, th] = spec.turret;
    this.turretBoxes = [{ zone: 'turret', c: new Vector3(0, th / 2, 0), h: new Vector3(tw / 2, th / 2, tl / 2) }];
    this.buildModel();
  }

  private buildModel(): void {
    const s = this.spec;
    const W = s.width, L = s.length;
    const body = tankScheme(s, this.camo).material;
    const dark = mat(0x26241f, { roughness: 0.9 });
    const steel = mat(0x3a3b3a, { metalness: 0.6, roughness: 0.5 });
    const add = (parent: Object3D, m: Mesh): Mesh => {
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.model.rotation.order = 'YXZ';
    const hull = add(this.model, new Mesh(new BoxGeometry(W - 0.84, this.hullH, L), body));
    hull.position.y = 0.35 + this.hullH / 2;
    const fenders = add(this.model, new Mesh(new BoxGeometry(W, 0.06, L * 0.96), body));
    fenders.position.y = 0.82;
    const glacis = add(this.model, new Mesh(new BoxGeometry(W - 0.84, 0.06, this.hullH * 1.1), body));
    glacis.position.set(0, 0.35 + this.hullH * 0.6, -L / 2 + 0.2);
    glacis.rotation.x = -(90 - s.frontSlopeDeg) * DEG * 0.6;
    for (const side of [-1, 1]) {
      const track = add(this.model, new Mesh(new BoxGeometry(0.42, 0.7, L * 0.98), dark));
      track.position.set(side * (W / 2 - 0.21), 0.38, 0);
      const wheels = Math.max(3, Math.round(L / 0.7));
      for (let i = 0; i < wheels; i++) {
        const wh = add(this.model, new Mesh(new CylinderGeometry(0.26, 0.26, 0.44, 10), steel));
        wh.rotation.z = Math.PI / 2;
        wh.position.set(side * (W / 2 - 0.21), 0.3, -L / 2 + 0.35 + (i * (L - 0.7)) / (wheels - 1));
      }
    }
    // Turret group: positioned on the hull roof, rotates in yaw.
    this.turret.position.set(0, 0.35 + this.hullH, -this.spec.turretForward);
    this.model.add(this.turret);
    const [tw, tl, th] = s.turret;
    if (s.turretArcDeg !== undefined) {
      // Turretless tankette: raised superstructure.
      add(this.turret, new Mesh(new BoxGeometry(tw, th, tl), body)).position.y = th / 2;
    } else {
      add(this.turret, new Mesh(new BoxGeometry(tw, th, tl), body)).position.y = th / 2;
      const cup = add(this.turret, new Mesh(new CylinderGeometry(0.28, 0.3, 0.25, 10), body));
      cup.position.set(-tw * 0.2, th + 0.12, tl * 0.2);
      if (this.faction === Faction.Germany) {
        for (const side of [-1, 1]) {
          const cross = new Mesh(new PlaneGeometry(th * 0.7, th * 0.7), tankCrossMaterial());
          cross.rotation.y = side * Math.PI / 2;
          cross.position.set(side * (tw / 2 + 0.01), th / 2, 0);
          this.turret.add(cross);
        }
      }
    }
    this.gun.position.set(s.turretArcDeg !== undefined ? 0.2 : 0, th * 0.55, -tl / 2);
    this.turret.add(this.gun);
    const mantlet = add(this.gun, new Mesh(new BoxGeometry(0.5, 0.36, 0.2), body));
    mantlet.position.z = -0.05;
    const cal = s.gunName ? Math.max(0.035, findMunition(s.ammo[0].munition).diameterMm / 1000) : 0.03;
    const barrel = add(this.gun, new Mesh(new CylinderGeometry(cal * 0.9, cal * 1.3, s.barrelLength, 10), steel));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -s.barrelLength / 2 - 0.1;
  }

  place(x: number, z: number, yaw: number, ctx: { world: { col: { heightAt(x: number, z: number): number } } }): void {
    this.pos.set(x, ctx.world.col.heightAt(x, z), z);
    this.yaw = yaw;
    this.turretYaw = 0;
    this.syncModel();
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** World-space muzzle position and firing direction. */
  muzzle(): { pos: Vector3; dir: Vector3 } {
    this.model.updateMatrixWorld(true);
    const pos = new Vector3(0, 0, -this.spec.barrelLength - 0.1).applyMatrix4(this.gun.matrixWorld);
    const dir = new Vector3(0, 0, -1).transformDirection(this.gun.matrixWorld);
    return { pos, dir };
  }

  /** Turret pivot in world space (for aiming and cameras). */
  turretPivot(out = new Vector3()): Vector3 {
    this.model.updateMatrixWorld(true);
    return out.set(0, this.spec.turret[2] * 0.55, 0).applyMatrix4(this.turret.matrixWorld);
  }

  get currentMunition(): Munition | null {
    return this.munitions[this.ammoIndex] ?? null;
  }

  selectAmmo(i: number): void {
    if (i < 0 || i >= this.munitions.length || i === this.ammoIndex) return;
    this.ammoIndex = i;
    this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    this.clipLeft = this.spec.clipSize;
  }

  get reloadProgress(): number {
    const total = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    return this.reloadTimer <= 0 ? 1 : 1 - this.reloadTimer / total;
  }

  update(dt: number, ctx: BattleContext): void {
    if (this.remote) {
      this.syncModel();
      return;
    }
    const col = ctx.world.col;
    tickFire(this.damage, dt);
    if (this.alive && this.damage.destroyed) this.destroy(null, ctx);
    if (!this.alive) {
      this.syncModel();
      return;
    }
    const mobile = canDrive(this.spec, this.damage);
    const fwd = this.forward();
    const half = this.spec.length * 0.45;
    const hF = col.heightAt(this.pos.x + fwd.x * half, this.pos.z + fwd.z * half);
    const hB = col.heightAt(this.pos.x - fwd.x * half, this.pos.z - fwd.z * half);
    const slope = (hF - hB) / (2 * half);
    const offRoad = ctx.world.terrain.surface(this.pos.x, this.pos.z, this.pos.y) !== 'road';
    stepDrive(this.spec, this.drive, { throttle: this.throttle, steer: this.steer }, clamp(slope, -0.7, 0.7), offRoad, this.damage.engine * Math.min(1, this.damage.transmission + 0.3), mobile, dt);
    // Move with collision.
    const newYaw = this.yaw - this.drive.yawRate * dt;
    const nx = this.pos.x + -Math.sin(newYaw) * this.drive.speed * dt;
    const nz = this.pos.z + -Math.cos(newYaw) * this.drive.speed * dt;
    const blocked = col.overlapsFootprint(nx, nz, this.spec.width / 2, this.spec.length / 2, newYaw, this.pos.y, this.pos.y + this.spec.height, true)
      || col.heightAt(nx, nz) < ctx.world.terrain.waterLevel - 0.8
      || this.blockedByVehicle(nx, nz, ctx);
    if (blocked) {
      this.drive.speed *= -0.2;
      if (!col.overlapsFootprint(this.pos.x, this.pos.z, this.spec.width / 2, this.spec.length / 2, newYaw, this.pos.y, this.pos.y + this.spec.height, true)) this.yaw = newYaw;
    } else {
      this.pos.x = nx;
      this.pos.z = nz;
      this.yaw = newYaw;
    }
    const t = ctx.world.terrain;
    this.pos.x = clamp(this.pos.x, t.minX + 10, t.maxX - 10);
    this.pos.z = clamp(this.pos.z, t.minZ + 10, t.maxZ - 10);
    // Terrain following: pitch and roll from track contact points (bridges count as ground).
    const f2 = this.forward();
    const r2 = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const g = (x: number, z: number): number => col.groundAt(x, z, this.pos.y + 1.2, 0.5);
    const gF = g(this.pos.x + f2.x * half, this.pos.z + f2.z * half);
    const gB = g(this.pos.x - f2.x * half, this.pos.z - f2.z * half);
    const w2 = this.spec.width * 0.4;
    const gL = g(this.pos.x - r2.x * w2, this.pos.z - r2.z * w2);
    const gR = g(this.pos.x + r2.x * w2, this.pos.z + r2.z * w2);
    const targetY = (gF + gB + gL + gR) / 4;
    this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 8);
    this.pitch += (Math.atan2(gF - gB, 2 * half) - this.pitch) * Math.min(1, dt * 6);
    this.roll += (Math.atan2(gR - gL, 2 * w2) - this.roll) * Math.min(1, dt * 6);
    this.syncModel();
    this.layGun(dt, ctx);
    // Weapons
    this.reloadTimer = Math.max(0, this.reloadTimer - dt);
    this.recoilAnim = Math.max(0, this.recoilAnim - dt * 4);
    this.mgTimer -= dt;
    if (this.mgTrigger && this.mgAmmo > 0 && this.mgTimer <= 0 && canFire(this.spec, this.damage)) this.fireMG(ctx);
  }

  private blockedByVehicle(nx: number, nz: number, ctx: BattleContext): boolean {
    for (const c of ctx.combatants()) {
      if (c === this || c.kind !== 'tank') continue;
      const o = c as Tank;
      const d = Math.hypot(o.pos.x - nx, o.pos.z - nz);
      if (d < (this.spec.length + o.spec.length) * 0.42 && d < Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z)) return true;
    }
    return false;
  }

  private syncModel(): void {
    this.quat.setFromEuler(new Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.model.position.copy(this.pos);
    this.model.quaternion.copy(this.quat);
    this.turret.rotation.y = this.turretYaw;
    this.gun.rotation.x = this.gunPitch;
    this.gun.position.z = -this.spec.turret[1] / 2 + this.recoilAnim * 0.25;
    this.center.copy(this.pos).setY(this.pos.y + this.spec.height / 2);
  }

  private zeroFor(m: Munition, range: number): number {
    const r = Math.round(range / 50) * 50;
    const key = `${m.id}@${r}`;
    let z = this.zeroCache.get(key);
    if (z === undefined) {
      z = r < 30 ? 0 : zeroElevation(m, this.spec.muzzleVelocity, r);
      this.zeroCache.set(key, z);
    }
    return z;
  }

  private layGun(dt: number, _ctx: BattleContext): void {
    if (!this.hasAim) return;
    const pivot = this.turretPivot();
    const inv = this.quat.clone().invert();
    const local = this.aimPoint.clone().sub(pivot).applyQuaternion(inv);
    const wantYaw = Math.atan2(-local.x, -local.z);
    const ringOk = this.damage.turretRing > 0;
    this.turretYaw = traverse(this.turretYaw, wantYaw, this.spec.turretTraverseDegS * (ringOk ? 1 : 0.15), dt, this.spec.turretArcDeg);
    const horiz = Math.hypot(local.x, local.z);
    let elev = Math.atan2(local.y, horiz);
    const m = this.currentMunition ?? this.mgMunition;
    if (this.autoRange) elev += this.zeroFor(m, this.aimPoint.distanceTo(pivot));
    const target = clamp(elev, this.spec.gunElevMin * DEG, this.spec.gunElevMax * DEG);
    this.gunPitch += clamp(target - this.gunPitch, -0.35 * dt, 0.35 * dt);
  }

  /** Fires the main gun. Returns true on a shot. */
  fireMain(ctx: BattleContext): boolean {
    if (!this.alive || !this.spec.gunName || !canFire(this.spec, this.damage) || this.reloadTimer > 0) return false;
    const m = this.currentMunition;
    if (!m || this.ammo[this.ammoIndex] <= 0) {
      const other = this.ammo.findIndex((n) => n > 0);
      if (other >= 0) this.selectAmmo(other);
      return false;
    }
    this.ammo[this.ammoIndex]--;
    const { pos, dir } = this.muzzle();
    const disp = 0.12 * DEG;
    dir.x += (this.rng.next() - 0.5) * disp;
    dir.y += (this.rng.next() - 0.5) * disp;
    dir.z += (this.rng.next() - 0.5) * disp;
    dir.normalize();
    ctx.fire({ origin: pos, velocity: dir.clone().multiplyScalar(this.spec.muzzleVelocity), munition: m, source: this, tracer: true, ignore: [this] });
    ctx.effects.muzzleFlash(pos, dir, 2.2, true);
    ctx.effects.dust(this.pos.clone().addScaledVector(dir, 3), 0x8a7b60, 2.5);
    audio.shot(this.spec.clipSize > 1 ? 'cannon' : 'tankGun', pos);
    this.recoilAnim = 1;
    if (this.spec.clipSize > 1) {
      this.clipLeft--;
      if (this.clipLeft <= 0) {
        this.clipLeft = this.spec.clipSize;
        this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
      } else {
        this.reloadTimer = 60 / this.spec.clipFireRpm;
      }
    } else {
      this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    }
    return true;
  }

  private fireMG(ctx: BattleContext): void {
    this.mgAmmo--;
    this.mgTimer = 60 / this.mg.rpm;
    const { pos, dir } = this.muzzle();
    const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
    const origin = pos.addScaledVector(dir, -this.spec.barrelLength * 0.7).addScaledVector(right, 0.25);
    const sp = this.mg.hipSpreadDeg * DEG;
    dir.x += (this.rng.next() - 0.5) * sp;
    dir.y += (this.rng.next() - 0.5) * sp;
    dir.z += (this.rng.next() - 0.5) * sp;
    dir.normalize();
    ctx.fire({ origin, velocity: dir.multiplyScalar(this.mg.muzzleVelocity), munition: this.mgMunition, source: this, tracer: this.mgAmmo % 4 === 0, ignore: [this] });
    audio.shot('mg', origin);
  }

  /** Ammunition mix chosen in the garage: 0 standard, 1 more AP, 2 more HE (30 % shifted). */
  applyAmmoMix(mix: number): void {
    if (this.ammo.length < 2 || !mix) return;
    const from = mix === 1 ? 1 : 0, to = mix === 1 ? 0 : 1;
    const n = Math.round(this.ammo[from] * 0.3);
    this.ammo[from] -= n;
    this.ammo[to] += n;
  }

  repair(amount: number): boolean {
    return fieldRepair(this.damage, amount);
  }

  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    const hull = rayBoxes(this.hullBoxes, this.pos, this.quat, origin, dir, maxDist);
    this.model.updateMatrixWorld(true);
    const tq = new Quaternion();
    const tp = new Vector3();
    this.turret.matrixWorld.decompose(tp, tq, new Vector3());
    const tur = rayBoxes(this.turretBoxes, tp, tq, origin, dir, maxDist);
    let best: { t: number; zone: string; n: Vector3 } | null = null;
    for (const h of hull) {
      if (!best || h.t < best.t) {
        let zone = h.zone;
        if (zone === 'hull') zone = h.nLocal.z < -0.5 ? 'hullFront' : h.nLocal.z > 0.5 ? 'hullRear' : h.nLocal.y > 0.5 ? 'top' : 'hullSide';
        best = { t: h.t, zone, n: h.nLocal.clone().applyQuaternion(this.quat) };
      }
    }
    for (const h of tur) {
      if (!best || h.t < best.t) {
        const zone = h.nLocal.z < -0.5 ? 'turretFront' : h.nLocal.z > 0.5 ? 'turretRear' : h.nLocal.y > 0.5 ? 'top' : 'turretSide';
        best = { t: h.t, zone, n: h.nLocal.clone().applyQuaternion(tq) };
      }
    }
    if (!best) return null;
    return { t: best.t, point: origin.clone().addScaledVector(dir, best.t), normal: best.n, zone: best.zone };
  }

  armorFor(zone: ArmorZone): number {
    const a = this.spec.armor;
    if (zone === 'trackL' || zone === 'trackR') return a.hullSide;
    return a[zone];
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (!this.alive) return { stop: true };
    const speed = velocity.length();
    const dir = velocity.clone().normalize();
    const zone = hit.zone as ArmorZone;
    let angle = Math.acos(clamp(-dir.dot(hit.normal), -1, 1)) / DEG;
    if (zone === 'hullFront') angle = Math.acos(Math.cos(angle * DEG) * Math.cos(this.spec.frontSlopeDeg * DEG)) / DEG;
    if (source && source !== this) this.lastAttacker = source;
    ctx.effects.sparks(hit.point);
    if (zone === 'trackL' || zone === 'trackR') {
      applyNonPenetration(this.damage, zone, m);
      if (this.damage.destroyed) this.destroy(source, ctx);
      return { stop: true, feedback: m.diameterMm >= 20 ? 'Track hit' : undefined };
    }
    const res = evaluateArmorHit(m, speed, this.armorFor(zone), angle, this.rng.next());
    if (res.outcome === 'ricochet') {
      const v = velocity.clone().reflect(hit.normal).multiplyScalar(0.55);
      audio.ricochet(hit.point);
      return { stop: false, velocity: v, feedback: m.diameterMm >= 7.9 && m.kind !== 'bullet' ? 'Ricochet' : undefined };
    }
    if (res.outcome === 'blocked') {
      applyNonPenetration(this.damage, zone, m);
      audio.impact(hit.point, true);
      if (this.damage.destroyed) this.destroy(source, ctx);
      return { stop: true, feedback: m.kind === 'bullet' ? undefined : 'Non-penetration' };
    }
    applyPenetration(this.spec, this.damage, zone, m, res.residualMm, this.rng);
    if (this.damage.destroyed) {
      this.destroy(source, ctx);
      return { stop: true, feedback: 'Destroyed' };
    }
    return { stop: true, feedback: 'Penetration' };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    const d = Math.max(0, center.distanceTo(this.center) - this.spec.width * 0.4);
    if (d > blastRadius(explosiveKg) * 1.5) return;
    applyBlast(this.spec, this.damage, explosiveKg, d, this.rng);
    if (source && source !== this) this.lastAttacker = source;
    if (this.damage.destroyed) this.destroy(source, ctx);
  }

  destroy(killer: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    this.alive = false;
    this.damage.destroyed = true;
    this.drive.speed = 0;
    const by = killer ?? this.lastAttacker;
    ctx.reportKill(this, by, this.damage.cause || 'destroyed');
    const c = this.center.clone();
    if (this.damage.cause === 'ammunition detonation') {
      ctx.effects.explosion(c, 8);
      this.turret.position.y += 0.6;
      this.turret.rotation.z = 0.5;
      this.turret.rotation.x = 0.3;
    }
    ctx.effects.burn(() => this.center, 150, 'fire');
    // Darken the wreck.
    this.model.traverse((o) => {
      if (o instanceof Mesh && !Array.isArray(o.material)) {
        const m = o.material.clone();
        if ('color' in m) (m as { color: { multiplyScalar(n: number): void } }).color.multiplyScalar(0.35);
        o.material = m;
      }
    });
    if (this.occupant && this.occupant.alive) this.occupant.die(by, 'tank destroyed', ctx);
    void isExplosive;
  }
}
