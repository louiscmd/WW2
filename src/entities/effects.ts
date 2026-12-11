// Visual effects: dust, smoke, fire, explosions, muzzle flashes, blood, splashes, debris sparks and
// tracers. Particles are GPU billboards in two instanced draw calls (alpha-blended and additive),
// so heavy fighting does not multiply draw calls.
import {
  AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, PointLight, Quaternion, Scene, ShaderMaterial, UniformsLib, UniformsUtils, Vector3,
} from 'three';
import { quality } from '../core/quality';
import { Decals, type ImpactMaterial } from '../world/decals';

export interface TracerSegment {
  a: Vector3;
  b: Vector3;
  color: Color;
}

const MAX_TRACERS = 500;

class ParticleLayer {
  readonly mesh: Mesh;
  readonly max: number;
  // structure of arrays
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly s0: Float32Array;
  readonly s1: Float32Array;
  readonly a0: Float32Array;
  readonly grav: Float32Array;
  readonly rot: Float32Array;
  readonly col: Float32Array;
  count = 0;
  private readonly iPos: InstancedBufferAttribute;
  private readonly iCol: InstancedBufferAttribute;
  private readonly iSize: InstancedBufferAttribute;
  private readonly geo: InstancedBufferGeometry;

  constructor(scene: Scene, max: number, additive: boolean) {
    this.max = max;
    const mk = (): Float32Array => new Float32Array(max);
    this.px = mk(); this.py = mk(); this.pz = mk(); this.vx = mk(); this.vy = mk(); this.vz = mk();
    this.life = mk(); this.maxLife = mk(); this.s0 = mk(); this.s1 = mk(); this.a0 = mk(); this.grav = mk(); this.rot = mk();
    this.col = new Float32Array(max * 3);
    const base = new PlaneGeometry(1, 1);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));
    this.iPos = new InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(DynamicDrawUsage);
    this.iCol = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    this.iSize = new InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('iPos', this.iPos);
    this.geo.setAttribute('iCol', this.iCol);
    this.geo.setAttribute('iSize', this.iSize);
    this.geo.instanceCount = 0;
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog]),
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSize;
        varying vec2 vUv; varying vec4 vCol;
        #include <fog_pars_vertex>
        void main() {
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(iSize.y), s = sin(iSize.y);
          vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iSize.x;
          vec4 mvPosition = viewMatrix * vec4(iPos + right * q.x + up * q.y, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vUv = uv; vCol = iCol;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec4 vCol;
        #include <fog_pars_fragment>
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.2, d) * vCol.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vCol.rgb, a);
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: additive ? AdditiveBlending : NormalBlending,
    });
    this.mesh = new Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, color: number, alpha: number, grav: number): void {
    const cap = Math.min(this.max, quality().maxParticles);
    let i: number;
    if (this.count < cap) i = this.count++;
    else {
      // Recycle the oldest-looking particle.
      i = Math.floor(Math.random() * this.count);
    }
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.life[i] = 0; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = alpha; this.grav[i] = grav;
    this.rot[i] = Math.random() * 6.28;
    this.col[i * 3] = ((color >> 16) & 255) / 255;
    this.col[i * 3 + 1] = ((color >> 8) & 255) / 255;
    this.col[i * 3 + 2] = (color & 255) / 255;
  }

  update(dt: number): void {
    const damp = 1 - Math.min(0.9, 1.2 * dt);
    const pos = this.iPos.array as Float32Array, col = this.iCol.array as Float32Array, sz = this.iSize.array as Float32Array;
    let i = 0;
    while (i < this.count) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) {
        // swap-remove
        const last = --this.count;
        if (i !== last) this.copy(last, i);
        continue;
      }
      const t = this.life[i] / this.maxLife[i];
      this.vy[i] -= this.grav[i] * dt;
      this.vx[i] *= damp; this.vy[i] *= damp; this.vz[i] *= damp;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      pos[i * 3] = this.px[i]; pos[i * 3 + 1] = this.py[i]; pos[i * 3 + 2] = this.pz[i];
      col[i * 4] = this.col[i * 3]; col[i * 4 + 1] = this.col[i * 3 + 1]; col[i * 4 + 2] = this.col[i * 3 + 2];
      col[i * 4 + 3] = this.a0[i] * (1 - t) * (t < 0.1 ? t * 10 : 1);
      sz[i * 2] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      sz[i * 2 + 1] = this.rot[i] + t * 0.6;
      i++;
    }
    this.geo.instanceCount = this.count;
    this.iPos.needsUpdate = true;
    this.iCol.needsUpdate = true;
    this.iSize.needsUpdate = true;
    this.iPos.clearUpdateRanges();
    this.iPos.addUpdateRange(0, this.count * 3);
    this.iCol.clearUpdateRanges();
    this.iCol.addUpdateRange(0, this.count * 4);
    this.iSize.clearUpdateRanges();
    this.iSize.addUpdateRange(0, this.count * 2);
  }

  private copy(from: number, to: number): void {
    for (const a of [this.px, this.py, this.pz, this.vx, this.vy, this.vz, this.life, this.maxLife, this.s0, this.s1, this.a0, this.grav, this.rot]) a[to] = a[from];
    this.col[to * 3] = this.col[from * 3];
    this.col[to * 3 + 1] = this.col[from * 3 + 1];
    this.col[to * 3 + 2] = this.col[from * 3 + 2];
  }
}

interface Emitter {
  pos: () => Vector3 | null;
  rate: number;
  acc: number;
  kind: 'fire' | 'smoke' | 'oil' | 'coolant' | 'fuel';
  until: number;
  scale: number;
}

export class Effects {
  private readonly normal: ParticleLayer;
  private readonly glow: ParticleLayer;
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
  private readonly tmpV = new Vector3();
  /** Bullet holes, dents, scorch and blood marks. */
  readonly decals: Decals;

  constructor(scene: Scene) {
    this.normal = new ParticleLayer(scene, 2000, false);
    this.glow = new ParticleLayer(scene, 1200, true);
    const tm = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.tracers = new InstancedMesh(new BoxGeometry(1, 1, 1), tm, MAX_TRACERS);
    this.tracers.instanceMatrix.setUsage(DynamicDrawUsage);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    scene.add(this.tracers);
    this.flash = new PointLight(0xffb060, 0, 30, 2);
    scene.add(this.flash);
    this.decals = new Decals(scene);
  }

  get particleCount(): number {
    return this.normal.count + this.glow.count;
  }

  private spawn(pos: Vector3, vel: Vector3, life: number, size0: number, size1: number, color: number, alpha: number, gravity: number, additive = false): void {
    (additive ? this.glow : this.normal).spawn(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, life, size0, size1, color, alpha, gravity);
  }

  private rv(scale: number, up = 0): Vector3 {
    return new Vector3((Math.random() - 0.5) * scale, (Math.random() * 0.5 + 0.5) * up, (Math.random() - 0.5) * scale);
  }

  dust(pos: Vector3, color = 0x8a7b60, scale = 1): void {
    for (let i = 0; i < 4; i++) this.spawn(pos, this.rv(1.5 * scale, 1.5 * scale), 0.9 + Math.random() * 0.6, 0.3 * scale, 1.6 * scale, color, 0.55, -0.5);
  }

  /** Long dust trail: aircraft belly sliding, vehicles on dirt roads. */
  slideDust(pos: Vector3, scale = 1): void {
    for (let i = 0; i < 3; i++) this.spawn(pos.clone().add(this.rv(2 * scale, 0)), this.rv(3 * scale, 2 * scale), 2.5, 1.0 * scale, 5 * scale, 0x8a7b60, 0.5, -0.2);
  }

  sparks(pos: Vector3, n = 5): void {
    for (let i = 0; i < n; i++) this.spawn(pos, this.rv(8, 4), 0.2 + Math.random() * 0.2, 0.12, 0.04, 0xffc070, 1, 9, true);
  }

  /**
   * A bullet striking a soldier: a small, quick, dark-red mist at the wound and a few fine droplets that
   * fall away (restrained: no fountains). dir: the bullet's direction; the mist carries a little along it.
   */
  blood(pos: Vector3, dir?: Vector3): void {
    const v = this.tmpV;
    for (let i = 0; i < 3; i++) {
      v.copy(this.rv(0.6, 0.3));
      if (dir) v.addScaledVector(dir, 0.5 + Math.random() * 0.5);
      this.spawn(pos, v, 0.3 + Math.random() * 0.15, 0.06, 0.3 + Math.random() * 0.12, 0x6a1410, 0.4, 0.6);
    }
    for (let i = 0; i < 3; i++) {
      v.copy(this.rv(1.4, 0.8));
      if (dir) v.addScaledVector(dir, 1.2);
      this.spawn(pos, v, 0.35 + Math.random() * 0.2, 0.025, 0.02, 0x4a0806, 0.9, 9.8);
    }
  }

  /**
   * Particles of a bullet strike by material: n the surface normal, dir the bullet's direction, big a
   * cannon round (20 mm and up). Brick throws red dust and chips, concrete grey dust, wood splinters,
   * steel a brief spark, glass glittering shards, earth a puff and clods, sandbags a spurt of sand.
   */
  bulletImpact(p: Vector3, n: Vector3, mat: ImpactMaterial, dir: Vector3, big = false): void {
    const s = big ? 2.4 : 1;
    const v = this.tmpV;
    // spray: off the surface, a little back along the bullet's path
    const out = (speed: number, spread: number, up = 0): Vector3 => {
      v.copy(n).multiplyScalar(speed * (0.6 + Math.random() * 0.6));
      v.addScaledVector(dir, -speed * 0.15);
      v.x += (Math.random() - 0.5) * spread;
      v.y += (Math.random() - 0.5) * spread + up;
      v.z += (Math.random() - 0.5) * spread;
      return v;
    };
    const puff = (k: number, color: number, alpha: number, size1: number, life: number): void => {
      for (let i = 0; i < k; i++) this.spawn(p, out(1.2 * s, 0.8 * s, 0.3), life + Math.random() * 0.5, 0.08 * s, size1 * s, color, alpha, -0.3);
    };
    const chips = (k: number, color: number, size: number, speed = 4): void => {
      for (let i = 0; i < k; i++) this.spawn(p, out(speed * s, 2.5 * s, 1), 0.5 + Math.random() * 0.4, size * s, size * 0.8 * s, color, 0.95, 9.8);
    };
    switch (mat) {
      case 'brick':
        puff(2, 0x8a5a45, 0.5, 0.9, 0.9);
        puff(2, 0xb8ae9c, 0.4, 1.1, 1.2);
        chips(4, 0x7a3e2c, 0.035);
        break;
      case 'concrete':
        puff(3, 0xa09d94, 0.5, 1.0, 1.1);
        chips(4, 0x7d7a72, 0.03);
        if (Math.random() < 0.3) this.sparks(p, 2);
        break;
      case 'wood':
        puff(1, 0x7a6040, 0.35, 0.6, 0.7);
        chips(6, 0xa98258, 0.03, 3.5);
        break;
      case 'steel':
        for (let i = 0; i < 4; i++) this.spawn(p, out(6, 5, 1), 0.08 + Math.random() * 0.14, 0.06, 0.02, 0xffd08a, 1, 9, true);
        this.spawn(p, out(0.4, 0.3), 0.6, 0.05 * s, 0.35 * s, 0x3a3835, 0.3, -0.2);
        break;
      case 'glass':
        chips(7, 0xcfe0e8, 0.022, 3);
        for (let i = 0; i < 2; i++) this.spawn(p, out(2, 2), 0.15, 0.05, 0.02, 0xe8f4ff, 0.8, 9.8, true);
        puff(1, 0xc8ccc8, 0.2, 0.4, 0.5);
        break;
      case 'sand':
        puff(3, 0xc2ab7d, 0.5, 1.0, 1.0);
        chips(3, 0xb29a6c, 0.03, 3);
        break;
      case 'sandbag':
        puff(2, 0xb59e72, 0.5, 0.9, 1.0);
        chips(4, 0xc2ab7d, 0.025, 2.5);
        break;
      case 'foliage':
        chips(4, 0x4a5a2a, 0.035, 2.5);
        break;
      default: // earth
        puff(3, 0x6e5a40, 0.55, 1.1, 1.0);
        chips(4, 0x4a3a28, 0.035, 3.5);
        break;
    }
  }

  splash(pos: Vector3, scale = 1): void {
    for (let i = 0; i < 8; i++) this.spawn(pos, this.rv(1.5 * scale, 6 * scale), 1.0 + Math.random() * 0.5, 0.4 * scale, 1.6 * scale, 0xc9d3d6, 0.7, 8);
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
    for (let i = 0; i < 12; i++) this.spawn(pos, this.rv(10 * s, 6 * s), 0.35, 1.0 * s, 3.5 * s, 0xffa040, 1, 0, true);
    for (let i = 0; i < 16; i++) this.spawn(pos.clone().add(this.rv(2 * s, s)), this.rv(5 * s, 4 * s), 2.5 + Math.random() * 2, 1.5 * s, 7 * s, 0x3b362f, 0.75, -0.6);
    for (let i = 0; i < 12; i++) this.spawn(pos, this.rv(14 * s, 14 * s), 1.4, 0.3 * s, 0.6 * s, 0x5a4a35, 0.9, 9.8);
    this.pulseLight(pos.clone().setY(pos.y + 2), 20 * s, 0.18);
  }

  /** A shell bursting in the sea: a tall white column of water and spray falling back, no fire. */
  waterBurst(pos: Vector3, explosiveKg: number): void {
    const s = Math.min(3, 0.7 + Math.cbrt(Math.max(explosiveKg, 0.05)) * 0.7);
    for (let i = 0; i < 16; i++) this.spawn(pos, this.rv(2.2 * s, 15 * s), 1.6 + Math.random() * 0.8, 0.7 * s, 3.4 * s, 0xd8dedd, 0.8, 9.8);
    for (let i = 0; i < 10; i++) this.spawn(pos, this.rv(9 * s, 3 * s), 1.2 + Math.random() * 0.5, 0.5 * s, 2.6 * s, 0xc9d3d6, 0.55, 5);
    for (let i = 0; i < 4; i++) this.spawn(pos, this.rv(3 * s, 1.5 * s), 3 + Math.random() * 2, 1.5 * s, 6 * s, 0xb9c3c4, 0.35, -0.3);
    this.pulseLight(pos.clone().setY(pos.y + 1), 6 * s, 0.08);
  }

  /** Small puff where a falling brick or tile hits the ground. */
  rubbleImpact(pos: Vector3, color: number, scale = 1): void {
    const s = 0.4 + scale * 0.6;
    for (let i = 0; i < 2; i++) this.spawn(pos, this.rv(1.2 * s, 0.6 * s), 0.8 + Math.random() * 0.6, 0.15 * s, 0.9 * s, color, 0.45, -0.2);
    if (scale > 0.5) this.spawn(pos, this.rv(3, 2.5), 0.5, 0.05, 0.05, 0x5a4a3a, 0.9, 9.8); // grit
  }

  /**
   * Dust shaken out of a wall or roof by a blast: a slow, heavy cloud of lime and brick dust that rolls
   * off the facade (out along n) and sifts down. color: plaster, brick or wood dust.
   */
  buildingDust(pos: Vector3, nx: number, nz: number, color: number, scale = 1): void {
    const s = scale;
    for (let i = 0; i < 5; i++) {
      const v = this.rv(1.2 * s, 0.8 * s);
      v.x += nx * (0.8 + Math.random() * 1.4) * s;
      v.z += nz * (0.8 + Math.random() * 1.4) * s;
      v.y -= 0.6 * s;
      this.spawn(pos.clone().add(this.rv(1.5 * s, 0)), v, 3.5 + Math.random() * 3, 0.8 * s, 4.5 * s, color, 0.42, 0.25);
    }
    // fine grit pattering down the wall
    for (let i = 0; i < 6; i++) {
      const v = this.rv(1, 0.5);
      v.x += nx * 1.2;
      v.z += nz * 1.2;
      this.spawn(pos.clone().add(this.rv(2 * s, 0)), v, 1.2 + Math.random(), 0.05, 0.07, 0x6b5d4c, 0.9, 9.8);
    }
  }

  /**
   * Smoke trail behind a rocket or a Panzerfaust bomb in flight: the bazooka's motor has burnt out in the tube, so
   * it is a thin grey wake of propellant smoke that drifts and spreads (heavier just after launch).
   */
  rocketTrail(pos: Vector3, vel: Vector3, dt: number): void {
    const n = Math.max(1, Math.round(dt * 40));
    for (let i = 0; i < n; i++) {
      const p = this.tmpP.copy(pos).addScaledVector(vel, -dt * (i / n));
      this.spawn(p, this.rv(0.4, 0.3), 1.6 + Math.random() * 1.2, 0.12, 1.1, 0xb9b5ac, 0.32, -0.15);
    }
  }

  /** Anti-aircraft shell burst: a flash and a lingering black puff. */
  flakBurst(pos: Vector3): void {
    this.spawn(pos, this.rv(1, 1), 0.12, 2, 4, 0xffc070, 1, 0, true);
    for (let i = 0; i < 5; i++) this.spawn(pos.clone().add(this.rv(2, 1)), this.rv(1.5, 0.5), 5 + Math.random() * 3, 2.5, 7, 0x1d1c1a, 0.75, -0.1);
  }

  /** Fuel-tank fireball (no high explosive): big, slow, rising, little debris. */
  fireball(pos: Vector3, scale = 1): void {
    for (let i = 0; i < 18; i++) this.spawn(pos.clone().add(this.rv(3 * scale, 1)), this.rv(6 * scale, 6 * scale), 0.9 + Math.random() * 0.5, 2 * scale, 6 * scale, 0xff8a30, 0.9, -2, true);
    for (let i = 0; i < 14; i++) this.spawn(pos.clone().add(this.rv(3 * scale, 2)), this.rv(4 * scale, 5 * scale), 4 + Math.random() * 3, 2 * scale, 10 * scale, 0x221f1b, 0.7, -1);
    this.pulseLight(pos, 30 * scale, 0.35);
  }

  /** Persistent emitter on a moving object: burning wreck, smoke trail, oil or coolant leak. */
  burn(pos: () => Vector3 | null, seconds: number, kind: Emitter['kind'] = 'fire', scale = 1): void {
    const rate = kind === 'fire' ? 18 : kind === 'smoke' ? 6 : 10;
    this.emitters.push({ pos, rate, acc: 0, kind, until: this.time + seconds, scale });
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
    this.decals.update(dt);
    this.normal.update(dt);
    this.glow.update(dt);
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      const pos = e.pos();
      if (!pos || this.time > e.until) {
        this.emitters.splice(i, 1);
        continue;
      }
      e.acc += e.rate * dt;
      const s = e.scale;
      while (e.acc >= 1) {
        e.acc -= 1;
        const p = pos.clone();
        if (e.kind === 'fire') {
          this.spawn(p.add(this.rv(1.2 * s, 0.3)), this.rv(0.6, 2.5), 0.6, 0.8 * s, 1.8 * s, 0xff8a30, 0.9, -1, true);
          if (Math.random() < 0.5) this.spawn(pos.clone().add(this.rv(s, s)), this.rv(1.2, 3.5), 4, 1.2 * s, 6 * s, 0x24211d, 0.6, -0.4);
        } else if (e.kind === 'smoke') {
          this.spawn(p.add(this.rv(s, 0.5)), this.rv(1, 2.5), 5, 1 * s, 6 * s, 0x4a4641, 0.45, -0.3);
        } else if (e.kind === 'oil') {
          this.spawn(p, this.rv(0.5, 0.5), 3, 0.6 * s, 3 * s, 0x2a2724, 0.55, 0);
        } else if (e.kind === 'coolant') {
          this.spawn(p, this.rv(0.5, 0.5), 2, 0.5 * s, 2.5 * s, 0xe8e8e8, 0.45, 0);
        } else {
          this.spawn(p, this.rv(0.3, 0.3), 1.5, 0.3 * s, 2 * s, 0xd8d6cc, 0.25, 0);
        }
      }
    }
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      if (this.flashLife <= 0) this.flash.intensity = 0;
    }
  }
}
