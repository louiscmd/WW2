// Player controller: maps keyboard/mouse to the controlled soldier, tank or aircraft and drives the
// camera rigs (first/third person, tank gunner/driver/commander, cockpit/chase/free/gunner).
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { audio } from '../core/audio';
import { Input } from '../core/input';
import { clamp, DEG, lerp, wrapRad } from '../core/math';
import { key, settings } from '../core/settings';
import { headingAltitudeDir, autopilot } from '../sim/autopilot';
import { compassHeadingDeg } from '../core/math';
import { InfantryClass } from '../sim/infantry';
import type { Soldier } from '../entities/soldier';
import type { Battle } from './battle';
import { ViewModel } from './viewmodel';

export type TankCam = 'third' | 'gunner' | 'driver' | 'commander';
export type AirCam = 'cockpit' | 'chase' | 'free' | 'gunner';

export class PlayerController {
  readonly camera: PerspectiveCamera;
  readonly viewmodel = new ViewModel();
  thirdPerson = false;
  tankCam: TankCam = 'third';
  airCam: AirCam = 'chase';
  private camYaw = 0;
  private camPitch = -0.1;
  private stickX = 0;
  private stickY = 0;
  private freeLook = new Euler(0, 0, 0, 'YXZ');
  private chasePos = new Vector3();
  private lastSinceShot = 99;
  private kick = 0;
  sightZoom = false;
  interactHint = '';
  /** Distance to the aim point (tank sight range readout). */
  aimRange = 0;
  private readonly tmp = new Vector3();

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
  }

  reset(): void {
    this.thirdPerson = false;
    this.tankCam = 'third';
    this.airCam = 'chase';
    this.stickX = this.stickY = 0;
    this.chasePos.set(0, 0, 0);
    this.camYaw = 0;
    this.camPitch = -0.1;
    this.sightZoom = false;
    this.camOwner = null;
  }

  update(dt: number, b: Battle, input: Input): void {
    this.interactHint = '';
    if (b.playerSoldier && !b.playerSoldier.inVehicle) this.soldier(dt, b, input, b.playerSoldier);
    else if (b.playerTank) this.tank(dt, b, input);
    else if (b.playerAircraft) this.aircraft(dt, b, input);
    const fwd = this.camera.getWorldDirection(this.tmp);
    audio.setListener(this.camera.position, fwd);
  }

  // -------------------------------------------------------------------------------------------
  private soldier(dt: number, b: Battle, input: Input, s: Soldier): void {
    const sens = settings.sensitivity * 0.01;
    if (s.alive) {
      s.yaw -= input.mouseDX * sens;
      s.pitch = clamp(s.pitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -85 * DEG, 85 * DEG);
      this.viewmodel.addSway(input.mouseDX, input.mouseDY);
      // Recoil climbs the muzzle; some of it stays (the player must pull down).
      const w = s.weapon;
      if (w.sinceShot < this.lastSinceShot) {
        const r = w.spec.recoilPitchDeg * DEG * (s.stance === 'crouch' ? 0.75 : 1) * (s.aiming ? 0.8 : 1);
        s.pitch += r * 0.55;
        s.yaw += (Math.random() - 0.5) * w.spec.recoilYawDeg * DEG;
        this.kick = r * 0.6;
      }
      this.lastSinceShot = w.sinceShot;
      if (input.wasPressed('KeyC') || input.wasPressed('ControlLeft')) s.setStance(s.stance === 'crouch' ? 'stand' : 'crouch');
      if (input.wasPressed('Space') && s.stance === 'crouch') s.setStance('stand');
      s.aiming = input.isDown('Mouse2') && !s.sprinting && s.busy <= 0;
      s.move({
        forward: input.axis('KeyS', 'KeyW'),
        right: input.axis('KeyA', 'KeyD'),
        sprint: input.isDown('ShiftLeft') || input.isDown('ShiftRight'),
        jump: input.wasPressed('Space') && s.stance === 'stand',
      }, dt, b);
      s.trigger(input.isDown('Mouse0'), b);
      if (input.wasPressed('KeyR')) s.reload();
      if (input.wasPressed('Digit1')) s.switchWeapon(0);
      if (input.wasPressed('Digit2')) s.switchWeapon(1);
      if (input.wheel !== 0 && s.weapons.length > 1) s.switchWeapon((s.weaponIndex + 1) % s.weapons.length);
      if (input.wasPressed('KeyB')) s.startBandage();
      if (input.wasPressed('KeyV')) this.thirdPerson = !this.thirdPerson;
      this.interactions(b, input, s);
    }
    this.kick = Math.max(0, this.kick - dt * 6 * Math.max(this.kick, 0.02) * 20);
    // Camera
    const eye = s.eye();
    if (!s.alive) {
      // Death cam: slowly rise above the body.
      const t = Math.min(1, s.deathTime / 3);
      this.camera.position.set(s.pos.x, s.pos.y + 1 + t * 5, s.pos.z + t * 4);
      this.camera.lookAt(s.pos);
      s.model.root.visible = true;
      return;
    }
    if (this.thirdPerson) {
      const back = s.lookDir().multiplyScalar(-3.2);
      const right = new Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw)).multiplyScalar(0.6);
      this.camera.position.copy(eye).add(back).add(right).setY(eye.y + 0.4 - back.y * 0.4);
      s.model.root.visible = true;
    } else {
      this.camera.position.copy(eye);
      s.model.root.visible = false;
    }
    this.camera.quaternion.setFromEuler(new Euler(s.pitch + this.kick, s.yaw, 0, 'YXZ'));
    const w = s.weapon;
    const baseFov = settings.fov;
    const targetFov = s.aiming ? (w.spec.scoped ? 15 : Math.min(baseFov, w.spec.aimFov + 10)) : s.sprinting ? baseFov + 4 : baseFov;
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  private interactions(b: Battle, input: Input, s: Soldier): void {
    // Enter vehicles
    for (const t of b.tanks) {
      if (t.alive && t.faction === s.faction && !t.playerControlled && t.pos.distanceTo(s.pos) < Math.max(4, t.spec.length * 0.8)) {
        this.interactHint = `[F] Take command of ${t.spec.name}`;
        if (s.cls === InfantryClass.Engineer && s.repairKits > 0) this.interactHint += `   [H] Repair`;
        if (input.wasPressed('KeyH') && s.cls === InfantryClass.Engineer && s.repairKits > 0 && s.busy <= 0 && t.repair(0.5)) {
          s.repairKits--;
          s.busy = 4;
          s.busyLabel = `Repairing ${t.spec.name}`;
        }
        break;
      }
    }
    for (const a of b.aircraft) {
      if (a.alive && a.faction === s.faction && a.playerSeat < 0 && a.state.onGround && a.pos.distanceTo(s.pos) < a.spec.wingSpan * 0.6) {
        this.interactHint = `[F] Climb into ${a.spec.name}`;
        break;
      }
    }
    if (input.wasPressed('KeyF') && b.tryEnterVehicle()) {
      this.reset();
      return;
    }
    // Medic: treat the comrade in front of you.
    if (s.cls === InfantryClass.Medic && s.medKits > 0) {
      for (const o of b.soldiers) {
        if (o === s || !o.alive || o.faction !== s.faction || o.inVehicle) continue;
        if (o.pos.distanceTo(s.pos) > 2.5 || o.injury.health >= o.injury.maxHealth) continue;
        this.interactHint = `[H] Treat ${o.name} (${Math.round(o.injury.health)}%)`;
        if (input.wasPressed('KeyH')) s.treat(o);
        break;
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  private aimPointFromCamera(b: Battle, ignore: unknown): Vector3 {
    const origin = this.camera.position.clone();
    const dir = this.camera.getWorldDirection(new Vector3());
    let best = 1500;
    const hit = b.world.col.raycast(origin, dir, best);
    if (hit) best = hit.distance;
    for (const c of b.combatants()) {
      if (c === ignore || !c.alive) continue;
      const h = c.raycast(origin, dir, best);
      if (h && h.t < best) best = h.t;
    }
    return origin.addScaledVector(dir, Math.max(best, 20));
  }

  private camOwner: unknown = null;

  private tank(dt: number, b: Battle, input: Input): void {
    const t = b.playerTank!;
    if (this.camOwner !== t) {
      // Start the camera behind the hull.
      this.camOwner = t;
      this.camYaw = t.yaw;
      this.camPitch = -0.12;
    }
    const sens = settings.sensitivity * 0.01 * (this.sightZoom || this.tankCam === 'gunner' ? 0.35 : 1);
    this.camYaw -= input.mouseDX * sens;
    this.camPitch = clamp(this.camPitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -60 * DEG, 40 * DEG);
    if (t.alive) {
      t.throttle = input.axis('KeyS', 'KeyW');
      t.steer = input.axis('KeyA', 'KeyD');
      if (t.drive.speed < -0.2) t.steer = -t.steer; // reverse steering like a car
      if (input.wasPressed('Mouse0')) t.fireMain(b);
      t.mgTrigger = input.isDown('Space');
      if (input.wasPressed('Digit1')) t.selectAmmo(0);
      if (input.wasPressed('Digit2')) t.selectAmmo(1);
      if (input.wasPressed('KeyC')) {
        const order: TankCam[] = ['third', 'gunner', 'driver', 'commander'];
        this.tankCam = order[(order.indexOf(this.tankCam) + 1) % order.length];
      }
      if (input.wasPressed('KeyF') && b.tryExitVehicle()) {
        this.reset();
        return;
      }
      if (Math.abs(t.drive.speed) < 2) this.interactHint = '[F] Dismount';
    } else {
      t.throttle = 0;
      t.mgTrigger = false;
    }
    this.sightZoom = input.isDown('Mouse2');
    const cam = this.sightZoom ? 'gunner' : this.tankCam;
    const pivot = t.turretPivot();
    const look = new Quaternion().setFromEuler(new Euler(this.camPitch, this.camYaw, 0, 'YXZ'));
    let fov = settings.fov;
    if (cam === 'third') {
      const dist = 7 + t.spec.length;
      const back = new Vector3(0, 0, dist).applyQuaternion(look);
      this.camera.position.copy(pivot).add(back).add(new Vector3(0, 1.5, 0));
      const g = b.world.col.heightAt(this.camera.position.x, this.camera.position.z) + 0.8;
      if (this.camera.position.y < g) this.camera.position.y = g;
      this.camera.quaternion.copy(look);
    } else if (cam === 'gunner') {
      const { pos } = t.muzzle();
      this.camera.position.copy(pos).lerp(pivot, 0.75).add(new Vector3(0, 0.15, 0));
      this.camera.quaternion.copy(look);
      fov = 18;
    } else if (cam === 'driver') {
      const f = t.forward();
      this.camera.position.copy(t.pos).addScaledVector(f, t.spec.length * 0.32).add(new Vector3(0, t.spec.height * 0.55, 0));
      const hullYaw = t.yaw;
      this.camera.quaternion.setFromEuler(new Euler(t.pitch + clamp(this.camPitch, -0.2, 0.2), hullYaw + clamp(wrapRad(this.camYaw - hullYaw), -0.5, 0.5), 0, 'YXZ'));
      fov = 60;
    } else {
      this.camera.position.copy(pivot).add(new Vector3(0, t.spec.turret[2] * 0.6 + 0.5, 0));
      this.camera.quaternion.copy(look);
    }
    this.camera.fov = lerp(this.camera.fov, fov, Math.min(1, dt * 10));
    this.camera.updateProjectionMatrix();
    // The gun lays toward whatever the camera centre points at (except from the driver's seat).
    if (cam !== 'driver') {
      const aim = this.aimPointFromCamera(b, t);
      t.aimPoint.copy(aim);
      t.hasAim = true;
      this.aimRange = aim.distanceTo(pivot);
    }
  }

  // -------------------------------------------------------------------------------------------
  private aircraft(dt: number, b: Battle, input: Input): void {
    const a = b.playerAircraft!;
    const s = a.state;
    const freeLook = input.isDown('Mouse2') || this.airCam === 'free';
    const sens = settings.sensitivity * 0.01;
    if (input.wasPressed('KeyC')) {
      const order: AirCam[] = a.spec.gunners.length ? ['cockpit', 'chase', 'free', 'gunner'] : ['cockpit', 'chase', 'free'];
      this.airCam = order[(order.indexOf(this.airCam) + 1) % order.length];
      this.freeLook.set(0, 0, 0);
      a.playerSeat = this.airCam === 'gunner' ? 1 : 0;
    }
    if (freeLook || this.airCam === 'gunner') {
      this.freeLook.y -= input.mouseDX * sens;
      this.freeLook.x = clamp(this.freeLook.x - input.mouseDY * sens, -80 * DEG, 80 * DEG);
    } else {
      const k = 0.004;
      this.stickX = clamp(this.stickX + input.mouseDX * k, -1, 1);
      this.stickY = clamp(this.stickY + input.mouseDY * k * (settings.invertY ? -1 : 1), -1, 1);
      this.freeLook.x = lerp(this.freeLook.x, 0, Math.min(1, dt * 4));
      this.freeLook.y = lerp(this.freeLook.y, 0, Math.min(1, dt * 4));
    }
    this.stickX -= this.stickX * Math.min(1, dt * 1.2);
    this.stickY -= this.stickY * Math.min(1, dt * 1.2);
    if (a.alive && a.playerSeat === 0) {
      const c = a.controls;
      c.pitch = clamp(input.axis('KeyW', 'KeyS') + this.stickY, -1, 1);
      c.roll = clamp(input.axis('KeyA', 'KeyD') + this.stickX, -1, 1);
      c.yaw = input.axis('KeyQ', 'KeyE');
      if (input.isDown('ShiftLeft')) c.throttle = Math.min(1, c.throttle + dt * 0.5);
      if (input.isDown('ControlLeft')) c.throttle = Math.max(0, c.throttle - dt * 0.5);
      c.brakes = input.isDown('KeyX') ? 1 : 0;
      if (input.wasPressed('KeyG') && a.spec.retractableGear) c.gearDown = !c.gearDown;
      if (input.wasPressed('KeyV') && a.spec.flaps) c.flaps = ((c.flaps + 1) % 3) as 0 | 1 | 2;
      if (input.wasPressed('KeyN')) c.diveBrakes = !c.diveBrakes;
      if (input.wasPressed(key('engine'))) c.engineOn = !c.engineOn;
      a.triggerGuns = input.isDown('Mouse0') || input.isDown('Space');
      if (input.wasPressed('KeyB')) a.dropBomb(b);
      if (s.onGround && s.vel.length() < 2) this.interactHint = '[F] Climb out';
      if (input.wasPressed('KeyF') && b.tryExitVehicle()) {
        this.reset();
        return;
      }
    } else if (a.alive && a.playerSeat > 0) {
      // Player is manning a gun; the pilot (AI) holds course.
      const ground = b.world.col.heightAt(s.pos.x, s.pos.z);
      a.controls = autopilot(a.spec, a.aero, s, headingAltitudeDir(compassHeadingDeg(a.forward()), s.pos.y, Math.max(s.pos.y, ground + 400)), ground);
      a.triggerGuns = false;
      const g = a.gunners[0];
      g.yaw = this.freeLook.y + Math.PI;
      g.pitch = this.freeLook.x;
      if (input.isDown('Mouse0') && g.ammo > 0 && g.timer <= 0) {
        g.ammo--;
        g.timer = 60 / g.weapon.rpm;
        const st = a.spec.gunners[0];
        const origin = new Vector3(...st.pos).applyQuaternion(s.quat).add(s.pos);
        const dir = this.camera.getWorldDirection(new Vector3());
        b.fire({ origin, velocity: dir.multiplyScalar(g.weapon.muzzleVelocity).add(s.vel), munition: g.munition, source: a, tracer: g.ammo % 3 === 0 });
        audio.shot('mg', origin);
      }
      g.timer -= dt;
    } else {
      a.triggerGuns = false;
    }
    // Cameras
    const look = new Quaternion().setFromEuler(this.freeLook);
    if (this.airCam === 'cockpit') {
      this.camera.position.copy(a.cockpitEye).applyQuaternion(s.quat).add(s.pos);
      this.camera.quaternion.copy(s.quat).multiply(look);
      this.camera.fov = lerp(this.camera.fov, settings.fov, Math.min(1, dt * 5));
    } else if (this.airCam === 'gunner') {
      const st = a.spec.gunners[0];
      this.camera.position.set(...st.pos).add(new Vector3(0, 0.6, 0)).applyQuaternion(s.quat).add(s.pos);
      this.camera.quaternion.copy(s.quat).multiply(new Quaternion().setFromEuler(new Euler(this.freeLook.x, this.freeLook.y + Math.PI, 0, 'YXZ')));
      this.camera.fov = lerp(this.camera.fov, 60, Math.min(1, dt * 5));
    } else {
      const dist = a.spec.length * 1.6 + 8;
      const offset = new Vector3(0, dist * 0.22, dist).applyQuaternion(look);
      const wanted = offset.applyQuaternion(this.airCam === 'free' ? new Quaternion() : s.quat).add(s.pos);
      if (this.airCam === 'free' || this.chasePos.lengthSq() === 0) this.chasePos.copy(wanted);
      else this.chasePos.lerp(wanted, Math.min(1, dt * 6));
      this.camera.position.copy(this.chasePos);
      const g = b.world.col.heightAt(this.camera.position.x, this.camera.position.z) + 1;
      if (this.camera.position.y < g) this.camera.position.y = g;
      const ahead = new Vector3(0, 0, -30).applyQuaternion(s.quat).add(s.pos);
      this.camera.up.copy(new Vector3(0, 1, 0).applyQuaternion(s.quat)).lerp(new Vector3(0, 1, 0), 0.6).normalize();
      this.camera.lookAt(this.airCam === 'free' ? s.pos : ahead);
      this.camera.up.set(0, 1, 0);
      this.camera.fov = lerp(this.camera.fov, settings.fov, Math.min(1, dt * 5));
    }
    this.camera.updateProjectionMatrix();
  }
}
