// The ships off an assault beach (Omaha, 6 June 1944): the attack transports anchored offshore that lower their LCVPs
// from the davits (the LandingDirector takes a davit for every boat of the later waves), the battleships and destroyers
// firing on the bluffs (muzzle flashes, the shells' flight, the bursts on the strongpoints). Models from
// tools/blender/ships.py (public/models/boats/apa|battleship|destroyer.glb); plain grey stand-ins while they load.
// The ships are scenery on every machine; only the host fires their guns (the bursts are synced as explosions).
//
// The distances are compressed: on 6 June the transports anchored in the transport area some 11-12 miles out and the
// LCVPs took up to three hours to run in; Texas and Arkansas fired from 4-6 miles. Here the transports lie about
// 0.8-1 km beyond the low-water line, the battleships 1.5 km, and the boats cover the open water at a compressed speed.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { audio } from '../core/audio';
import { Faction } from '../sim/ballistics';
import { boatScene } from '../world/models';
import type { Battle } from './battle';
import type { FleetDef } from './scenarios';

type ShipKind = 'apa' | 'battleship' | 'destroyer';

interface Davit {
  local: Vector3;
  hang: Object3D | null;
  /** The boat of this davit is away until then (b.time). */
  freeAt: number;
}

/** Seconds before a davit has a boat again (the LCVP came back, or the next one swung out). */
const DAVIT_TURN_S = 150;

/**
 * Seconds of the battle before the gunfire is observed: on 6 June the destroyers closed in and fired on what they
 * could see of the German guns only from about 08:00, with the shore fire-control parties mostly lost; before that
 * the salvoes fell wide on the bluffs.
 */
const EARLY_S = 600;

class Ship {
  readonly root = new Group();
  readonly davits: Davit[] = [];
  /** Muzzles of the guns (local). */
  readonly guns: Vector3[] = [];
  private readonly lod0: Object3D[] = [];
  private readonly lod1: Object3D[] = [];
  nextFire = 0;
  target: 'bluffs' | 'draw' = 'bluffs';

  constructor(readonly kind: ShipKind, readonly name: string, x: number, z: number, yaw: number, wl: number) {
    const scene = boatScene(kind);
    if (scene) {
      scene.traverse((o) => {
        const n = o.name;
        if (n.startsWith('DAVIT_')) this.davits.push({ local: o.position.clone(), hang: scene.getObjectByName(n.replace('DAVIT_', 'HANG_')) ?? null, freeAt: 0 });
        else if (n.startsWith('GUN_')) this.guns.push(o.position.clone());
        else if ((o as Mesh).isMesh) {
          if (n.startsWith('ship_lod1')) this.lod1.push(o);
          else if (n.startsWith('ship_')) this.lod0.push(o);
          o.castShadow = false;
        }
      });
      for (const o of this.lod1) o.visible = false;
      this.root.add(scene);
    } else {
      // stand-in: a grey hull and a deckhouse
      const L = kind === 'battleship' ? 174 : kind === 'apa' ? 149 : 106, B = kind === 'battleship' ? 32 : kind === 'apa' ? 21 : 11;
      const m = new MeshStandardMaterial({ color: 0x5c6168, roughness: 0.8 });
      const hull = new Mesh(new BoxGeometry(B, 10, L), m);
      hull.position.y = 2;
      const house = new Mesh(new BoxGeometry(B * 0.7, 8, L * 0.25), m);
      house.position.y = 11;
      this.root.add(hull, house);
      this.guns.push(new Vector3(0, 10, -L * 0.35), new Vector3(0, 10, L * 0.35));
      if (kind === 'apa') for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) this.davits.push({ local: new Vector3(sd * (B / 2 + 2), 9.7, -19 + i * 9), hang: null, freeAt: 0 });
    }
    this.root.position.set(x, wl, z);
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);
  }

  toWorld(local: Vector3, out = new Vector3()): Vector3 {
    return out.copy(local).applyMatrix4(this.root.matrixWorld);
  }

  setViewDistance(d: number): void {
    const far = d > 1200 && this.lod1.length > 0;
    for (const o of this.lod0) o.visible = !far;
    for (const o of this.lod1) o.visible = far;
    for (const dv of this.davits) if (dv.hang) dv.hang.visible = dv.hang.userData.away !== true && d < 2500;
  }
}

export class Fleet {
  readonly ships: Ship[] = [];
  private lodT = 0;

  constructor(private readonly b: Battle, def: FleetDef) {
    const wl = b.world.terrain.waterLevel;
    for (const t of def.transports) this.ships.push(new Ship('apa', t.name, t.x, t.z, t.yaw, wl));
    for (const w of def.warships) {
      const s = new Ship(w.kind, w.name, w.x, w.z, w.yaw, wl);
      s.target = w.target;
      s.nextFire = (w.kind === 'battleship' ? 6 : 3) + b.rng.range(0, 8);
      this.ships.push(s);
    }
    for (const s of this.ships) b.world.scene.add(s.root);
  }

  get transports(): Ship[] {
    return this.ships.filter((s) => s.kind === 'apa');
  }

  /**
   * A davit with a boat in it on the transport nearest `nearX` that has one: where the boat hangs (world, keel) and the
   * ship's heading. The hanging boat is hidden (the real one is lowered in its place) until the davit turns round.
   */
  takeDavit(nearX: number): { pos: Vector3; yaw: number } | null {
    const list = [...this.transports].sort((a, c) => Math.abs(a.root.position.x - nearX) - Math.abs(c.root.position.x - nearX));
    for (const s of list) {
      const free = s.davits.filter((d) => d.freeAt <= this.b.time);
      if (!free.length) continue;
      const d = free[Math.floor(this.b.rng.next() * free.length)];
      d.freeAt = this.b.time + DAVIT_TURN_S;
      if (d.hang) {
        d.hang.userData.away = true;
        d.hang.visible = false;
      }
      return { pos: s.toWorld(d.local), yaw: s.root.rotation.y };
    }
    return null;
  }

  /** A transport's position (for the boats going back to it). */
  nearestTransport(x: number): Vector3 | null {
    let best: Ship | null = null;
    for (const s of this.transports) if (!best || Math.abs(s.root.position.x - x) < Math.abs(best.root.position.x - x)) best = s;
    return best ? best.root.position.clone() : null;
  }

  update(dt: number): void {
    const b = this.b;
    this.lodT -= dt;
    if (this.lodT <= 0) {
      this.lodT = 0.5;
      const cam = audio.listenerPos;
      for (const s of this.ships) {
        s.setViewDistance(Math.hypot(s.root.position.x - cam.x, s.root.position.z - cam.z));
        for (const d of s.davits) if (d.hang && d.hang.userData.away && d.freeAt <= b.time) d.hang.userData.away = false;
      }
    }
    if (b.netClient || b.mission.result) return;
    for (const s of this.ships) {
      if (s.kind === 'apa' || b.time < s.nextFire) continue;
      const bb = s.kind === 'battleship';
      // the first hour the ships fired largely blind (smoke, no fire-control parties ashore yet): slower and wide
      const early = b.time < EARLY_S ? 1.6 : 1;
      s.nextFire = b.time + (bb ? b.rng.range(8, 15) : b.rng.range(4, 9)) * early;
      this.fire(s, bb);
    }
  }

  /**
   * One gun (a battleship's turret, a destroyer's 5-inch mount) fires on the bluffs: at a German position (a man or a
   * gun) well clear of the Americans, or the ground above the current objective; the shell lands after its flight.
   */
  private fire(s: Ship, big: boolean): void {
    const b = this.b;
    const tgt = this.pickTarget(s.target === 'draw' ? 'draw' : null);
    if (!tgt) return;
    const g = s.guns.length ? s.guns[Math.floor(b.rng.next() * s.guns.length)] : new Vector3(0, 10, 0);
    const from = s.toWorld(g);
    const dir = new Vector3(tgt.x - from.x, 0, tgt.z - from.z).normalize();
    b.effects.muzzleFlash(from, dir, big ? 70 : 28, true);
    b.effects.muzzleFlash(from.clone().addScaledVector(dir, big ? 12 : 5), dir, big ? 40 : 16);
    audio.shot('tankGun', from);
    const spread = (big ? 28 : 14) * (b.time < EARLY_S ? 2.6 : 1);
    const a = b.rng.range(0, Math.PI * 2), r = Math.sqrt(b.rng.next()) * spread;
    const x = tgt.x + Math.cos(a) * r, z = tgt.z + Math.sin(a) * r * 1.6;
    const flight = Math.hypot(x - from.x, z - from.z) / 760 + 0.5;
    b.later(flight, () => {
      if (b.mission.result) return;
      // the Americans may have got up there meanwhile: the gunfire was lifted ahead of them
      for (const o of b.soldiers) if (o.alive && o.faction === Faction.Poland && Math.hypot(o.pos.x - x, o.pos.z - z) < 22) return;
      const p = new Vector3(x, b.world.col.heightAt(x, z) + 0.3, z);
      b.explode(p, big ? 24 : 3.6, null, { walls: true });
    });
  }

  private pickTarget(only: 'draw' | null): { x: number; z: number } | null {
    const b = this.b;
    const us = b.soldiers.filter((o) => o.alive && o.faction === Faction.Poland && !o.boat);
    const clear = (x: number, z: number): boolean => us.every((o) => Math.hypot(o.pos.x - x, o.pos.z - z) > 45);
    const zone = b.mission.activeCapture?.zone?.def;
    const cands: { x: number; z: number }[] = [];
    for (const g of b.emplaced) if (!g.destroyed && g.spec.side === Faction.Germany) cands.push({ x: g.pos.x, z: g.pos.z });
    for (const o of b.soldiers) if (o.alive && o.faction === Faction.Germany && cands.length < 60) cands.push({ x: o.pos.x, z: o.pos.z });
    for (let i = 0; i < 6; i++) {
      const c = cands.length ? cands[Math.floor(b.rng.next() * cands.length)] : null;
      if (!c) break;
      if (only === 'draw' && zone && Math.hypot(c.x - zone.x, c.z - zone.z) > 220) continue;
      if (clear(c.x, c.z)) return c;
    }
    if (zone) {
      const x = zone.x + b.rng.range(-80, 80), z = zone.z + b.rng.range(30, 90);
      if (clear(x, z)) return { x, z };
    }
    return null;
  }
}
