// 3D preview stage for the menus: a barracks room, an aircraft hangar or a vehicle garage, with the
// player's soldier, aircraft or tank in it. The models are the same classes the battle uses, built
// with the same customisation, so what you see here is what you get in the field. Drag to rotate,
// wheel to zoom.
import {
  AmbientLight, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, Object3D,
  PerspectiveCamera, PlaneGeometry, PointLight, Scene, Vector3,
} from 'three';
import { clamp } from '../core/math';
import { customization } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { findTank } from '../sim/armor';
import { findAircraft } from '../sim/flight';
import { crateOptions, findWeapon, InfantryClass } from '../sim/infantry';
import { Aircraft } from '../entities/aircraft';
import { Soldier } from '../entities/soldier';
import { Tank } from '../entities/tank';
import { mat, PALETTE } from '../world/assets';

export type StageKind = 'barracks' | 'hangar' | 'garage';

const box = (parent: Object3D, w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number, ry = 0): Mesh => {
  const mesh = new Mesh(new BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

export class PreviewStage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(38, 1, 0.1, 400);
  kind: StageKind | null = null;
  private room = new Group();
  private subject: Object3D | null = null;
  private soldier: Soldier | null = null;
  yaw = 0.5;
  pitch = 0.12;
  dist = 4.2;
  private minDist = 2;
  private maxDist = 8;
  private readonly target = new Vector3(0, 1, 0);
  /** Shift of the subject to the right of the screen (main menu), as a fraction of the distance. */
  shift = 0;
  exposure = 0.75;
  private t = 0;
  private autoSpin = true;
  private readonly off: (() => void)[] = [];

  constructor() {
    this.scene.add(this.room);
  }

  // ------------------------------------------------------------------------------------------
  // Rooms
  // ------------------------------------------------------------------------------------------
  setStage(kind: StageKind): void {
    if (this.kind === kind) return;
    this.kind = kind;
    this.scene.remove(this.room);
    this.room = new Group();
    this.scene.add(this.room);
    const r = this.room;
    if (kind === 'barracks') this.barracks(r);
    else if (kind === 'hangar') this.hangar(r);
    else this.garage(r);
  }

  private lights(r: Group, sky: number, ground: number, sun: number, sunPos: [number, number, number], intensity: number): void {
    r.add(new HemisphereLight(sky, ground, 1.1));
    r.add(new AmbientLight(0xffffff, 0.25));
    const d = new DirectionalLight(sun, intensity);
    d.position.set(...sunPos);
    d.castShadow = true;
    d.shadow.mapSize.set(2048, 2048);
    const c = d.shadow.camera;
    c.left = c.bottom = -14;
    c.right = c.top = 14;
    c.near = 1;
    c.far = 80;
    r.add(d);
  }

  private barracks(r: Group): void {
    this.scene.background = new Color(0x15130f);
    const plank = mat(0x6b5236, { roughness: 0.85 });
    const wall = mat(0x8a7558, { roughness: 0.9 });
    const dark = mat(0x3a2e22);
    box(r, 16, 0.1, 12, plank, 0, -0.05, 0);
    box(r, 16, 4, 0.2, wall, 0, 2, -4.5);
    box(r, 0.2, 4, 12, wall, -6, 2, 0);
    box(r, 0.2, 4, 12, wall, 6, 2, 0);
    for (let x = -7.5; x < 8; x += 1.2) box(r, 0.04, 4, 0.05, dark, x, 2, -4.38);
    // Window with daylight
    const win = new Mesh(new PlaneGeometry(1.8, 1.3), new MeshStandardMaterial({ color: 0xf3e6c8, emissive: 0xf3e6c8, emissiveIntensity: 0.9 }));
    win.position.set(2.6, 2.3, -4.38);
    r.add(win);
    // Bunks, rifle rack, table, lockers
    for (const x of [-4.4, 4.4]) {
      for (const y of [0.45, 1.45]) box(r, 2.1, 0.12, 0.95, mat(0x5a4a34), x, y, -3.2);
      for (const y of [0.45, 1.45]) box(r, 1.95, 0.1, 0.85, mat(0x6f6a55), x, y + 0.11, -3.2);
      for (const dx of [-1, 1]) for (const dz of [-0.45, 0.45]) box(r, 0.07, 1.9, 0.07, dark, x + dx, 0.95, -3.2 + dz);
    }
    box(r, 2.4, 0.08, 0.3, dark, -1.6, 1.5, -4.28);
    for (let i = 0; i < 6; i++) {
      const rifle = box(r, 0.05, 1.2, 0.06, mat(PALETTE.wood), -2.6 + i * 0.4, 0.95, -4.25);
      rifle.rotation.z = 0.06;
    }
    box(r, 1.6, 0.08, 0.9, plank, 2.8, 0.8, -1.8);
    for (const dx of [-0.7, 0.7]) for (const dz of [-0.35, 0.35]) box(r, 0.06, 0.8, 0.06, dark, 2.8 + dx, 0.4, -1.8 + dz);
    box(r, 0.7, 0.35, 0.45, mat(0x4f4a36), 2.5, 1.02, -1.8);
    const lamp = new PointLight(0xffc27a, 18, 12, 1.6);
    lamp.position.set(0, 3.3, -0.5);
    r.add(lamp);
    const bulb = new Mesh(new CylinderGeometry(0.12, 0.18, 0.15, 10), new MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc27a, emissiveIntensity: 2 }));
    bulb.position.set(0, 3.5, -0.5);
    r.add(bulb);
    this.lights(r, 0xd8c8a8, 0x3a2e22, 0xffe2b8, [5, 8, 6], 1.6);
    this.exposure = 0.8;
  }

  private hangar(r: Group): void {
    this.scene.background = new Color(0xb9c4cc);
    const conc = mat(0x8e8b82, { roughness: 0.95 });
    const roof = mat(0x5f5d55, { roughness: 0.9, side: 2 });
    box(r, 60, 0.1, 50, conc, 0, -0.05, -5);
    // Arched roof (half cylinder) open toward the camera side
    const arch = new Mesh(new CylinderGeometry(15, 15, 34, 24, 1, true, -Math.PI / 2, Math.PI), roof);
    arch.rotation.x = Math.PI / 2;
    arch.rotation.z = Math.PI / 2;
    arch.position.set(0, 0, -6);
    arch.receiveShadow = true;
    r.add(arch);
    box(r, 30, 15, 0.3, mat(0x6c6a60), 0, 7.5, -23);
    // Tools, drums, a ladder
    for (let i = 0; i < 3; i++) box(r, 0.6, 0.9, 0.6, mat(0x4d5a3c), -9 + i * 0.75, 0.45, -8);
    box(r, 1.4, 0.9, 0.6, mat(0x7a2e24), 8, 0.45, -9);
    box(r, 0.1, 3, 0.6, mat(PALETTE.wood), 6.5, 1.5, -7).rotation.z = 0.25;
    this.lights(r, 0xdfe8f0, 0x6b665c, 0xfff2dc, [14, 18, 16], 2.2);
    this.exposure = 0.62;
  }

  private garage(r: Group): void {
    this.scene.background = new Color(0x1a1916);
    const conc = mat(0x7d7a72, { roughness: 0.95 });
    const brick = mat(PALETTE.brick, { roughness: 0.95 });
    box(r, 30, 0.1, 24, conc, 0, -0.05, 0);
    box(r, 30, 7, 0.4, brick, 0, 3.5, -8);
    box(r, 0.4, 7, 24, brick, -12, 3.5, 0);
    box(r, 0.4, 7, 24, brick, 12, 3.5, 0);
    box(r, 3, 0.9, 0.8, mat(0x4a3a2a), -8, 0.45, -6.8);
    for (let i = 0; i < 4; i++) box(r, 0.6, 0.9, 0.6, mat(0x3e4a35), 7 + (i % 2) * 0.7, 0.45, -6.5 - Math.floor(i / 2) * 0.7);
    for (let i = 0; i < 3; i++) {
      const tyre = new Mesh(new CylinderGeometry(0.45, 0.45, 0.25, 14), mat(0x1c1c1a));
      tyre.position.set(-10, 0.13 + i * 0.26, -5);
      r.add(tyre);
    }
    const lamp = new PointLight(0xffd59a, 40, 22, 1.4);
    lamp.position.set(0, 6, 0);
    r.add(lamp);
    this.lights(r, 0xc8c0b0, 0x3a3630, 0xfff0d8, [8, 14, 10], 1.8);
    this.exposure = 0.75;
  }

  // ------------------------------------------------------------------------------------------
  // Subjects
  // ------------------------------------------------------------------------------------------
  private setSubject(o: Object3D, target: Vector3, dist: number, min: number, max: number): void {
    if (this.subject) this.scene.remove(this.subject);
    this.subject = o;
    this.scene.add(o);
    this.target.copy(target);
    this.dist = dist;
    this.minDist = min;
    this.maxDist = max;
    o.traverse((c) => {
      c.castShadow = true;
      c.frustumCulled = false;
    });
  }

  showSoldier(faction: Faction, cls: InfantryClass): void {
    this.setStage('barracks');
    const look = structuredClone(customization.soldier[faction]);
    const s = new Soldier(faction, cls, 'preview', look);
    const pref = customization.weapons?.[`${faction}:${cls}`];
    if (pref && crateOptions(faction, cls).primary.includes(pref)) s.equip({ ...s.currentEquipment(), primary: pref, ammo: findWeapon(pref).munition });
    s.spawnAt(0, 0, 0, Math.PI);
    s.model.restPose();
    this.soldier = s;
    this.setSubject(s.model.root, new Vector3(0, 0.95, 0), 4.6, 1.6, 7);
  }

  showAircraft(id: string, faction: Faction): void {
    this.setStage('hangar');
    const spec = findAircraft(id);
    const a = new Aircraft(spec, faction, customization.aircraftPaint[id] ?? 0);
    a.placeOnGround(new Vector3(0, 0, 0), 200);
    const lo = customization.aircraftLoadout?.[id];
    if (lo) a.applyLoadout(lo.fuel, lo.bombs);
    this.soldier = null;
    const span = spec.wingSpan;
    this.setSubject(a.model, new Vector3(0, 1.4, 0), span * 1.15 + 4, span * 0.5 + 2, span * 2 + 8);
  }

  showTank(id: string, faction: Faction): void {
    this.setStage('garage');
    const spec = findTank(id);
    const t = new Tank(spec, faction, customization.tankCamo[id] ?? 0);
    t.place(0, 0, 2.6, { world: { col: { heightAt: () => 0 } } });
    this.soldier = null;
    this.setSubject(t.model, new Vector3(0, spec.height * 0.5, 0), spec.length * 1.5 + 3, spec.length * 0.8 + 1.5, spec.length * 3 + 6);
  }

  // ------------------------------------------------------------------------------------------
  // Camera and input
  // ------------------------------------------------------------------------------------------
  /** Drag to rotate, wheel to zoom, on the given element. */
  attach(el: HTMLElement): void {
    this.detach();
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent): void => {
      drag = { x: e.clientX, y: e.clientY };
      this.autoSpin = false;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (!drag) return;
      this.yaw -= (e.clientX - drag.x) * 0.008;
      this.pitch = clamp(this.pitch + (e.clientY - drag.y) * 0.005, -0.1, 0.9);
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = (): void => {
      drag = null;
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      this.dist = clamp(this.dist * (e.deltaY > 0 ? 1.1 : 1 / 1.1), this.minDist, this.maxDist);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this.off.push(() => el.removeEventListener('pointerdown', down), () => el.removeEventListener('pointermove', move),
      () => el.removeEventListener('pointerup', up), () => el.removeEventListener('wheel', wheel));
  }

  detach(): void {
    for (const f of this.off.splice(0)) f();
    this.autoSpin = true;
  }

  update(dt: number, aspect: number): void {
    this.t += dt;
    if (this.autoSpin) this.yaw += dt * 0.12;
    // Idle breathing for the soldier
    if (this.soldier) {
      // Idle breathing and the hands on the weapon (rigged soldier: idle clip plus IK).
      this.soldier.model.animate(dt, 0, 'stand', -0.3, true, 0, false);
    }
    const cp = Math.cos(this.pitch);
    const dir = new Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const look = this.target.clone().addScaledVector(right, -this.shift * this.dist);
    this.camera.position.copy(look).addScaledVector(dir, this.dist);
    if (this.camera.position.y < 0.3) this.camera.position.y = 0.3;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(look);
  }
}
