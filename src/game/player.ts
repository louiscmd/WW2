// Player controller: maps keyboard/mouse to the controlled soldier, tank or aircraft and drives the
// camera rigs (first/third person, tank gunner/driver/commander, cockpit/chase/free/gunner).
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { audio, safeSound } from '../core/audio';
import { Input } from '../core/input';
import { clamp, DEG, lerp, wrapRad } from '../core/math';
import { Action, ACTION_GROUPS, key, keyName, settings } from '../core/settings';
import { headingAltitudeDir, autopilot } from '../sim/autopilot';
import { compassHeadingDeg } from '../core/math';
import type { Soldier } from '../entities/soldier';
import type { SupplyCrate } from '../entities/crate';
import type { Combatant } from '../entities/types';
import { InteractOption, pickInteraction } from './interact';
import { cannotTake, isSidearm } from '../sim/items';
import { isAntiTankGrenade } from '../sim/atGrenade';
import { findGrenade } from '../sim/infantry';
import type { Battle } from './battle';
import { ViewModel } from './viewmodel';
import type { Tank } from '../entities/tank';
import { Faction, findMunition, zeroElevation } from '../sim/ballistics';
import { sightFor, SightSpec, sightVerticalFov } from '../ui/gunsight';
import type { EmplacedGun } from '../entities/emplacedGun';
import type { Horse } from '../entities/horse';
import type { LandingCraft } from '../entities/boat';
import { canFireMounted, gaitForSpeed, shiftGait } from '../sim/horses';

/** Driver's eye: side (fraction of hull width, + right), metres back from the nose, metres below the hull roof.
 *  Pz.Kpfw. I-III drove from the front left; the Vickers E and the 7TP from the front right; the TKS driver sat
 *  on the left with the commander and the hull machine gun on the right. */
const DRIVER_SEAT: Record<string, { side: number; back: number; below: number }> = {
  default: { side: -0.22, back: 1.0, below: 0.12 },
  '7tp': { side: 0.2, back: 1.05, below: 0.15 },
  vickers_e: { side: 0.2, back: 1.0, below: 0.15 },
  tks: { side: -0.2, back: 0.75, below: 0.2 },
  pz1b: { side: -0.2, back: 1.05, below: 0.1 },
  pz2c: { side: -0.22, back: 1.1, below: 0.1 },
  pz3e: { side: -0.22, back: 1.2, below: 0.12 },
  pz4c: { side: -0.166, back: 0.8, below: 0.26 }, // the model's cam_driver, just behind the Fahrersehklappe
  // M4A1: the driver sits on the left and looks out through the M6 periscope in his hood (the model's cam_driver)
  m4a1: { side: -0.21, back: 1.32, below: -0.04 },
  m4a1dd: { side: -0.21, back: 1.32, below: -0.04 },
  m4a2: { side: -0.21, back: 1.32, below: -0.04 },
};

export type TankCam = 'third' | 'gunner' | 'driver' | 'commander';
export type PlayerRequest = { kind: 'crate'; crate: SupplyCrate } | { kind: 'map' };
export type AirCam = 'cockpit' | 'chase' | 'free' | 'gunner';
export type VehCam = 'chase' | 'seat';

export class PlayerController {
  readonly camera: PerspectiveCamera;
  readonly viewmodel = new ViewModel();
  thirdPerson = false;
  tankCam: TankCam = 'third';
  airCam: AirCam = 'chase';
  vehCam: VehCam = 'chase';
  private lookIdle = 0;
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
  /** In the saddle: gait, stamina and the riding keys (HUD). */
  rideHint = '';
  /** The F option currently looked at, and the heal/repair (H) option. */
  interaction: InteractOption | null = null;
  healOption: InteractOption | null = null;
  /** Looking through binoculars (slot 6 + right mouse). */
  binocularView = false;
  notice = '';
  noticeTime = -99;
  private request: PlayerRequest | null = null;
  /** Distance to the aim point (tank sight range readout). */
  aimRange = 0;
  /** Tank gunner's telescope in use (right mouse or the gunner camera). */
  sighting = false;
  sight: SightSpec | null = null;
  /** Range set on the sight's drum, metres (used when the gun does not range itself). */
  setRange = 400;
  /** Distance to what is under the aiming mark of the sight. */
  reticleRange = 0;
  /** Where the player wants the gun laid (the view follows the gun, which lags at the traverse rate). */
  readonly intentPoint = new Vector3();
  gunLaid = true;
  /** Own tank hidden while looking through its sight (the camera sits in the mantlet). */
  private hiddenTank: Tank | null = null;
  private readonly zeroCache = new Map<string, number>();
  private readonly tmp = new Vector3();

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
  }

  reset(): void {
    this.thirdPerson = false;
    this.tankCam = 'third';
    this.airCam = 'chase';
    this.vehCam = 'chase';
    this.stickX = this.stickY = 0;
    this.chasePos.set(0, 0, 0);
    this.camYaw = 0;
    this.camPitch = -0.1;
    this.sightZoom = false;
    this.sighting = false;
    this.camOwner = null;
    this.showOwnTank();
  }

  private showOwnTank(): void {
    if (this.hiddenTank) this.hiddenTank.model.visible = true;
    this.hiddenTank = null;
  }

  /** Superelevation (rad) the gun needs for a round at a range, as the tank's own ranging computes it. */
  zero(t: Tank, mg: boolean, range: number): number {
    const m = mg ? t.mgMunition : t.currentMunition ?? t.mgMunition;
    const r = Math.round(range / 50) * 50;
    if (r < 30) return 0;
    // The tank ranges its gun (and an MG-only vehicle its MG) with the hull's quoted muzzle velocity; a coaxial MG has its own.
    const mv = mg && t.spec.gunName ? t.mg.muzzleVelocity : t.spec.muzzleVelocity;
    const key = `${m.id}@${r}@${mv}`;
    let z = this.zeroCache.get(key);
    if (z === undefined) {
      z = zeroElevation(m, mv, r);
      this.zeroCache.set(key, z);
    }
    return z;
  }

  update(dt: number, b: Battle, input: Input): void {
    this.interactHint = '';
    this.rideHint = '';
    this.interaction = null;
    this.healOption = null;
    this.binocularView = false;
    this.camera.zoom = 1;
    if (this.hiddenTank && this.hiddenTank !== b.playerTank) this.showOwnTank();
    if (!b.playerTank) this.sighting = false;
    if (b.playerGun && b.playerSoldier?.alive) this.emplaced(dt, b, input, b.playerGun, b.playerSoldier);
    else if (b.playerSoldier && !b.playerSoldier.inVehicle) this.soldier(dt, b, input, b.playerSoldier);
    else if (b.playerVehicle) this.wheeled(dt, b, input);
    else if (b.playerTank) this.tank(dt, b, input);
    else if (b.playerAircraft) this.aircraft(dt, b, input);
    const fwd = this.camera.getWorldDirection(this.tmp);
    safeSound(() => audio.setListener(this.camera.position, fwd));
    // Inside a vehicle the battle sounds muffled: a closed tank most, an open cockpit or car least.
    let interior = 0;
    if (b.playerTank && !(b.playerSoldier && !b.playerSoldier.inVehicle)) interior = this.tankCam === 'third' ? 0.1 : 0.75;
    else if (b.playerAircraft) interior = this.airCam === 'cockpit' || this.airCam === 'gunner' ? (b.playerAircraft.spec.id === 'pzl_p11c' || b.playerAircraft.spec.id === 'pzl_p7a' ? 0.3 : 0.45) : 0;
    else if (b.playerVehicle && this.vehCam === 'seat') interior = b.playerVehicle.spec.kind === 'truck' ? 0.4 : 0.1;
    safeSound(() => audio.setInterior(interior));
  }

  // -------------------------------------------------------------------------------------------
  private soldier(dt: number, b: Battle, input: Input, s: Soldier): void {
    if (s.alive && s.mount) {
      this.riding(dt, b, input, s, s.mount);
      return;
    }
    const boat = b.playerBoat;
    if (s.alive && boat) {
      this.boating(dt, b, input, s, boat);
      return;
    }
    const sens = settings.sensitivity * 0.01 * (this.binocularView ? 0.25 : 1);
    if (s.alive) {
      s.yaw -= input.mouseDX * sens;
      s.pitch = clamp(s.pitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -85 * DEG, 85 * DEG);
      this.viewmodel.addSway(input.mouseDX, input.mouseDY);
      // Recoil climbs the muzzle; some of it stays (the player must pull down).
      const w = s.weapon;
      if (w.sinceShot < this.lastSinceShot) {
        const r = w.spec.recoilPitchDeg * DEG * (s.stance === 'prone' ? 0.55 : s.stance === 'crouch' ? 0.75 : 1) * (s.aiming ? 0.8 : 1);
        s.pitch += r * 0.55;
        s.yaw += (Math.random() - 0.5) * w.spec.recoilYawDeg * DEG;
        this.kick = r * 0.6;
      }
      this.lastSinceShot = w.sinceShot;
      // Crouch: toggle or hold (Settings). C also toggles while no infantry action uses C.
      const cAlias = input.wasPressed('KeyC') && !ACTION_GROUPS[0].actions.some((a) => key(a) === 'KeyC');
      if (settings.crouchToggle) {
        if (input.wasPressed(key('crouch')) || cAlias) s.setStance(s.stance === 'crouch' ? 'stand' : 'crouch', b);
      } else if (s.stance !== 'prone') {
        const want = input.isDown(key('crouch')) ? 'crouch' : 'stand';
        if (want !== s.stance) s.setStance(want, b);
      }
      if (input.wasPressed(key('jump')) && s.stance === 'crouch') s.setStance('stand', b);
      // Prone: toggles lying down; crouch or jump gets up from it.
      if (input.wasPressed(key('prone'))) s.setStance(s.stance === 'prone' ? 'crouch' : 'prone', b);
      else if (s.stance === 'prone' && input.wasPressed(key('jump'))) s.setStance('crouch', b);
      // Inventory slots: number keys select, the wheel cycles through what is carried.
      for (let n = 1; n <= 6; n++) if (input.wasPressed(key(`slot${n}` as Action))) s.selectSlot(n);
      if (input.wheel !== 0) {
        const have = [1, 2, 3, 4, 5, 6].filter((n) => this.slotHas(s, n));
        const i = have.indexOf(s.slot);
        s.selectSlot(have[(i + (input.wheel > 0 ? 1 : have.length - 1)) % have.length]);
      }
      s.aiming = input.isDown('Mouse2') && !s.sprinting && s.busy <= 0 && (s.weaponInHand || s.slot === 6);
      this.binocularView = s.aiming && s.slot === 6;
      // Jump in front of a low wall or sandbags climbs over it.
      const wantJump = input.wasPressed(key('jump')) && s.stance === 'stand';
      const vaulted = wantJump && s.tryVault(s.lookDir(), b);
      s.move({
        forward: input.axis(key('back'), key('forward')),
        right: input.axis(key('left'), key('right')),
        sprint: input.isDown(key('sprint')) || input.isDown('ShiftRight'),
        jump: wantJump && !vaulted,
      }, dt, b);
      if (s.weaponInHand) s.trigger(input.isDown('Mouse0'), b);
      else {
        s.trigger(false, b);
        if (input.wasPressed('Mouse0')) this.useItem(b, s, input);
      }
      if (input.wasPressed(key('grenade'))) this.throwFromSlot(b, s, 1);
      if (input.wasPressed(key('drop')) && s.busy <= 0) {
        const items = s.dropInHand();
        if (items.length) {
          b.dropItems(s, items);
          safeSound(() => audio.click());
        } else this.note(b, s.weaponInHand ? 'Keep at least one weapon' : 'Nothing to drop');
      }
      if (input.wasPressed(key('reload'))) s.reload();
      // Fire mode: the BAR's slow / fast rate, a launcher's range marks
      if (input.wasPressed(key('fireMode')) && s.weaponInHand) {
        const label = s.weapon.cycleMode();
        if (label) this.note(b, `${s.weapon.spec.short ?? s.weapon.spec.name}: ${label}`);
      }
      if (input.wasPressed(key('bandage')) && !s.startBandage()) this.note(b, s.bandages === 0 ? 'No bandages left' : s.injury.bleedPerSecond <= 0 ? 'Not bleeding' : '');
      if (input.wasPressed(key('thirdPerson'))) this.thirdPerson = !this.thirdPerson;
      if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
      this.interactions(b, input, s);
    }
    this.kick = Math.max(0, this.kick - dt * 6 * Math.max(this.kick, 0.02) * 20);
    // Camera
    const eye = s.eye();
    if (!s.alive) {
      // Death cam: starts outside the body (never inside the head or helmet) behind where he was looking,
      // then rises and backs away from the ragdoll pelvis, the body that actually fell.
      const t = Math.min(1, s.deathTime / 3);
      const m = s.model;
      const rd = 'ragdoll' in m ? m.ragdoll : null;
      const p = rd ? rd.pelvis(new Vector3()) : s.pos.clone();
      const bx = -Math.sin(s.yaw), bz = -Math.cos(s.yaw);
      const back = 2 + t * 3;
      this.camera.position.set(p.x + bx * back, p.y + 1.6 + t * 4, p.z + bz * back);
      this.camera.lookAt(p);
      s.model.root.visible = true;
      this.binocularView = false;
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
    let targetFov = s.sprinting ? baseFov + 4 : baseFov;
    if (this.binocularView) targetFov = 9; // 6x binoculars
    else if (s.aiming) targetFov = w.spec.scoped ? w.spec.scopeFov ?? 15 : Math.min(baseFov, w.spec.aimFov + 10);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  /**
   * In the saddle. W / S change the gait (halt, walk, trot, canter, gallop), A / D turn the horse (no strafing: the
   * radius grows with speed), Shift gallops while held (on the horse's stamina). The mouse looks round freely; the
   * rider fires a pistol, sub-machine gun or carbine from the saddle with much less accuracy (MOUNTED_SPREAD), not a
   * machine gun, anti-tank rifle or scoped rifle. F gets down once the horse is nearly stopped.
   */
  private riding(dt: number, b: Battle, input: Input, s: Soldier, h: Horse): void {
    const sens = settings.sensitivity * 0.01 * (this.binocularView ? 0.25 : 1);
    s.yaw -= input.mouseDX * sens;
    s.pitch = clamp(s.pitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -80 * DEG, 70 * DEG);
    this.viewmodel.addSway(input.mouseDX, input.mouseDY);
    const w = s.weapon;
    if (w.sinceShot < this.lastSinceShot) {
      const r = w.spec.recoilPitchDeg * DEG * (s.aiming ? 0.9 : 1.1);
      s.pitch += r * 0.55;
      s.yaw += (Math.random() - 0.5) * w.spec.recoilYawDeg * DEG * 1.5;
      this.kick = r * 0.6;
    }
    this.lastSinceShot = w.sinceShot;
    this.kick = Math.max(0, this.kick - dt * 6 * Math.max(this.kick, 0.02) * 20);
    if (s.stance !== 'stand') s.setStance('stand');
    // the horse
    if (input.wasPressed(key('forward'))) h.input.gait = shiftGait(h.input.gait, 1);
    if (input.wasPressed(key('back'))) h.input.gait = shiftGait(h.input.gait, -1);
    h.input.turn = input.axis(key('left'), key('right'));
    h.input.gallop = input.isDown(key('sprint')) || input.isDown('ShiftRight');
    // weapons and kit
    for (let n = 1; n <= 6; n++) if (input.wasPressed(key(`slot${n}` as Action))) s.selectSlot(n);
    if (input.wheel !== 0) {
      const have = [1, 2, 3, 4, 5, 6].filter((n) => this.slotHas(s, n));
      const i = have.indexOf(s.slot);
      s.selectSlot(have[(i + (input.wheel > 0 ? 1 : have.length - 1)) % have.length]);
    }
    const canFire = s.weaponInHand && canFireMounted(w.spec.category, w.spec.scoped);
    s.aiming = input.isDown('Mouse2') && s.busy <= 0 && (canFire || s.slot === 6);
    this.binocularView = s.aiming && s.slot === 6;
    if (canFire) s.trigger(input.isDown('Mouse0'), b);
    else {
      s.trigger(false, b);
      if (s.weaponInHand && input.wasPressed('Mouse0')) this.note(b, 'Cannot fire that from the saddle');
      else if (input.wasPressed('Mouse0')) this.useItem(b, s, input);
    }
    if (input.wasPressed(key('grenade'))) this.throwFromSlot(b, s, 0.8);
    if (input.wasPressed(key('reload'))) s.reload();
    if (input.wasPressed(key('bandage')) && !s.startBandage()) this.note(b, s.bandages === 0 ? 'No bandages left' : s.injury.bleedPerSecond <= 0 ? 'Not bleeding' : '');
    if (input.wasPressed(key('thirdPerson'))) this.thirdPerson = !this.thirdPerson;
    if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
    const slow = h.drive.speed < 2.5;
    if (input.wasPressed(key('interact'))) {
      if (!slow) this.note(b, 'Slow down to get off');
      else if (!b.dismountHorse()) this.note(b, 'No room to get down here');
    }
    // HUD
    const g = gaitForSpeed(h.gait, h.drive.speed, h.drive.speed < 0.2 ? 'idle' : 'walk');
    const gaitName = g === 'idle' ? 'HALT' : g.toUpperCase();
    const st = Math.round(h.drive.stamina * 100);
    this.rideHint = `${gaitName} ${Math.round(h.drive.speed * 3.6)} km/h · STAMINA ${st}%${h.drive.blown ? ' (BLOWN)' : ''}${h.drive.lame ? ' · LAME' : ''}`
      + ` · ${keyName('forward')}/${keyName('back')} gait · ${keyName('left')}/${keyName('right')} turn · ${keyName('sprint')} gallop`;
    if (slow) this.interactHint = `[${keyName('interact')}] Dismount`;
    // Camera: the rider's eye, or behind and above the horse
    if (this.thirdPerson) {
      const eye = s.eye();
      const back = s.lookDir().multiplyScalar(-4.2);
      const right = new Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw)).multiplyScalar(0.7);
      this.camera.position.copy(eye).add(back).add(right).setY(eye.y + 0.6 - back.y * 0.4);
      s.model.root.visible = true;
    } else {
      this.camera.position.copy(s.eye());
      s.model.root.visible = false;
    }
    // (the eye is the model's CAMERA_FP: it rises and falls with the horse's own stride, no extra bob)
    this.camera.quaternion.setFromEuler(new Euler(s.pitch + this.kick, s.yaw, 0, 'YXZ'));
    const baseFov = settings.fov;
    let targetFov = g === 'gallop' ? baseFov + 4 : baseFov;
    if (this.binocularView) targetFov = 9;
    else if (s.aiming) targetFov = w.spec.scoped ? w.spec.scopeFov ?? 15 : Math.min(baseFov, w.spec.aimFov + 10);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  /**
   * In a landing craft's well on the run in: the boat carries him (no walking). The mouse looks round, C ducks below
   * the gunwale or stands to look over the ramp, the weapon can be fired over the side; F at the ramp of a grounded boat
   * has the coxswain drop it at once. When the ramp is down he is on his own feet (Battle and LandingCraft let him go).
   */
  private boating(dt: number, b: Battle, input: Input, s: Soldier, bt: LandingCraft): void {
    const sens = settings.sensitivity * 0.01 * (this.binocularView ? 0.25 : 1);
    s.yaw -= input.mouseDX * sens;
    s.pitch = clamp(s.pitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -80 * DEG, 80 * DEG);
    this.viewmodel.addSway(input.mouseDX, input.mouseDY);
    const w = s.weapon;
    if (w.sinceShot < this.lastSinceShot) {
      const r = w.spec.recoilPitchDeg * DEG * (s.aiming ? 0.8 : 1);
      s.pitch += r * 0.55;
      s.yaw += (Math.random() - 0.5) * w.spec.recoilYawDeg * DEG;
      this.kick = r * 0.6;
    }
    this.lastSinceShot = w.sinceShot;
    this.kick = Math.max(0, this.kick - dt * 6 * Math.max(this.kick, 0.02) * 20);
    // duck or stand (no lying down in a packed well)
    const cAlias = input.wasPressed('KeyC') && !ACTION_GROUPS[0].actions.some((a) => key(a) === 'KeyC');
    if (settings.crouchToggle) {
      if (input.wasPressed(key('crouch')) || cAlias || input.wasPressed(key('prone'))) s.setStance(s.stance === 'crouch' ? 'stand' : 'crouch');
    } else {
      const want = input.isDown(key('crouch')) ? 'crouch' : 'stand';
      if (want !== s.stance) s.setStance(want);
    }
    if (s.stance === 'prone') s.setStance('crouch');
    if (input.wasPressed(key('jump')) && s.stance === 'crouch') s.setStance('stand');
    for (let n = 1; n <= 6; n++) if (input.wasPressed(key(`slot${n}` as Action))) s.selectSlot(n);
    if (input.wheel !== 0) {
      const have = [1, 2, 3, 4, 5, 6].filter((n) => this.slotHas(s, n));
      const i = have.indexOf(s.slot);
      s.selectSlot(have[(i + (input.wheel > 0 ? 1 : have.length - 1)) % have.length]);
    }
    s.aiming = input.isDown('Mouse2') && s.busy <= 0 && (s.weaponInHand || s.slot === 6);
    this.binocularView = s.aiming && s.slot === 6;
    if (s.weaponInHand) s.trigger(input.isDown('Mouse0'), b);
    else s.trigger(false, b);
    if (input.wasPressed(key('reload'))) s.reload();
    if (input.wasPressed(key('bandage')) && !s.startBandage()) this.note(b, s.bandages === 0 ? 'No bandages left' : s.injury.bleedPerSecond <= 0 ? 'Not bleeding' : '');
    if (input.wasPressed(key('thirdPerson'))) this.thirdPerson = !this.thirdPerson;
    if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
    // the ramp
    const door = bt.toWorld(new Vector3(0, 0.42, -5.2));
    const nearDoor = Math.hypot(door.x - s.pos.x, door.z - s.pos.z) < 4.5;
    if (bt.grounded && bt.run.ramp === 0) {
      if (nearDoor) this.interactHint = `[${keyName('interact')}] Drop the ramp`;
      if (input.wasPressed(key('interact')) && nearDoor) b.requestRamp(bt);
    }
    const p = bt.run.phase;
    const beach = Math.max(0, Math.hypot(bt.target.x - bt.pos.x, bt.target.z - bt.pos.z) - 20);
    const status = p === 'loading' ? `LOADING ${bt.occupants}/${bt.seats.length} · ${bt.occupants < bt.minLoad && bt.run.t >= bt.run.wait ? 'WAITING FOR THE WAVE' : `SETTING OFF IN ${Math.max(0, Math.ceil(bt.run.wait - bt.run.t))} s`}`
      : p === 'underway' ? `RUNNING IN · ${Math.round(Math.abs(bt.speed) * 1.944)} kn · BEACH ${Math.round(beach / 10) * 10} m`
        : p === 'grounded' ? 'GROUNDED · STAND BY THE RAMP'
          : p === 'opening' ? 'RAMP GOING DOWN' : p === 'sunk' ? 'SINKING' : '';
    this.rideHint = `${bt.name} · ${status}${status && s.stance === 'stand' ? ' · ' + keyName('crouch') + ' duck' : ''}`;
    // camera: his eye (the boat's pitch and roll do not tilt the view), or behind him
    const eye = s.eye();
    if (this.thirdPerson) {
      const back = s.lookDir().multiplyScalar(-3.6);
      const right = new Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw)).multiplyScalar(0.6);
      this.camera.position.copy(eye).add(back).add(right).setY(eye.y + 0.5 - back.y * 0.4);
      s.model.root.visible = true;
    } else {
      this.camera.position.copy(eye);
      s.model.root.visible = false;
    }
    this.camera.quaternion.setFromEuler(new Euler(s.pitch + this.kick, s.yaw, -bt.roll * 0.6, 'YXZ'));
    const baseFov = settings.fov;
    let targetFov = baseFov;
    if (this.binocularView) targetFov = 9;
    else if (s.aiming) targetFov = w.spec.scoped ? w.spec.scopeFov ?? 15 : Math.min(baseFov, w.spec.aimFov + 10);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  /** Short message above the inventory bar ("No grenades"). */
  private note(b: Battle, text: string): void {
    if (!text) return;
    this.notice = text;
    this.noticeTime = b.time;
  }

  slotHas(s: Soldier, n: number): boolean {
    if (n === 1) return true;
    if (n === 2) return s.weapons.length > 1;
    if (n === 3) return s.grenades > 0;
    if (n === 4) return s.bandages > 0;
    if (n === 5) return s.medKits > 0 || s.repairKits > 0;
    return s.binoculars;
  }

  /** Throws the grenade (or anti-tank bundle) and says what to do next. */
  private throwFromSlot(b: Battle, s: Soldier, strength: number): void {
    const bundle = s.grenades > 0 && isAntiTankGrenade(findGrenade(s.grenadeId));
    if (s.throwGrenade(b, strength)) {
      if (bundle) this.note(b, 'Bundle away: get down!');
    } else if (s.grenades === 0) this.note(b, 'No grenades');
  }

  /** Left mouse button with an item in hand. */
  private useItem(b: Battle, s: Soldier, input: Input): void {
    if (s.slot === 3) {
      // Right mouse held: short underhand lob for close targets.
      this.throwFromSlot(b, s, input.isDown('Mouse2') ? 0.45 : 1);
    } else if (s.slot === 4) {
      if (!s.startBandage()) this.note(b, s.injury.bleedPerSecond <= 0 ? 'Not bleeding' : 'Busy');
    } else if (s.slot === 5) {
      const opt = this.healOption;
      if (opt && opt.enabled) opt.run();
      else if (s.medKits > 0 && s.injury.health < s.injury.maxHealth && s.treat(s)) this.note(b, 'Treating your wounds');
      else this.note(b, s.repairKits > 0 ? 'Look at a damaged vehicle to repair it' : 'Look at a wounded comrade to treat him');
    } else if (s.slot === 6) {
      this.spot(b, s);
    }
  }

  /** Binoculars: mark the enemy in the centre of view for your side. */
  private spot(b: Battle, s: Soldier): void {
    const origin = this.camera.position.clone();
    const dir = this.camera.getWorldDirection(new Vector3());
    const wall = b.world.col.raycast(origin, dir, 1500, { opaqueOnly: true });
    let best: Combatant | null = null;
    let bestT = wall ? wall.distance : 1500;
    for (const c of b.combatants()) {
      if (!c.alive || c.faction === s.faction || c.kind === 'horse') continue;
      // Generous cone: anything within ~0.6 degrees of the view centre.
      const to = c.center.clone().sub(origin);
      const t = to.dot(dir);
      if (t <= 0 || t > bestT) continue;
      const miss = to.addScaledVector(dir, -t).length();
      if (miss > Math.max(1.5, t * 0.011)) continue;
      best = c;
      bestT = t;
    }
    if (!best) {
      this.note(b, 'Nothing spotted');
      return;
    }
    b.detected.set(best, { t: b.time, pos: best.center.clone(), reported: true });
    const what = best.kind === 'tank' ? 'Tank' : best.kind === 'aircraft' ? 'Aircraft' : best.kind === 'emplacement' ? 'Gun position' : 'Infantry';
    const brg = Math.round(compassHeadingDeg(dir.clone().setY(0).normalize()));
    b.say('You', `${what} spotted, bearing ${brg}, ${Math.round(bestT / 10) * 10} m.`);
  }

  private interactions(b: Battle, input: Input, s: Soldier): void {
    const opts: InteractOption[] = [];
    const heal: InteractOption[] = [];
    for (const c of b.crates) {
      const ours = c.faction === s.faction;
      opts.push({
        label: 'OPEN WEAPON CRATE', pos: c.center, range: 2.6, enabled: ours, reason: ours ? undefined : 'Enemy supply crate',
        run: () => { this.request = { kind: 'crate', crate: c }; },
      });
    }
    for (const t of b.tanks) {
      if (!t.alive || t.faction !== s.faction || t.playerControlled) continue;
      const range = Math.max(4, t.spec.length * 0.8);
      opts.push({ label: `ENTER ${t.spec.name.toUpperCase()}`, pos: t.center, range, enabled: true, run: () => { if (b.tryEnterVehicle(t)) this.reset(); } });
      if (s.repairKits > 0) {
        heal.push({
          label: `REPAIR ${t.spec.name.toUpperCase()}`, pos: t.center, range, enabled: true, action: 'heal',
          run: () => {
            if (s.busy > 0) return;
            if (!t.repair(0.5)) {
              this.note(b, 'Nothing to repair');
              return;
            }
            s.repairKits--;
            s.busy = 4;
            s.busyLabel = `Repairing ${t.spec.name}`;
          },
        });
      }
    }
    for (const v of b.vehicles) {
      if (!v.alive || v.faction !== s.faction) continue;
      const range = v.spec.length * 0.75 + 1.5;
      const moving = Math.abs(v.drive.speed) > 3;
      const seat = v.freeSeat(!v.hasDriver);
      const label = seat === v.driverSeat ? `DRIVE ${v.spec.name.toUpperCase()}` : `GET IN ${v.spec.name.toUpperCase()}`;
      opts.push({
        label, pos: v.center, range, enabled: !moving && seat >= 0, reason: moving ? 'Vehicle moving' : 'No free seat',
        run: () => { if (b.tryEnterVehicle(v)) this.reset(); },
      });
      const d = v.damage;
      if (s.repairKits > 0 && (d.engine < 1 || d.tyres.some((t) => t < 1) || d.fuelLeak > 0 || d.body < 1)) {
        heal.push({
          label: `REPAIR ${v.spec.name.toUpperCase()}`, pos: v.center, range, enabled: !d.onFire, reason: 'On fire', action: 'heal',
          run: () => {
            if (s.busy > 0 || !v.repair(0.6)) return;
            s.repairKits--;
            s.busy = 4;
            s.busyLabel = `Repairing ${v.spec.name}`;
          },
        });
      }
    }
    for (const a of b.aircraft) {
      if (!a.alive || a.faction !== s.faction || a.playerSeat >= 0 || !a.state.onGround) continue;
      const moving = a.state.vel.length() > 3;
      opts.push({
        label: `CLIMB INTO ${a.spec.name.toUpperCase()}`, pos: a.pos, range: a.spec.wingSpan * 0.6, enabled: !moving, reason: moving ? 'Aircraft moving' : undefined,
        run: () => { if (b.tryEnterVehicle(a)) this.reset(); },
      });
    }
    if (s.medKits > 0) {
      for (const o of b.soldiers) {
        if (o === s || !o.alive || o.faction !== s.faction || o.inVehicle) continue;
        if (o.injury.health >= o.injury.maxHealth) continue;
        heal.push({ label: `TREAT ${o.name.toUpperCase()} (${Math.round(o.injury.health)}%)`, pos: o.center, range: 2.5, enabled: true, action: 'heal', run: () => { s.treat(o); } });
      }
    }
    for (const g of b.groundItems) {
      if (g.taken || Math.abs(g.pos.x - s.pos.x) > 3 || Math.abs(g.pos.z - s.pos.z) > 3) continue;
      const why = cannotTake(s, g.stack);
      opts.push({
        label: `PICK UP ${g.name.toUpperCase()}`, pos: g.center, range: 2, enabled: !why, reason: why ?? undefined, priority: 1,
        run: () => {
          const r = b.pickUp(s, g);
          if (r) this.note(b, r);
          else safeSound(() => audio.click());
        },
      });
    }
    // The fallen, friend or foe: the weapon beside the body (own one left in its place) or the
    // ammunition in his pouches that fits what the player carries.
    for (const body of b.bodiesNear(s.pos, 3)) {
      if (body === s) continue;
      const weapons = body.lootWeapons();
      weapons.forEach((w) => {
        const dropped = w === body.droppedWeapon;
        if (s.weapons.some((o) => o.spec.id === w.spec.id)) return;
        const old = s.weapons.find((o) => isSidearm(o.spec) === isSidearm(w.spec));
        const why = cannotTake(s, { kind: 'weapon', id: w.spec.id, count: 1, full: 0 });
        const rounds = w.ammo + w.reserve;
        opts.push({
          label: `Take ${w.spec.name} (${rounds} rds)${old ? `, leave your ${old.spec.name}` : ''}`,
          // the dropped weapon where it lies; others are still on the body
          pos: dropped ? body.droppedWeaponPos() : body.pos.clone().setY(body.pos.y + 0.2),
          range: 2.2, enabled: !why, reason: why ?? undefined, priority: dropped ? 1.2 : 0.6,
          run: () => {
            const r = b.takeFromBody(s, body, w);
            if (r) this.note(b, r);
            else safeSound(() => audio.click());
          },
        });
      });
      const ammo = s.ammoFrom(body, false);
      if (ammo.rounds > 0 || ammo.onBody > 0) {
        opts.push({
          label: ammo.rounds > 0 ? `Take ammunition (${ammo.rounds} × ${findMunition(ammo.munition).name})` : 'Take ammunition',
          pos: body.pos.clone().setY(body.pos.y + 0.2), range: 2.2, enabled: ammo.rounds > 0, reason: 'Ammunition pouches full', priority: 1,
          run: () => {
            const r = b.takeFromBody(s, body, null);
            if (r) this.note(b, r);
            else safeSound(() => audio.click());
          },
        });
      }
    }
    // Polish cavalry horses: get up into the saddle (Polish soldiers only; the Germans had no riding horses here).
    for (const h of b.cavalry.horses) {
      if (!h.alive || h.rider || Math.abs(h.pos.x - s.pos.x) > 4 || Math.abs(h.pos.z - s.pos.z) > 4) continue;
      const ours = h.faction === s.faction;
      const moving = h.drive.speed > 1;
      opts.push({
        label: 'MOUNT HORSE', pos: h.center, range: 2.4, priority: 0.9,
        enabled: ours && !moving && s.busy <= 0, reason: !ours ? 'Polish cavalry horse' : moving ? 'Horse moving' : 'Busy',
        run: () => {
          if (b.mountHorse(h)) safeSound(() => audio.click());
        },
      });
    }
    // Heavy machine guns: walk up and man one (an AI gunner of your side makes room and feeds the belts).
    for (const g of b.emplaced) {
      if (Math.abs(g.pos.x - s.pos.x) > 4 || Math.abs(g.pos.z - s.pos.z) > 4) continue;
      const other = !!g.gunner && (g.gunner.faction !== s.faction || !b.soldierAI.has(g.gunner));
      opts.push({
        label: `MAN ${g.spec.name.toUpperCase()}`, pos: g.pivot(), range: 2.4, priority: 1.5,
        enabled: !g.destroyed && !g.remote && !other, reason: g.destroyed ? 'Gun destroyed' : 'Gun manned',
        run: () => {
          if (b.manEmplaced(g)) {
            this.reset();
            this.gunSight = false;
          }
        },
      });
    }
    const look = s.lookDir();
    this.interaction = pickInteraction(s.pos, look, opts);
    this.healOption = pickInteraction(s.pos, look, heal);
    if (this.interaction && this.interaction.enabled && input.wasPressed(key('interact'))) this.interaction.run();
    else if (this.healOption && this.healOption.enabled && input.wasPressed(key('heal'))) this.healOption.run();
  }

  /** Looking through the sight of the emplaced gun the player serves (right mouse). */
  gunSight = false;

  /**
   * Serving an emplaced machine gun: the mouse lays it within its arc (the mount follows at its own rate),
   * left mouse fires, right mouse looks through the sight, the wheel sets the sight's range, R changes the
   * belt, the camera key changes the barrel (MG 34) or refills the water jacket, F gets up and leaves.
   */
  private emplaced(dt: number, b: Battle, input: Input, g: EmplacedGun, s: Soldier): void {
    const spec = g.spec;
    this.gunSight = input.isDown('Mouse2');
    const sens = settings.sensitivity * 0.01 * (this.gunSight ? spec.sightFov / settings.fov : 1);
    g.setAim(g.wantYaw - input.mouseDX * sens, g.wantPitch - input.mouseDY * sens * (settings.invertY ? -1 : 1));
    const m = g.mech;
    g.trigger = input.isDown('Mouse0') && !m.working;
    if (input.wasPressed('Mouse0') && m.ammo === 0 && !m.working) {
      safeSound(() => audio.click());
      if (!g.reload()) this.note(b, 'No belts left');
    }
    if (input.wasPressed(key('reload')) && !g.reload()) this.note(b, m.working ? 'Busy' : m.belts <= 0 ? 'No belts left' : 'Belt full');
    if (input.wasPressed(key('camera')) && !g.service()) {
      this.note(b, m.working ? 'Busy' : spec.cooling === 'air' ? 'No spare barrel' : m.waterCans <= 0 ? 'No water left' : 'Jacket full');
    }
    if (input.wheel !== 0) g.sightRange = clamp(Math.round(g.sightRange / 100) * 100 - Math.sign(input.wheel) * 100, 100, spec.sightMaxRange);
    if (input.wasPressed(key('bandage')) && !s.startBandage()) this.note(b, s.bandages === 0 ? 'No bandages left' : 'Not bleeding');
    if (input.wasPressed(key('thirdPerson'))) this.thirdPerson = !this.thirdPerson;
    if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
    if (input.wasPressed(key('interact'))) {
      b.leaveEmplaced();
      this.gunSight = false;
      return;
    }
    // Camera: at the sight, or just behind and above it; the gun's vibration shakes it while firing.
    const yaw = g.worldYaw, pitch = g.aimPitch;
    const shake = m.sinceShot < 0.08 ? (this.gunSight ? 0.0012 : 0.003) : 0;
    const eye = g.sightEye();
    const back = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    if (this.thirdPerson) {
      this.camera.position.copy(eye).addScaledVector(back, 3.2).add(new Vector3(Math.cos(yaw) * 0.7, 1.1, -Math.sin(yaw) * 0.7));
      s.model.root.visible = true;
    } else {
      if (!this.gunSight) eye.addScaledVector(back, 0.32).setY(eye.y + 0.14);
      this.camera.position.copy(eye);
      s.model.root.visible = false;
    }
    this.camera.quaternion.setFromEuler(new Euler(pitch + (Math.random() - 0.5) * shake, yaw + (Math.random() - 0.5) * shake, 0, 'YXZ'));
    const targetFov = this.gunSight && !this.thirdPerson ? spec.sightFov : settings.fov;
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  /** Takes the pending UI request (crate screen, map). */
  takeRequest(): PlayerRequest | null {
    const r = this.request;
    this.request = null;
    return r;
  }

  // -------------------------------------------------------------------------------------------
  private wheeled(dt: number, b: Battle, input: Input): void {
    const v = b.playerVehicle!;
    const s = b.playerSoldier!;
    const driver = b.playerSeat === v.driverSeat;
    if (this.camOwner !== v) {
      this.camOwner = v;
      this.camYaw = v.yaw;
      this.camPitch = -0.15;
    }
    const sens = settings.sensitivity * 0.01;
    this.camYaw -= input.mouseDX * sens;
    this.camPitch = clamp(this.camPitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -70 * DEG, 50 * DEG);
    // The chase camera swings back behind the vehicle when the mouse is left alone.
    this.lookIdle = input.mouseDX !== 0 || input.mouseDY !== 0 ? 0 : this.lookIdle + dt;
    if (this.vehCam === 'chase' && this.lookIdle > 1.2 && Math.abs(v.drive.speed) > 2) {
      this.camYaw += wrapRad(v.yaw - this.camYaw) * Math.min(1, dt * 1.8);
      this.camPitch += (-0.15 - this.camPitch) * Math.min(1, dt * 1.5);
    }
    if (s.alive && v.alive) {
      if (driver) {
        const thr = input.axis(key('back'), key('forward'));
        // Pressing the throttle with the engine off cranks it.
        const pedal = v.spec.kind === 'bicycle';
        if (thr !== 0 && !pedal && !v.drive.engineOn && v.damage.engine > 0 && v.drive.fuel > 0) v.drive.engineOn = true;
        v.input.throttle = thr;
        v.input.steer = input.axis(key('right'), key('left'));
        v.input.brake = input.isDown(key('jump'));
        if (input.wasPressed(key('engine')) && !pedal) v.drive.engineOn = !v.drive.engineOn;
        if (!v.drive.engineOn && !pedal) this.interactHint = v.damage.engine <= 0 ? 'ENGINE WRECKED' : v.drive.fuel <= 0 ? 'OUT OF FUEL' : `[${keyName('forward')}] or [${keyName('engine')}] start engine`;
      }
      // Change seats with the number keys.
      for (let n = 0; n < v.seats.length && n < 6; n++) {
        if (n === b.playerSeat || !input.wasPressed(key(`slot${n + 1}` as Action))) continue;
        const o = v.seats[n];
        if (o === null || o === false) b.boardVehicle(v, n);
      }
      if (input.wasPressed(key('camera'))) this.vehCam = this.vehCam === 'chase' ? 'seat' : 'chase';
      if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
      if (input.wasPressed(key('interact'))) {
        if (b.tryExitVehicle()) {
          this.reset();
          return;
        }
        this.note(b, 'Too fast to get out');
      }
      if (Math.abs(v.drive.speed) < 3 && !this.interactHint) this.interactHint = `[${keyName('interact')}] Get out`;
    }
    v.showFigures(this.vehCam === 'chase');
    // Camera
    const look = new Quaternion().setFromEuler(new Euler(this.camPitch, this.camYaw, 0, 'YXZ'));
    if (this.vehCam === 'chase') {
      const pivot = v.pos.clone().add(new Vector3(0, v.spec.height * 0.7, 0));
      const dist = 4 + v.spec.length;
      this.camera.position.copy(pivot).add(new Vector3(0, 0, dist).applyQuaternion(look)).add(new Vector3(0, 1.0, 0));
      const g = b.world.col.heightAt(this.camera.position.x, this.camera.position.z) + 0.6;
      if (this.camera.position.y < g) this.camera.position.y = g;
      this.camera.quaternion.copy(look);
    } else {
      const eye = v.seatWorld(b.playerSeat).add(new Vector3(0, 0.72, 0).applyQuaternion(v.quat));
      this.camera.position.copy(eye);
      const rel = clamp(wrapRad(this.camYaw - v.yaw), -2.4, 2.4);
      this.camYaw = v.yaw + rel;
      this.camera.quaternion.copy(v.quat).multiply(new Quaternion().setFromEuler(new Euler(this.camPitch, rel, 0, 'YXZ')));
    }
    this.camera.fov = lerp(this.camera.fov, settings.fov, Math.min(1, dt * 8));
    this.camera.updateProjectionMatrix();
  }

  // -------------------------------------------------------------------------------------------
  private aimPointFromCamera(b: Battle, ignore: unknown): Vector3 {
    return this.aimPointAlong(b, ignore, this.camera.position, this.camera.getWorldDirection(new Vector3()));
  }

  private aimPointAlong(b: Battle, ignore: unknown, from: Vector3, direction: Vector3, hitDist?: { d: number }): Vector3 {
    const origin = from.clone();
    const dir = direction.clone().normalize();
    let best = 1500;
    const hit = b.world.col.raycast(origin, dir, best);
    if (hit) best = hit.distance;
    for (const c of b.combatants()) {
      if (c === ignore || !c.alive) continue;
      const h = c.raycast(origin, dir, best);
      if (h && h.t < best) best = h.t;
    }
    if (hitDist) hitDist.d = best < 1500 ? best : 0;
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
      t.throttle = input.axis(key('back'), key('forward'));
      t.steer = input.axis(key('left'), key('right'));
      if (t.drive.speed < -0.2) t.steer = -t.steer; // reverse steering like a car
      if (input.wasPressed('Mouse0')) t.fireMain(b);
      t.mgTrigger = input.isDown(key('mg'));
      if (input.wasPressed(key('slot1'))) t.selectAmmo(0);
      if (input.wasPressed(key('slot2'))) t.selectAmmo(1);
      if (input.wasPressed(key('camera'))) {
        const order: TankCam[] = ['third', 'gunner', 'driver', 'commander'];
        this.tankCam = order[(order.indexOf(this.tankCam) + 1) % order.length];
      }
      if (input.wasPressed(key('interact')) && b.tryExitVehicle()) {
        this.reset();
        return;
      }
      if (Math.abs(t.drive.speed) < 2) this.interactHint = `[${keyName('interact')}] Dismount`;
      if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
    } else {
      t.throttle = 0;
      t.mgTrigger = false;
    }
    this.sightZoom = input.isDown('Mouse2');
    const cam = this.sightZoom ? 'gunner' : this.tankCam;
    const sight = sightFor(t.spec.id, t.faction === Faction.Germany ? 'de' : t.spec.nation === 'US' ? 'us' : 'pl');
    this.sight = sight;
    // Range drum: the wheel sets the sight range in 100 m steps (the gun superelevates for it).
    if (input.wheel !== 0 && !t.autoRange) {
      const max = Math.max(sight.gunMaxM, sight.mgMaxM);
      this.setRange = clamp(this.setRange + (input.wheel < 0 ? 100 : -100), 0, max);
    }
    const pivot = t.turretPivot();
    const look = new Quaternion().setFromEuler(new Euler(this.camPitch, this.camYaw, 0, 'YXZ'));
    const lookDir = new Vector3(0, 0, -1).applyQuaternion(look);
    const mgOnly = !t.spec.gunName;
    let fov = settings.fov;
    this.sighting = cam === 'gunner' && t.alive;
    if (this.sighting) {
      // The telescope sits in the mantlet beside the gun and moves with it: the view follows the gun as the turret
      // traverses, its line of sight is the bore minus the superelevation set for the range.
      const { pos: muzzle, dir: bore } = t.muzzle();
      const gq = t.gun.getWorldQuaternion(new Quaternion());
      const left = new Vector3(-1, 0, 0).applyQuaternion(gq);
      const up = new Vector3(0, 1, 0).applyQuaternion(gq);
      const eye = muzzle.clone().addScaledVector(bore, -t.spec.barrelLength).addScaledVector(left, mgOnly ? 0.12 : 0.24).addScaledVector(up, 0.05);
      const sup = t.autoRange ? this.zero(t, mgOnly, t.aimPoint.distanceTo(pivot)) : this.zero(t, mgOnly, this.setRange);
      this.camera.position.copy(eye);
      this.camera.quaternion.copy(gq).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -sup));
      // Own hull and turret would fill the view from inside the mantlet.
      if (this.hiddenTank !== t) {
        this.showOwnTank();
        this.hiddenTank = t;
      }
      t.model.visible = false;
      // Same projection as a narrow fov, but a camera zoom also keeps level-of-detail models at full detail.
      fov = settings.fov;
      const want = sightVerticalFov(sight);
      this.camera.fov = fov;
      this.camera.zoom = Math.tan((fov / 2) * DEG) / Math.tan((want / 2) * DEG);
    } else {
      // From the driver's visor and the commander's hatch the detailed hull and turret would fill the view (the eye
      // is inside or right against them): the own tank is hidden there as in the sight, and shown again outside.
      if ((cam === 'driver' || cam === 'commander') && t.alive) {
        if (this.hiddenTank !== t) {
          this.showOwnTank();
          this.hiddenTank = t;
        }
        t.model.visible = false;
      } else this.showOwnTank();
      if (cam === 'third') {
        const dist = 7 + t.spec.length;
        const back = new Vector3(0, 0, dist).applyQuaternion(look);
        this.camera.position.copy(pivot).add(back).add(new Vector3(0, 1.5, 0));
        const g = b.world.col.heightAt(this.camera.position.x, this.camera.position.z) + 0.8;
        if (this.camera.position.y < g) this.camera.position.y = g;
        // Pulled in in front of a wall, a building, a tree trunk or a tree crown between the tank and the camera (else
        // the view is a wall or the dark inside of a crown). The ray starts above the turret, clear of the own tank.
        const from = pivot.clone().add(new Vector3(0, 1.5, 0));
        const to = this.camera.position.clone().sub(from);
        const len = to.length();
        if (len > 0.5) {
          to.divideScalar(len);
          let free = len;
          const hit = b.world.col.raycast(from, to, len);
          if (hit) free = Math.min(free, hit.distance);
          const crown = b.world.vegetation?.crownHit(from, this.camera.position);
          if (crown !== null && crown !== undefined) free = Math.min(free, crown * len);
          if (free < len) this.camera.position.copy(from).addScaledVector(to, Math.max(1.5, free - 0.4));
        }
        this.camera.quaternion.copy(look);
      } else if (cam === 'gunner') {
        // Knocked-out tank: look out from the turret.
        this.camera.position.copy(pivot).add(new Vector3(0, 0.6, 0));
        this.camera.quaternion.copy(look);
      } else if (cam === 'driver') {
        // Behind the driver's visor: the front of the fighting compartment, at his side of the hull, eye a little
        // below the hull roof, pitched and rolled with the hull.
        const seat = DRIVER_SEAT[t.spec.id] ?? DRIVER_SEAT.default;
        const roof = t.spec.gunName === null && t.spec.turretArcDeg ? t.spec.height : t.spec.height - t.spec.turret[2];
        const local = new Vector3(seat.side * t.spec.width, roof - seat.below, -(t.spec.length / 2 - seat.back));
        this.camera.position.copy(local.applyEuler(new Euler(t.pitch, t.yaw, t.roll, 'YXZ'))).add(t.pos);
        const hullYaw = t.yaw;
        this.camera.quaternion.setFromEuler(new Euler(t.pitch + clamp(this.camPitch, -0.2, 0.2), hullYaw + clamp(wrapRad(this.camYaw - hullYaw), -0.5, 0.5), 0, 'YXZ'));
        fov = 60;
      } else {
        // Commander standing in the open hatch: head and shoulders out above the turret roof (the TKS has no
        // turret: above the superstructure on his side).
        const hatch = new Vector3(0, 0, t.spec.turret[1] * 0.15).applyEuler(new Euler(0, t.yaw + t.turretYaw, 0, 'YXZ'));
        this.camera.position.set(pivot.x + hatch.x, t.pos.y + t.spec.height + 0.45, pivot.z + hatch.z);
        this.camera.quaternion.copy(look);
      }
      this.camera.fov = lerp(this.camera.fov, fov, Math.min(1, dt * 10));
    }
    this.camera.updateProjectionMatrix();
    // The gun lays toward whatever the player points at (except from the driver's seat).
    if (cam !== 'driver') {
      // Through the sight the wanted direction is taken from the turret pivot: the eye moves with the gun, and a ray
      // from it would chase its own depression into the ground in front.
      const aim = this.sighting
        ? this.aimPointAlong(b, t, pivot, lookDir)
        : this.aimPointFromCamera(b, t);
      this.intentPoint.copy(aim);
      this.aimRange = aim.distanceTo(pivot);
      // Without automatic ranging the gun takes the superelevation set on the sight's drum.
      if (!t.autoRange) {
        const sup = this.zero(t, mgOnly, this.setRange);
        const to = aim.clone().sub(pivot);
        const axis = to.clone().cross(new Vector3(0, 1, 0));
        if (axis.lengthSq() > 1e-8) aim.copy(pivot).add(to.applyAxisAngle(axis.normalize(), sup));
      }
      t.aimPoint.copy(aim);
      t.hasAim = true;
    }
    if (this.sighting) {
      const hit = { d: 0 };
      const fwd = this.camera.getWorldDirection(new Vector3());
      this.aimPointAlong(b, t, this.camera.position, fwd, hit);
      this.reticleRange = hit.d;
      // Laid when the aiming mark is on the wanted point (allowing for the sight's offset from the bore at short range).
      const to = this.intentPoint.clone().sub(this.camera.position);
      const tol = Math.max(0.6 * DEG, Math.atan2(0.45, Math.max(1, to.length())));
      this.gunLaid = to.normalize().dot(fwd) > Math.cos(tol);
    } else {
      this.reticleRange = this.aimRange;
      this.gunLaid = true;
    }
  }

  // -------------------------------------------------------------------------------------------
  private aircraft(dt: number, b: Battle, input: Input): void {
    const a = b.playerAircraft!;
    const s = a.state;
    const freeLook = input.isDown('Mouse2') || this.airCam === 'free';
    const sens = settings.sensitivity * 0.01;
    if (input.wasPressed(key('camera'))) {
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
      c.pitch = clamp(input.axis(key('forward'), key('back')) + this.stickY, -1, 1);
      c.roll = clamp(input.axis(key('left'), key('right')) + this.stickX, -1, 1);
      c.yaw = input.axis(key('yawLeft'), key('yawRight'));
      if (input.isDown(key('throttleUp'))) c.throttle = Math.min(1, c.throttle + dt * 0.5);
      if (input.isDown(key('throttleDown'))) c.throttle = Math.max(0, c.throttle - dt * 0.5);
      c.brakes = input.isDown(key('brakes')) ? 1 : 0;
      if (input.wasPressed(key('gear')) && a.spec.retractableGear) c.gearDown = !c.gearDown;
      if (input.wasPressed(key('flaps')) && a.spec.flaps) c.flaps = ((c.flaps + 1) % 3) as 0 | 1 | 2;
      if (input.wasPressed(key('diveBrakes'))) c.diveBrakes = !c.diveBrakes;
      if (input.wasPressed(key('engine'))) c.engineOn = !c.engineOn;
      a.triggerGuns = input.isDown('Mouse0') || input.isDown(key('mg'));
      if (input.wasPressed(key('bomb'))) a.dropBomb(b);
      if (s.onGround && s.vel.length() < 2) this.interactHint = `[${keyName('interact')}] Climb out`;
      if (input.wasPressed(key('map'))) this.request = { kind: 'map' };
      if (input.wasPressed(key('interact')) && b.tryExitVehicle()) {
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
        safeSound(() => audio.shot('mg', origin, { own: true }));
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
