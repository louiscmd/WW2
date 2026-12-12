// Hand grenades: thrown with the thrower's momentum, bounce off terrain and walls, roll to a stop,
// and detonate when the fuse burns down. Defensive (fragmentation) grenades are dangerous at a much
// greater radius than offensive blast grenades.
//
// Anti-tank bundles (geballte Ladung, wiązka granatów; see sim/atGrenade.ts) are heavy and barely
// bounce. One that lands on a tank stays on the deck and rides along with it; one that hits the side
// drops beside the hull. When it goes off, the tank's armour is checked against the charge at the
// point where it lies (deck, belly, side, rear, under a track).
import { CylinderGeometry, Group, Mesh, Object3D, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GrenadeSpec } from '../sim/infantry';
import { applyChargeToTank, applyHandGrenadeToTank, isAntiTankGrenade, type AntiTankGrenadeSpec } from '../sim/atGrenade';
import { mat } from '../world/assets';
import { AntiTankGrenadiers } from '../ai/atGrenadeAI';
import type { BattleContext, Combatant } from './types';
import type { Tank } from './tank';

interface Live {
  spec: GrenadeSpec;
  pos: Vector3;
  vel: Vector3;
  fuse: number;
  source: Combatant;
  mesh: Group;
  rest: boolean;
  /** Anti-tank bundle lying on a tank's deck: the tank and the point in its frame. */
  onTank: Tank | null;
  local: Vector3;
}

// ---------------------------------------------------------------------------------------------
// Bundle models (tools/blender/weapons.py): loaded once, cloned per throw.
// ---------------------------------------------------------------------------------------------
const BUNDLE_IDS = ['geballte_ladung', 'wiazka_wz33', 'mk2', 'f1', 'rgd33', 'type97', 'type99_mine', 'no36'];
/**
 * Distance from the model origin (base, item along +X) to its centre. The Mk 2 (weapons44.py) and the No. 36 Mills bomb
 * (weapons42.py) are hand grenades.
 */
const CENTRE_X: Record<string, number> = { geballte_ladung: 0.038, wiazka_wz33: 0.045, mk2: 0.055, f1: 0.045, rgd33: 0.1, type97: 0.050, type99_mine: 0.0, no36: 0.05 };
const bundleScenes = new Map<string, Object3D>();
let bundleLoading: Promise<void> | null = null;

export function loadBundleModels(): Promise<void> {
  if (bundleLoading) return bundleLoading;
  const loader = new GLTFLoader();
  bundleLoading = Promise.all(BUNDLE_IDS.map((id) => loader.loadAsync(`/models/weapons/${id}.glb`).then((g) => {
    const root = new Group();
    for (const c of [...g.scene.children]) if ((c as Mesh).isMesh) root.add(c);
    // Model origin is at the base of the heads, stick along +X; centre it on the heads.
    for (const c of root.children) c.position.x -= CENTRE_X[id] ?? 0.045;
    root.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = true;
    });
    bundleScenes.set(id, root);
  }).catch((e) => console.warn('bundle model failed', id, e)))).then(() => undefined);
  return bundleLoading;
}

/** Radius of the bundle lying on its side (centre height above the ground or deck). */
const restLift = (spec: GrenadeSpec): number => (spec.id === 'geballte_ladung' ? 0.105 : spec.id === 'wiazka_wz33' ? 0.085 : 0.04);

/** True once the bundle's Blender model has loaded (before that, bundleMesh gives a simple stand-in). */
export const bundleModelReady = (id: string): boolean => bundleScenes.has(id);

/** A hand grenade's Blender model (the Mk 2), centred, along +X; null until loaded or if it has none. */
export function grenadeModel(id: string): Group | null {
  const src = bundleScenes.get(id);
  if (!src) return null;
  const g = new Group();
  g.add(src.clone());
  return g;
}

/** A bundle model: the Blender model when loaded, otherwise a simple stand-in. Origin at the heads, stick along +X. */
export function bundleMesh(spec: AntiTankGrenadeSpec): Group {
  const g = new Group();
  const src = bundleScenes.get(spec.id);
  if (src) {
    g.add(src.clone());
    return g;
  }
  // Fallback until the model has loaded: a ring of heads (and the handle of the German one).
  const stick = spec.id === 'geballte_ladung';
  const r = stick ? 0.035 : 0.027;
  const body = mat(stick ? 0x3a4034 : 0x3d4128);
  const head = stick ? new CylinderGeometry(r, r, 0.076, 12).rotateZ(Math.PI / 2) : new SphereGeometry(r, 10, 8).scale(1.5, 1, 1);
  const ring = stick ? 6 : 4;
  g.add(new Mesh(head, body));
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    const m = new Mesh(head, body);
    m.position.set(0, Math.cos(a) * r * 2, Math.sin(a) * r * 2);
    g.add(m);
  }
  if (stick) {
    const h = new Mesh(new CylinderGeometry(0.015, 0.015, 0.27, 8).rotateZ(Math.PI / 2), mat(0x7a5a38));
    h.position.x = -0.17;
    g.add(h);
  }
  return g;
}

const _q = new Quaternion();
const _v = new Vector3();

/** Point `p` (world) in the tank's own frame: x right, y up from the bottom of the tracks, -z forward. */
function toTank(t: Tank, p: Vector3, out: Vector3): Vector3 {
  return out.copy(p).sub(t.pos).applyQuaternion(_q.copy(t.quat).invert());
}

/** Height of the tank's top surface above its base at local (x, z): hull deck or turret roof. */
function deckHeight(t: Tank, x: number, z: number): number {
  const s = t.spec;
  const hullTop = Math.max(0.95, s.height - s.turret[2]);
  const onTurret = Math.abs(x) < s.turret[0] / 2 && Math.abs(z + s.turretForward) < s.turret[1] / 2;
  return onTurret ? s.height : hullTop;
}

export class GrenadeSystem {
  private readonly live: Live[] = [];
  /** AI anti-tank soldiers throwing their bundles at tanks in reach. */
  private readonly grenadiers = new AntiTankGrenadiers();

  constructor(private readonly scene: Scene) {
    void loadBundleModels();
  }

  get active(): readonly { pos: Vector3; spec: GrenadeSpec; fuse: number }[] {
    return this.live;
  }

  throw(origin: Vector3, vel: Vector3, spec: GrenadeSpec, source: Combatant): void {
    let mesh = new Group();
    if (isAntiTankGrenade(spec)) {
      mesh = bundleMesh(spec);
    } else if (grenadeModel(spec.id)) {
      mesh = grenadeModel(spec.id)!;
    } else if (spec.id === 'stg24') {
      const head = new Mesh(new CylinderGeometry(0.035, 0.035, 0.08, 10), mat(0x4c5246));
      head.position.y = 0.17;
      const handle = new Mesh(new CylinderGeometry(0.014, 0.014, 0.28, 8), mat(0x7a5a38));
      mesh.add(head, handle);
    } else {
      mesh.add(new Mesh(new SphereGeometry(0.03, 10, 8).scale(1, 1.3, 1), mat(0x4f5534)));
    }
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.live.push({ spec, pos: origin.clone(), vel: vel.clone(), fuse: spec.fuse, source, mesh, rest: false, onTank: null, local: new Vector3() });
  }

  update(dt: number, ctx: BattleContext): void {
    this.grenadiers.update(dt, ctx, this.live);
    const col = ctx.world.col;
    let tanks: Tank[] | null = null;
    const tanksNow = (): Tank[] => {
      if (!tanks) {
        tanks = [];
        for (const c of ctx.combatants()) if (c.kind === 'tank') tanks.push(c as Tank);
      }
      return tanks;
    };
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      const at = isAntiTankGrenade(g.spec) ? g.spec : null;
      g.fuse -= dt;
      if (g.onTank) {
        // Riding on the deck.
        g.pos.copy(g.local).applyQuaternion(g.onTank.quat).add(g.onTank.pos);
        g.mesh.position.copy(g.pos);
        g.mesh.quaternion.copy(g.onTank.quat);
      }
      if (g.fuse <= 0) {
        this.scene.remove(g.mesh);
        this.live.splice(i, 1);
        if (at) {
          this.detonateBundle(g, at, tanksNow(), ctx);
          ctx.explode(g.pos.clone(), at.antiTank.blastKg, g.source);
        } else {
          // Fragmentation grenades: lethal splinters reach much further than the blast itself.
          const burst = g.pos.clone().setY(g.pos.y + 0.15);
          // Tanks nearby take the grenade's own (small) effect here, not the inflated splinter figure below.
          this.detonateOnTanks(g, burst, tanksNow(), ctx);
          ctx.explode(burst, g.spec.fragmentation ? g.spec.explosiveKg * 20 : g.spec.explosiveKg * 2.5, g.source);
        }
        continue;
      }
      if (g.rest) continue;
      g.vel.y -= 9.81 * dt;
      const next = g.pos.clone().addScaledVector(g.vel, dt);
      // a bundle lands on the deck and stays; a hand grenade too (or bounces off the side and drops beside it)
      if (this.hitTank(g, next, tanksNow())) continue;
      const step = next.clone().sub(g.pos);
      const len = step.length();
      if (len > 1e-4) {
        const hit = col.raycast(g.pos, step.clone().divideScalar(len), len + 0.05);
        if (hit) {
          // Bounce: reflect, lose most of the energy (a 3 kg bundle hardly bounces at all).
          g.vel.reflect(hit.normal).multiplyScalar(at ? 0.12 : hit.terrain ? 0.3 : 0.4);
          g.pos.copy(hit.point).addScaledVector(hit.normal, 0.04);
          if (g.vel.length() < 0.8) {
            g.rest = true;
            g.vel.set(0, 0, 0);
          }
        } else g.pos.copy(next);
      }
      const ground = col.groundAt(g.pos.x, g.pos.z, g.pos.y + 0.3) + restLift(g.spec);
      if (g.pos.y < ground) {
        g.pos.y = ground;
        g.vel.y = Math.abs(g.vel.y) * (at ? 0.08 : 0.25);
        g.vel.x *= at ? 0.3 : 0.6;
        g.vel.z *= at ? 0.3 : 0.6;
        if (g.vel.length() < (at ? 1.5 : 0.6)) {
          g.rest = true;
          g.vel.set(0, 0, 0);
        }
      }
      g.mesh.position.copy(g.pos);
      if (g.rest && at) {
        // lying on its side
        g.mesh.rotation.set(0, g.mesh.rotation.y, 0);
      } else {
        g.mesh.rotation.x += dt * (at ? 4 : 9);
        g.mesh.rotation.z += dt * (at ? 2.5 : 5);
      }
    }
  }

  /**
   * An anti-tank bundle in flight reaching a tank: from above it lands on the deck (and stays there),
   * from the side it stops against the plate and drops beside the hull. True when it touched the tank.
   */
  private hitTank(g: Live, next: Vector3, tanks: Tank[]): boolean {
    for (const t of tanks) {
      if (t.center.distanceTo(next) > t.boundRadius + 0.5) continue;
      const l = toTank(t, next, _v);
      const hw = t.spec.width / 2, hl = t.spec.length / 2;
      if (Math.abs(l.x) > hw || Math.abs(l.z) > hl || l.y < 0) continue;
      const top = deckHeight(t, l.x, l.z);
      if (l.y > top + restLift(g.spec)) continue;
      const before = toTank(t, g.pos, new Vector3());
      if (before.y >= top - 0.2) {
        // On the deck: lies there and rides with the tank.
        g.onTank = t;
        g.local.set(l.x, top + restLift(g.spec), l.z);
        g.rest = true;
        g.vel.set(0, 0, 0);
        g.pos.copy(g.local).applyQuaternion(t.quat).add(t.pos);
        g.mesh.position.copy(g.pos);
        g.mesh.rotation.set(0, 0, 0);
        g.mesh.quaternion.copy(t.quat);
      } else {
        // Against the side: stops dead and falls beside the hull.
        g.vel.x *= -0.1;
        g.vel.z *= -0.1;
        g.vel.y = Math.min(g.vel.y, 0);
      }
      return true;
    }
    return false;
  }

  /**
   * An ordinary hand grenade bursting near tanks: its real effect on each (engine deck, tracks, vision
   * blocks, a commander in his hatch; see applyHandGrenadeToTank). Every tank in reach of the general blast
   * is told to skip it, so the splinter-scaled charge given to ctx.explode for the infantry does not count
   * against armour as well.
   */
  private detonateOnTanks(g: Live, at: Vector3, tanks: Tank[], ctx: BattleContext): void {
    for (const t of tanks) {
      if (!t.alive || t.center.distanceTo(at) > t.boundRadius + 12) continue;
      if (ctx.ownsDamage && !ctx.ownsDamage(t)) continue;
      t.skipBlastAt(at);
      if (t.center.distanceTo(at) > t.boundRadius + 8) continue;
      const l = toTank(t, at, new Vector3());
      const res = applyHandGrenadeToTank(t.spec, t.damage, g.spec.explosiveKg, g.spec.fragmentation, l, ctx.rng, t.commanderExposed);
      if (res.none) continue;
      if (g.source && g.source !== t) t.lastAttacker = g.source;
      if (res.effect === 'Commander hit') t.buttonUp();
      if (t.damage.destroyed) {
        t.destroy(g.source, ctx);
        ctx.reportHit(g.source, t, 'Destroyed');
      } else ctx.reportHit(g.source, t, res.effect || 'Armour hit');
    }
  }

  /** Effect of a bundle on every tank close enough to feel it (armour, tracks, crew). */
  private detonateBundle(g: Live, spec: AntiTankGrenadeSpec, tanks: Tank[], ctx: BattleContext): void {
    for (const t of tanks) {
      if (!t.alive || t.center.distanceTo(g.pos) > t.boundRadius + 3) continue;
      if (ctx.ownsDamage && !ctx.ownsDamage(t)) continue;
      const l = toTank(t, g.pos, new Vector3());
      const res = applyChargeToTank(t.spec, t.damage, spec.antiTank.chargeKg, l, ctx.rng);
      if (res.none) continue;
      if (g.source && g.source !== t) t.lastAttacker = g.source;
      if (t.damage.destroyed) {
        t.destroy(g.source, ctx);
        ctx.reportHit(g.source, t, 'Destroyed');
      } else {
        ctx.reportHit(g.source, t, res.breached ? 'Armour breached' : res.track ? 'Track broken' : 'No penetration');
      }
    }
  }
}
