// A loaded map: terrain mesh, water, sky, sun/shadows, collision, navigation and cover points.
import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshStandardMaterial,
  PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { DEG, valueNoise } from '../core/math';
import type { Surface, TerrainDef } from '../sim/terrain';
import { groundDetailTexture } from './assets';
import type { CoverPoint } from './builder';
import { CollisionWorld } from './collision';
import { NavGrid } from './nav';

export interface Atmosphere {
  /** Compass azimuth of the sun (deg, 90 = east) and elevation above horizon. */
  sunAzimuth: number;
  sunElevation: number;
  sunColor: number;
  sunIntensity: number;
  fogColor: number;
  fogDensity: number;
  turbidity: number;
  rayleigh: number;
  exposure: number;
  shadowRange: number;
}

const SURFACE_COLORS: Record<Surface, number> = {
  sand: 0xb3a27c,
  grass: 0x5f6a3a,
  forest: 0x3e4528,
  dirt: 0x6a573e,
  road: 0x8a7a5c,
  fieldA: 0xa3955a,
  fieldB: 0x6c7840,
  fieldC: 0x76604a,
  mud: 0x4b4331,
  concrete: 0x8e8b82,
};

export class World {
  readonly scene = new Scene();
  readonly terrain: TerrainDef;
  readonly col: CollisionWorld;
  nav: NavGrid | null = null;
  cover: CoverPoint[] = [];
  readonly sun: DirectionalLight;
  readonly sunDir = new Vector3();
  readonly atmosphere: Atmosphere;
  private terrainMesh: Mesh | null = null;

  constructor(terrain: TerrainDef, atmosphere: Atmosphere, renderer: WebGLRenderer) {
    this.terrain = terrain;
    this.atmosphere = atmosphere;
    this.col = new CollisionWorld(terrain);

    const az = atmosphere.sunAzimuth * DEG, el = atmosphere.sunElevation * DEG;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();

    // Sky + image-based lighting from the same sky.
    const sky = new Sky();
    sky.scale.setScalar(400000);
    const u = sky.material.uniforms;
    u.turbidity.value = atmosphere.turbidity;
    u.rayleigh.value = atmosphere.rayleigh;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.85;
    u.sunPosition.value.copy(this.sunDir);
    const envScene = new Scene();
    envScene.add(sky.clone());
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
    this.scene.add(sky);

    this.scene.fog = new FogExp2(atmosphere.fogColor, atmosphere.fogDensity);

    this.sun = new DirectionalLight(atmosphere.sunColor, atmosphere.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const r = atmosphere.shadowRange;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 1500 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(new HemisphereLight(0xbfcbd6, 0x4a4535, 0.55));
    this.scene.add(new AmbientLight(0xffffff, 0.08));

    this.buildWater();
  }

  /** Builds the terrain mesh from the (possibly modified) collision heightfield. Call after map props. */
  buildTerrainMesh(): void {
    const c = this.col;
    const t = this.terrain;
    const n = c.cols * c.rows;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const tmp = new Color();
    for (let j = 0; j < c.rows; j++) {
      for (let i = 0; i < c.cols; i++) {
        const k = j * c.cols + i;
        const x = t.minX + i * c.cell, z = t.minZ + j * c.cell;
        const h = c.heights[k];
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        tmp.setHex(SURFACE_COLORS[t.surface(x, z, h)]);
        const v = 1 + 0.09 * valueNoise(x / 7, z / 7, 5) + 0.06 * valueNoise(x / 31, z / 31, 9);
        col[k * 3] = tmp.r * v;
        col[k * 3 + 1] = tmp.g * v;
        col[k * 3 + 2] = tmp.b * v;
        uv[k * 2] = x / 7;
        uv[k * 2 + 1] = z / 7;
      }
    }
    const idx = new Uint32Array((c.cols - 1) * (c.rows - 1) * 6);
    let p = 0;
    for (let j = 0; j < c.rows - 1; j++) {
      for (let i = 0; i < c.cols - 1; i++) {
        const a = j * c.cols + i, b = a + 1, cc = a + c.cols, d = cc + 1;
        // Counter-clockwise seen from above (+Y), diagonal a-d (matches CollisionWorld.heightAt).
        idx[p++] = a; idx[p++] = d; idx[p++] = b;
        idx[p++] = a; idx[p++] = cc; idx[p++] = d;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(new BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0, map: groundDetailTexture() });
    if (this.terrainMesh) this.scene.remove(this.terrainMesh);
    this.terrainMesh = new Mesh(g, m);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);
  }

  private buildWater(): void {
    const t = this.terrain;
    const w = (t.maxX - t.minX) * 3, d = (t.maxZ - t.minZ) * 3;
    const water = new Mesh(
      new PlaneGeometry(w, d),
      new MeshStandardMaterial({ color: 0x2c4248, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.93 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set((t.minX + t.maxX) / 2, t.waterLevel, (t.minZ + t.maxZ) / 2);
    water.receiveShadow = true;
    this.scene.add(water);
  }

  buildNav(cell: number, agentRadius: number): void {
    this.nav = new NavGrid(this.col, cell, agentRadius);
  }

  /** Keeps the shadow frustum centred on the area the camera looks at. */
  focusShadows(center: Vector3): void {
    const snap = 4;
    const cx = Math.round(center.x / snap) * snap, cz = Math.round(center.z / snap) * snap;
    const cy = this.col.heightAt(cx, cz);
    this.sun.target.position.set(cx, cy, cz);
    this.sun.position.set(cx, cy, cz).addScaledVector(this.sunDir, 600);
    this.sun.target.updateMatrixWorld();
  }
}
