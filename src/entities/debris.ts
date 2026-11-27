// Physical debris: aircraft parts (wings, tail, engine) torn off in crashes or in the air keep the
// momentum they had, tumble, bounce on the terrain, slide to rest and may keep burning.
import { Object3D, Quaternion, Scene, Vector3 } from 'three';
import type { Effects } from './effects';

interface Piece {
  obj: Object3D;
  vel: Vector3;
  spin: Vector3;
  radius: number;
  life: number;
  resting: boolean;
  burning: boolean;
  /** Aerodynamic flutter for light pieces such as wings. */
  drag: number;
}

const _q = new Quaternion();
const _ax = new Vector3();

export class DebrisSystem {
  private readonly pieces: Piece[] = [];

  constructor(private readonly scene: Scene, private readonly effects: Effects, private readonly heightAt: (x: number, z: number) => number,
    private readonly waterLevel: number) {}

  get count(): number {
    return this.pieces.length;
  }

  /**
   * Detaches obj from its parent, keeping its world transform, and throws it with the given velocity.
   * burning: the piece trails fire and smoke (only when fuel was actually spilled).
   */
  spawn(obj: Object3D, vel: Vector3, spin: Vector3, radius: number, burning: boolean, drag = 0.02): void {
    obj.updateMatrixWorld(true);
    const wp = new Vector3(), wq = new Quaternion(), ws = new Vector3();
    obj.matrixWorld.decompose(wp, wq, ws);
    obj.removeFromParent();
    obj.position.copy(wp);
    obj.quaternion.copy(wq);
    obj.scale.copy(ws);
    this.scene.add(obj);
    const p: Piece = { obj, vel: vel.clone(), spin: spin.clone(), radius, life: 0, resting: false, burning, drag };
    this.pieces.push(p);
    if (burning) this.effects.burn(() => (p.life < 90 ? p.obj.position : null), 90, 'fire', Math.max(0.6, radius * 0.4));
  }

  update(dt: number): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.life += dt;
      if (p.life > 240) {
        this.scene.remove(p.obj);
        this.pieces.splice(i, 1);
        continue;
      }
      if (p.resting) continue;
      p.vel.y -= 9.81 * dt;
      p.vel.multiplyScalar(1 - Math.min(0.5, p.drag * p.vel.length() * dt));
      p.obj.position.addScaledVector(p.vel, dt);
      const w = p.spin.length();
      if (w > 1e-4) {
        _q.setFromAxisAngle(_ax.copy(p.spin).divideScalar(w), w * dt);
        p.obj.quaternion.premultiply(_q);
      }
      const g = this.heightAt(p.obj.position.x, p.obj.position.z);
      const water = g < this.waterLevel;
      const floor = water ? this.waterLevel - p.radius : g + p.radius * 0.3;
      if (p.obj.position.y < floor) {
        p.obj.position.y = floor;
        const impact = -p.vel.y;
        if (water) {
          if (impact > 3) this.effects.splash(p.obj.position, Math.min(3, impact / 8));
          p.vel.multiplyScalar(0.3);
          p.vel.y = -0.4; // sinks
          if (p.life > 20) p.resting = true;
          continue;
        }
        if (impact > 4) {
          this.effects.dust(p.obj.position, 0x7a6a50, Math.min(3, impact / 6));
          if (impact > 10) this.effects.sparks(p.obj.position, 6);
        }
        p.vel.y = impact * 0.25;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
        p.spin.multiplyScalar(0.5);
        if (p.vel.lengthSq() < 0.5) {
          p.resting = true;
          p.vel.set(0, 0, 0);
        }
      }
    }
  }
}
