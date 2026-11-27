// Hand grenades: thrown with the thrower's momentum, bounce off terrain and walls, roll to a stop,
// and detonate when the fuse burns down. Defensive (fragmentation) grenades are dangerous at a much
// greater radius than offensive blast grenades.
import { CylinderGeometry, Group, Mesh, Scene, SphereGeometry, Vector3 } from 'three';
import type { GrenadeSpec } from '../sim/infantry';
import { mat } from '../world/assets';
import type { BattleContext, Combatant } from './types';

interface Live {
  spec: GrenadeSpec;
  pos: Vector3;
  vel: Vector3;
  fuse: number;
  source: Combatant;
  mesh: Group;
  rest: boolean;
}

export class GrenadeSystem {
  private readonly live: Live[] = [];

  constructor(private readonly scene: Scene) {}

  get active(): readonly { pos: Vector3; spec: GrenadeSpec; fuse: number }[] {
    return this.live;
  }

  throw(origin: Vector3, vel: Vector3, spec: GrenadeSpec, source: Combatant): void {
    const mesh = new Group();
    if (spec.id === 'stg24') {
      const head = new Mesh(new CylinderGeometry(0.035, 0.035, 0.08, 10), mat(0x4c5246));
      head.position.y = 0.17;
      const handle = new Mesh(new CylinderGeometry(0.014, 0.014, 0.28, 8), mat(0x7a5a38));
      mesh.add(head, handle);
    } else {
      mesh.add(new Mesh(new SphereGeometry(0.03, 10, 8).scale(1, 1.3, 1), mat(0x4f5534)));
    }
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.live.push({ spec, pos: origin.clone(), vel: vel.clone(), fuse: spec.fuse, source, mesh, rest: false });
  }

  update(dt: number, ctx: BattleContext): void {
    const col = ctx.world.col;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      g.fuse -= dt;
      if (g.fuse <= 0) {
        this.scene.remove(g.mesh);
        this.live.splice(i, 1);
        // Fragmentation grenades: lethal splinters reach much further than the blast itself.
        ctx.explode(g.pos.clone().setY(g.pos.y + 0.15), g.spec.fragmentation ? g.spec.explosiveKg * 20 : g.spec.explosiveKg * 2.5, g.source);
        continue;
      }
      if (g.rest) continue;
      g.vel.y -= 9.81 * dt;
      const next = g.pos.clone().addScaledVector(g.vel, dt);
      const step = next.clone().sub(g.pos);
      const len = step.length();
      if (len > 1e-4) {
        const hit = col.raycast(g.pos, step.clone().divideScalar(len), len + 0.05);
        if (hit) {
          // Bounce: reflect, lose most of the energy.
          g.vel.reflect(hit.normal).multiplyScalar(hit.terrain ? 0.3 : 0.4);
          g.pos.copy(hit.point).addScaledVector(hit.normal, 0.04);
          if (g.vel.length() < 0.8) {
            g.rest = true;
            g.vel.set(0, 0, 0);
          }
        } else g.pos.copy(next);
      }
      const ground = col.groundAt(g.pos.x, g.pos.z, g.pos.y + 0.3) + 0.04;
      if (g.pos.y < ground) {
        g.pos.y = ground;
        g.vel.y = Math.abs(g.vel.y) * 0.25;
        g.vel.x *= 0.6;
        g.vel.z *= 0.6;
        if (g.vel.length() < 0.6) {
          g.rest = true;
          g.vel.set(0, 0, 0);
        }
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 9;
      g.mesh.rotation.z += dt * 5;
    }
  }
}
