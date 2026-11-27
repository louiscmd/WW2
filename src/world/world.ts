// A loaded map: streamed LOD terrain, water, roads, vegetation, sky, sun/shadows, collision,
// navigation and cover points.
import {
  AmbientLight, BackSide, Color, DirectionalLight, FogExp2, HemisphereLight, Material, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Texture, Vector3, WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { DEG } from '../core/math';
import { quality } from '../core/quality';
import type { TerrainDef } from '../sim/terrain';
import type { CoverPoint } from './builder';
import { CollisionWorld } from './collision';
import { NavGrid } from './nav';
import { buildRoads } from './roads';
import { TerrainRenderer, Water, WeightField } from './terrainRenderer';
import { Grass, TreeData, Vegetation } from './vegetation';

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

export class World {
  readonly scene = new Scene();
  readonly terrain: TerrainDef;
  readonly col: CollisionWorld;
  /** Infantry navigation. */
  nav: NavGrid | null = null;
  /** Coarser grid with a vehicle-sized clearance for tanks and lorries (falls back to `nav`). */
  navVehicle: NavGrid | null = null;
  cover: CoverPoint[] = [];
  readonly sun: DirectionalLight;
  /** Sky/ground hemisphere light. */
  readonly sky: HemisphereLight;
  readonly sunDir = new Vector3();
  readonly atmosphere: Atmosphere;
  weights: WeightField | null = null;
  terrainRenderer: TerrainRenderer | null = null;
  vegetation: Vegetation | null = null;
  grass: Grass | null = null;
  water: Water | null = null;
  private readonly haze: Mesh;
  /** Static building footprints for the tactical map: [x, z, w, d, yaw]. */
  readonly footprints: [number, number, number, number, number][] = [];

  constructor(terrain: TerrainDef, atmosphere: Atmosphere, renderer: WebGLRenderer) {
    this.terrain = terrain;
    this.atmosphere = atmosphere;
    this.col = new CollisionWorld(terrain);

    const az = atmosphere.sunAzimuth * DEG, el = atmosphere.sunElevation * DEG;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();

    const sky = new Sky();
    sky.scale.setScalar(450000);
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
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();
    this.scene.add(sky);
    this.scene.fog = new FogExp2(atmosphere.fogColor, atmosphere.fogDensity);
    // Horizon haze: blends distant terrain and the lower sky into the fog colour so the world never
    // shows a hard edge against the sky.
    const fc = new Color(atmosphere.fogColor);
    this.haze = new Mesh(
      new SphereGeometry(1, 32, 16),
      new ShaderMaterial({
        uniforms: { uColor: { value: fc }, uSun: { value: this.sunDir }, uSunCol: { value: new Color(atmosphere.sunColor) } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uColor; uniform vec3 uSun; uniform vec3 uSunCol; varying vec3 vDir;
          void main(){
            float a = 1.0 - smoothstep(-0.03, 0.16, vDir.y);
            float sun = pow(max(dot(normalize(vDir), uSun), 0.0), 6.0);
            gl_FragColor = vec4(mix(uColor, uSunCol, sun * 0.35), a);
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false, side: BackSide, fog: false,
      }),
    );
    this.haze.renderOrder = -2;
    this.haze.frustumCulled = false;
    this.scene.add(this.haze);

    this.sun = new DirectionalLight(atmosphere.sunColor, atmosphere.sunIntensity);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);
    this.applyQuality();
    this.sky = new HemisphereLight(0xbfcbd6, 0x4a4535, 0.42);
    this.scene.add(this.sky);
    this.scene.add(new AmbientLight(0xffffff, 0.08));
  }

  /** Re-reads the graphics preset (shadow map size and range). */
  applyQuality(): void {
    const q = quality();
    this.sun.castShadow = q.shadows;
    if (this.sun.shadow.mapSize.x !== q.shadowMapSize) {
      this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    const r = q.shadowRange;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 1500 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  /** Height including modified pads inside the play area and the analytic function outside it. */
  readonly heightAt = (x: number, z: number): number => {
    const t = this.terrain;
    return x >= t.minX && x <= t.maxX && z >= t.minZ && z <= t.maxZ ? this.col.heightAt(x, z) : t.height(x, z);
  };

  /**
   * Call after the map's buildings and pads are placed. Builds the render terrain, water, roads and
   * vegetation. trees = explicit trees (with colliders) or null for procedurally streamed forest.
   */
  finalize(trees: TreeData[] | null, camera: Vector3, viewDistance = Infinity): void {
    const t = this.terrain;
    this.weights = new WeightField(this.col);
    this.terrainRenderer = new TerrainRenderer(this.scene, t, this.col, this.weights, viewDistance);
    this.terrainRenderer.prime(camera);
    this.water = new Water(this.scene, t.waterLevel, Math.max(20000, t.horizon * 2.4));
    const clip = { minX: t.minX - t.margin, maxX: t.maxX + t.margin, minZ: t.minZ - t.margin, maxZ: t.maxZ + t.margin };
    buildRoads(this.scene, t.typedRoads, t.rails, this.heightAt, clip, Math.max(3, t.cell * 0.75));
    this.vegetation = new Vegetation(this.scene, t, this.heightAt, trees);
    this.grass = new Grass(this.scene, this.heightAt, this.weights);
  }

  /** Doorways registered by the map builder (kept open in the navigation grid). */
  doorways: { x: number; z: number; nx: number; nz: number }[] = [];

  buildNav(cell: number, agentRadius: number, area?: { minX: number; maxX: number; minZ: number; maxZ: number }): void {
    this.nav = new NavGrid(this.col, cell, agentRadius, 0.6, this.doorways, area);
  }

  buildVehicleNav(cell: number, agentRadius: number): void {
    this.navVehicle = new NavGrid(this.col, cell, agentRadius, 0.6);
  }

  /** Per-frame streaming and animation around the camera. */
  update(dt: number, camera: Vector3, shadowFocus: Vector3, far = 20000): void {
    this.haze.position.copy(camera);
    this.haze.scale.setScalar(far * 0.92);
    this.terrainRenderer?.update(camera, 3);
    this.water?.update(dt, camera);
    this.vegetation?.update(dt, camera);
    this.grass?.update(dt, camera);
    this.focusShadows(shadowFocus);
  }

  /** Keeps the shadow frustum centred on the area the camera looks at. */
  focusShadows(center: Vector3): void {
    const snap = 4;
    const cx = Math.round(center.x / snap) * snap, cz = Math.round(center.z / snap) * snap;
    const cy = this.heightAt(cx, cz);
    this.sun.target.position.set(cx, cy, cz);
    this.sun.position.set(cx, cy, cz).addScaledVector(this.sunDir, 600);
    this.sun.target.updateMatrixWorld();
  }

  /**
   * Frees the GPU side of everything in this world: geometry, materials, their textures, the
   * reflection environment and the shadow map. Shared assets (weapon and soldier textures) keep their
   * image data and are uploaded again when the next battle uses them.
   */
  dispose(): void {
    this.terrainRenderer?.dispose();
    const seen = new Set<object>();
    this.scene.traverse((o) => {
      const m = o as unknown as { geometry?: { dispose(): void }; material?: Material | Material[]; skeleton?: { dispose(): void } };
      m.geometry?.dispose();
      if (m.skeleton && !seen.has(m.skeleton)) {
        seen.add(m.skeleton);
        m.skeleton.dispose(); // the bone texture
      }
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        for (const v of Object.values(mat)) if (v && (v as Texture).isTexture) (v as Texture).dispose();
        mat.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.sun.shadow.map?.dispose();
  }
}
