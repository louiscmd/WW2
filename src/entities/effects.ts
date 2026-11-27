// Pooled visual effects: dust, smoke, fire, explosions, muzzle flashes, blood, splashes and tracers.
import {
  AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, NormalBlending, PointLight,
  Quaternion, Scene, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { softParticleTexture } from '../world/assets';

interface Particle {
  sprite: Sprite;
  mat: SpriteMaterial;
  vel: Vector3;
  life: number;
  maxLife: number;
  size0: number;
  size1: number;
  alpha0: number;
  gravity: number;
  active: boolean;
}

interface Emitter {
  pos: () => Vector3 | null;
  rate: number;
  acc: number;
  kind: 'fire' | 'smoke';
  until: number;
}

export interface TracerSegment {
  a: Vector3;
  b: Vector3;
  color: Color;
}

const MAX_PARTICLES = 700;
const MAX_TRACERS = 400;

export class Effects {
  private readonly pool: Particle[] = [];
  private cursor = 0;
  private readonly emitters: Emitter[] = [];
  private time = 0;
  private readonly tracers: InstancedMesh;
  private readonly flash: PointLight;
  private flashLife = 0;
  private readonly tmpM = new Matrix4();
  private readonly tmpQ = new Quaternion();
  private readonly tmpS = new Vector3();
  private readonly tmpP = new Vector3();
  private readonly fwd = new Vector3(0, 0, 1);

  constructor(scene: Scene) {
    const tex = softParticleTexture();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true });
      const sprite = new Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 2;
      scene.add(sprite);
      this.pool.push({ sprite, mat, vel: new Vector3(), life: 0, maxLife: 1, size0: 1, size1: 1, alpha0: 1, gravity: 0, active: false });
    }
    const tm = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.tracers = new InstancedMesh(new BoxGeometry(1, 1, 1), tm, MAX_TRACERS);
    this.tracers.instanceMatrix.setUsage(DynamicDrawUsage);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    scene.add(this.tracers);
    this.flash = new PointLight(0xffb060, 0, 30, 2);
    scene.add(this.flash);
  }

  private spawn(pos: Vector3, vel: Vector3, life: number, size0: number, size1: number, color: number, alpha: number, gravity: number, additive = false): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.sprite.visible = true;
    p.sprite.position.copy(pos);
    p.vel.copy(vel);
    p.life = 0;
    p.maxLife = life;
    p.size0 = size0;
    p.size1 = size1;
    p.alpha0 = alpha;
    p.gravity = gravity;
    p.mat.color.setHex(color);
    p.mat.opacity = alpha;
    p.mat.blending = additive ? AdditiveBlending : NormalBlending;
    p.mat.rotation = Math.random() * Math.PI * 2;
    p.sprite.scale.setScalar(size0);
  }

  private rv(scale: number, up = 0): Vector3 {
    return new Vector3((Math.random() - 0.5) * scale, (Math.random() * 0.5 + 0.5) * up, (Math.random() - 0.5) * scale);
  }

  dust(pos: Vector3, color = 0x8a7b60, scale = 1): void {
    for (let i = 0; i < 4; i++) this.spawn(pos, this.rv(1.5 * scale, 1.5 * scale), 0.9 + Math.random() * 0.6, 0.3 * scale, 1.6 * scale, color, 0.55, -0.5);
  }

  sparks(pos: Vector3): void {
    for (let i = 0; i < 5; i++) this.spawn(pos, this.rv(8, 4), 0.2, 0.12, 0.04, 0xffc070, 1, 9, true);
  }

  blood(pos: Vector3): void {
    for (let i = 0; i < 4; i++) this.spawn(pos, this.rv(1.2, 0.8), 0.5, 0.15, 0.5, 0x5a0d0a, 0.85, 4);
  }

  splash(pos: Vector3, scale = 1): void {
    for (let i = 0; i < 6; i++) this.spawn(pos, this.rv(1.5 * scale, 5 * scale), 1.0, 0.4 * scale, 1.4 * scale, 0xc9d3d6, 0.7, 8);
  }

  muzzleFlash(pos: Vector3, dir: Vector3, size = 1, light = false): void {
    this.spawn(pos.clone().addScaledVector(dir, 0.15 * size), dir.clone().multiplyScalar(2), 0.06, 0.35 * size, 0.6 * size, 0xffc46a, 1, 0, true);
    this.spawn(pos, dir.clone().multiplyScalar(1.5).add(this.rv(0.5, 0.5)), 0.9, 0.2 * size, 1.2 * size, 0xb8b2a6, 0.25, -0.3);
    if (light) this.pulseLight(pos, 6 * size, 0.06);
  }

  pulseLight(pos: Vector3, intensity: number, life: number): void {
    this.flash.position.copy(pos);
    this.flash.intensity = intensity * 40;
    this.flashLife = life;
  }

  explosion(pos: Vector3, explosiveKg: number): void {
    const s = Math.min(4, 0.6 + Math.cbrt(explosiveKg) * 0.9);
    for (let i = 0; i < 10; i++) this.spawn(pos, this.rv(10 * s, 6 * s), 0.35, 1.0 * s, 3.5 * s, 0xffa040, 1, 0, true);
    for (let i = 0; i < 14; i++) this.spawn(pos.clone().add(this.rv(2 * s, s)), this.rv(5 * s, 4 * s), 2.5 + Math.random() * 2, 1.5 * s, 7 * s, 0x3b362f, 0.75, -0.6);
    for (let i = 0; i < 10; i++) this.spawn(pos, this.rv(14 * s, 14 * s), 1.4, 0.3 * s, 0.6 * s, 0x5a4a35, 0.9, 9.8);
    this.pulseLight(pos.clone().setY(pos.y + 2), 20 * s, 0.18);
  }

  /** Persistent fire+smoke on a moving object (burning wreck). */
  burn(pos: () => Vector3 | null, seconds: number, kind: 'fire' | 'smoke' = 'fire'): void {
    this.emitters.push({ pos, rate: kind === 'fire' ? 18 : 6, acc: 0, kind, until: this.time + seconds });
  }

  setTracers(segs: TracerSegment[]): void {
    const n = Math.min(segs.length, MAX_TRACERS);
    for (let i = 0; i < n; i++) {
      const s = segs[i];
      const len = s.a.distanceTo(s.b);
      this.tmpP.copy(s.a).add(s.b).multiplyScalar(0.5);
      const dir = s.b.clone().sub(s.a).normalize();
      this.tmpQ.setFromUnitVectors(this.fwd, dir);
      this.tmpS.set(0.05, 0.05, Math.max(0.5, len));
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.tracers.setMatrixAt(i, this.tmpM);
      this.tracers.setColorAt(i, s.color);
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(1 - Math.min(0.9, 1.2 * dt));
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(p.size0 + (p.size1 - p.size0) * t);
      p.mat.opacity = p.alpha0 * (1 - t) * (t < 0.1 ? t * 10 : 1);
    }
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      const pos = e.pos();
      if (!pos || this.time > e.until) {
        this.emitters.splice(i, 1);
        continue;
      }
      e.acc += e.rate * dt;
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.kind === 'fire') {
          this.spawn(pos.clone().add(this.rv(1.2, 0.3)), this.rv(0.6, 2.5), 0.6, 0.8, 1.8, 0xff8a30, 0.9, -1, true);
          if (Math.random() < 0.5) this.spawn(pos.clone().add(this.rv(1, 1)), this.rv(1.2, 3.5), 4, 1.2, 6, 0x24211d, 0.6, -0.4);
        } else {
          this.spawn(pos.clone().add(this.rv(1, 0.5)), this.rv(1, 2.5), 5, 1, 6, 0x4a4641, 0.45, -0.3);
        }
      }
    }
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      if (this.flashLife <= 0) this.flash.intensity = 0;
    }
  }
}
