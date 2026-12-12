// A loaded map: streamed LOD terrain, water, roads, vegetation, sky, sun/shadows, collision,
// navigation and cover points.
import {
  AmbientLight, BackSide, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, FogExp2, HemisphereLight, LineBasicMaterial, LineSegments, Material, Mesh, MeshBasicMaterial,
  PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Texture, Vector3, WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { audio } from '../core/audio';
import { DEG } from '../core/math';
import { quality } from '../core/quality';
import type { TerrainDef } from '../sim/terrain';
import type { CoverPoint } from './builder';
import { CollisionWorld } from './collision';
import { NavGrid } from './nav';
import { InstancedBuildings, SHADOW_LAYER } from './lod';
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
  /** Weather variants this time of day can come with; one is picked per battle (replayability). */
  weather?: WeatherKind[];
}

/**
 * clear: the preset as it is. mist: thick ground mist and a weak sun, burning off over the first minutes.
 * overcast: low grey cloud, dim diffuse light, soft shadows. rain: overcast with falling rain, wet ground and
 * the sound of rain; visibility a few hundred metres.
 */
export type WeatherKind = 'clear' | 'mist' | 'overcast' | 'rain';

/** The preset changed by a weather variant (the preset object itself is shared and left alone). */
function weathered(a: Atmosphere, kind: WeatherKind): Atmosphere {
  const mixHex = (h1: number, h2: number, t: number): number => new Color(h1).lerp(new Color(h2), t).getHex();
  switch (kind) {
    case 'mist':
      return { ...a, sunIntensity: a.sunIntensity * 0.6, fogColor: mixHex(a.fogColor, 0xc9ccce, 0.6), fogDensity: 0.009, turbidity: a.turbidity + 3 };
    case 'overcast':
      return { ...a, sunIntensity: a.sunIntensity * 0.35, sunColor: 0xdfe2e4, fogColor: mixHex(a.fogColor, 0x8f9598, 0.7), fogDensity: Math.max(a.fogDensity * 1.7, 0.0018), turbidity: 12, rayleigh: 0.4, exposure: a.exposure * 0.88 };
    case 'rain':
      return { ...a, sunIntensity: a.sunIntensity * 0.22, sunColor: 0xd2d7da, fogColor: mixHex(a.fogColor, 0x7d8488, 0.8), fogDensity: 0.0042, turbidity: 14, rayleigh: 0.25, exposure: a.exposure * 0.78 };
    default:
      return a;
  }
}

/** Radiance of the overcast sky dome used as image-based light (linear, before environmentIntensity). */
const OVERCAST_ENV = 2.8;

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
  /** Optional map hook: repaints the ground weights (e.g. churned earth in shell holes) before the terrain is built. */
  paintGround: ((wf: WeightField, col: CollisionWorld) => void) | null = null;
  terrainRenderer: TerrainRenderer | null = null;
  vegetation: Vegetation | null = null;
  grass: Grass | null = null;
  water: Water | null = null;
  private readonly haze: Mesh;
  /** Static building footprints for the tactical map: [x, z, w, d, yaw]. */
  readonly footprints: [number, number, number, number, number][] = [];

  /** The weather of this battle (picked from the atmosphere's variants). */
  readonly weather: WeatherKind;
  /** Mist burns off: fog density falls from the morning value to the preset's over the first minutes. */
  private mistFog = 0;
  private readonly baseFog: number;
  private rain: LineSegments | null = null;
  private readonly rainVel = new Vector3(1.2, -9.5, 0.6);

  constructor(terrain: TerrainDef, preset: Atmosphere, renderer: WebGLRenderer) {
    this.terrain = terrain;
    const choices = preset.weather ?? ['clear'];
    this.weather = choices[Math.floor(Math.random() * choices.length)] ?? 'clear';
    const atmosphere = weathered(preset, this.weather);
    this.atmosphere = atmosphere;
    this.baseFog = this.weather === 'mist' ? preset.fogDensity * 1.4 : atmosphere.fogDensity;
    this.mistFog = this.weather === 'mist' ? atmosphere.fogDensity : 0;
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
    // Cloud cover by weather: fair-weather cumulus when clear, broken cloud in mist, low unbroken cloud
    // when overcast or raining (no sun disc).
    const cover = { clear: 0.4, mist: 0.55, overcast: 0.95, rain: 1.0 }[this.weather];
    u.cloudCoverage.value = cover;
    u.cloudDensity.value = this.weather === 'clear' ? 0.4 : 0.85;
    u.cloudElevation.value = this.weather === 'rain' || this.weather === 'overcast' ? 0.75 : 0.5;
    if (this.weather === 'overcast' || this.weather === 'rain') u.showSunDisc.value = 0;
    const envScene = new Scene();
    if (this.weather === 'overcast' || this.weather === 'rain') {
      // Under unbroken low cloud the light comes evenly from a grey sky. The clear-sky model behind the cloud
      // layer is blue-white and many times too bright, and as the image-based light it cast a cyan cast over
      // everything (olive drab read teal, tan sand read grey-cream): light the scene from the cloud's grey instead.
      envScene.add(new Mesh(new SphereGeometry(50, 16, 8),
        new MeshBasicMaterial({ color: new Color(1.0, 0.97, 0.93).multiplyScalar(OVERCAST_ENV), side: BackSide, toneMapped: false, fog: false })));
    } else envScene.add(sky.clone());
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();
    this.scene.add(sky);
    if (this.weather === 'overcast' || this.weather === 'rain') {
      // Unbroken low cloud: the sky is the grey of the cloud base, fading into the fog at the horizon.
      sky.visible = false;
      this.scene.background = new Color(atmosphere.fogColor).lerp(new Color(0xb8bec2), 0.35);
    }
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
    // the map's buildings cast their shadows through shadow-only tiles (builder.ts), seen only by the sun
    this.sun.shadow.camera.layers.enable(SHADOW_LAYER);
    this.scene.add(this.sun, this.sun.target);
    this.applyQuality();
    const dull = this.weather === 'overcast' || this.weather === 'rain';
    this.sky = new HemisphereLight(dull ? 0xc4c9cc : 0xbfcbd6, 0x4a4535, dull ? 0.75 : 0.42);
    this.scene.add(this.sky);
    this.scene.add(new AmbientLight(0xffffff, dull ? 0.14 : 0.08));
    if (dull) this.sun.shadow.intensity = this.weather === 'rain' ? 0.35 : 0.5;
    if (this.weather === 'rain') this.rain = this.makeRain();
  }

  /** How far a soldier can make out another one (m): weather limits the AI's eyesight. */
  visibility(): number {
    switch (this.weather) {
      case 'mist': return Math.max(120, Math.min(1000, 2.4 / Math.max(1e-5, (this.scene.fog as FogExp2).density) * 0.35));
      case 'overcast': return 700;
      case 'rain': return 350;
      default: return 1000;
    }
  }

  /** Rain: streaks in a 60 m box that follows the camera. */
  private makeRain(): LineSegments {
    const n = 5000;
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60;
      pos.set([x, y, z, x - this.rainVel.x * 0.08, y - this.rainVel.y * 0.08, z - this.rainVel.z * 0.08], i * 6);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    const m = new LineBasicMaterial({ color: 0xc4cbd0, transparent: true, opacity: 0.55, depthWrite: false });
    const rain = new LineSegments(g, m);
    rain.frustumCulled = false;
    rain.renderOrder = 5;
    this.scene.add(rain);
    return rain;
  }

  private rainSound = false;

  private updateWeather(dt: number, camera: Vector3): void {
    if (this.rain && !this.rainSound && audio.ready) {
      audio.setRain(0.85);
      this.rainSound = true;
    }
    if (this.mistFog > this.baseFog) {
      this.mistFog = Math.max(this.baseFog, this.mistFog - dt * (this.mistFog - this.baseFog) / 200);
      (this.scene.fog as FogExp2).density = this.mistFog;
    }
    if (this.rain) {
      this.rain.position.set(Math.floor(camera.x / 60) * 60, camera.y - 12, Math.floor(camera.z / 60) * 60);
      const a = this.rain.geometry.getAttribute('position') as Float32BufferAttribute;
      const p = a.array as Float32Array;
      const ox = camera.x - this.rain.position.x, oz = camera.z - this.rain.position.z;
      for (let i = 0; i < p.length; i += 6) {
        for (let k = 0; k < 2; k++) {
          p[i + k * 3] += this.rainVel.x * dt;
          p[i + k * 3 + 1] += this.rainVel.y * dt;
          p[i + k * 3 + 2] += this.rainVel.z * dt;
        }
        if (p[i + 1] < 0) {
          const x = ox + (Math.random() - 0.5) * 60, z = oz + (Math.random() - 0.5) * 60, y = 30;
          p[i] = x; p[i + 1] = y; p[i + 2] = z;
          p[i + 3] = x - this.rainVel.x * 0.08; p[i + 4] = y - this.rainVel.y * 0.08; p[i + 5] = z - this.rainVel.z * 0.08;
        }
      }
      a.needsUpdate = true;
    }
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
   * A shell crater: the collision height grid is dug out in a bowl `depth` deep and `radius` across with a low rim of
   * thrown-up sand, and the terrain chunks already built follow (TerrainRenderer.deform). Inside the play area only.
   */
  crater(x: number, z: number, radius: number, depth: number): void {
    const t = this.terrain;
    if (x < t.minX + radius || x > t.maxX - radius || z < t.minZ + radius || z > t.maxZ - radius) return;
    const rim = this.col.crater(x, z, radius, depth);
    this.terrainRenderer?.deform(x, z, rim);
  }

  /**
   * Call after the map's buildings and pads are placed. Builds the render terrain, water, roads and
   * vegetation. trees = explicit trees (with colliders) or null for procedurally streamed forest.
   */
  finalize(trees: TreeData[] | null, camera: Vector3, viewDistance = Infinity, extraTrees: TreeData[] = []): void {
    const t = this.terrain;
    this.col.measureSlope();
    this.weights = new WeightField(this.col);
    this.bareUnderBuildings();
    this.paintGround?.(this.weights, this.col);
    this.lodInstances = this.scene.children.filter((o) => o.userData.lodInstances).map((o) => o.userData.lodInstances as InstancedBuildings);
    this.terrainRenderer = new TerrainRenderer(this.scene, t, this.col, this.weights, viewDistance);
    this.terrainRenderer.prime(camera);
    const m = 600;
    this.water = new Water(this.scene, t.waterLevel, Math.max(20000, t.horizon * 2.4), t.waterColor, t.shallowColor === undefined ? undefined : {
      color: t.shallowColor, depthAt: (x, z) => this.terrainRenderer!.height(x, z),
      shore: t.palette?.sand,
      bounds: { minX: t.minX - m, maxX: t.maxX + m, minZ: t.minZ - m, maxZ: t.maxZ + m },
    });
    const clip = { minX: t.minX - t.margin, maxX: t.maxX + t.margin, minZ: t.minZ - t.margin, maxZ: t.maxZ + t.margin };
    buildRoads(this.scene, t.typedRoads, t.rails, this.heightAt, clip, Math.max(3, t.cell * 0.75));
    this.vegetation = new Vegetation(this.scene, t, this.heightAt, trees, extraTrees);
    this.grass = new Grass(this.scene, this.heightAt, this.weights);
  }

  /**
   * Grass would grow through building floors: under every building footprint (and a little round it, the
   * trodden yard) the grass weights go to bare earth. Runs before the terrain and the grass are built.
   */
  private bareUnderBuildings(): void {
    const wf = this.weights, col = this.col, t = this.terrain, cell = col.cell;
    if (!wf) return;
    for (const [x, z, fw, fd, yaw] of this.footprints) {
      const hx = fw / 2, hz = fd / 2, c = Math.cos(yaw), s = Math.sin(yaw);
      const r = Math.hypot(hx, hz) + cell;
      for (let j = Math.floor((z - r - t.minZ) / cell); j <= Math.ceil((z + r - t.minZ) / cell); j++) {
        for (let k = Math.floor((x - r - t.minX) / cell); k <= Math.ceil((x + r - t.minX) / cell); k++) {
          if (k < 0 || j < 0 || k >= col.cols || j >= col.rows) continue;
          const px = t.minX + k * cell - x, pz = t.minZ + j * cell - z;
          if (Math.abs(px * c - pz * s) > hx + cell * 0.6 || Math.abs(px * s + pz * c) > hz + cell * 0.6) continue;
          const o = (j * col.cols + k) * 8;
          wf.data[o + 4] = Math.min(255, wf.data[o + 4] + wf.data[o] + wf.data[o + 1] + wf.data[o + 2]);
          wf.data[o] = wf.data[o + 1] = wf.data[o + 2] = 0;
        }
      }
    }
  }

  /** Inside a building footprint (grown by margin)? */
  insideBuilding(x: number, z: number, margin = 0): boolean {
    for (const [fx, fz, fw, fd, yaw] of this.footprints) {
      const px = x - fx, pz = z - fz;
      if (px * px + pz * pz > (fw + fd) * (fw + fd) * 0.25 + margin * margin * 4 + 4) continue;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      if (Math.abs(px * c - pz * s) < fw / 2 + margin && Math.abs(px * s + pz * c) < fd / 2 + margin) return true;
    }
    return false;
  }

  /** Instanced authored buildings shown only near the camera (lod.ts). */
  private lodInstances: InstancedBuildings[] = [];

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
    this.updateWeather(dt, camera);
    // building levels of detail (lod.ts): authored models instanced near the camera, stand-ins beyond
    for (const l of this.lodInstances) l.update(camera);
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
    if (this.rainSound) audio.setRain(0);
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
    // Detach everything, so a stray reference to one object (a cached model, a closure) cannot keep the whole
    // battle's scene graph alive in memory.
    this.scene.clear();
  }
}
