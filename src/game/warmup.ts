// Loading-screen warm-up: everything that used to make the first half-minute of a battle stutter is done here,
// behind the loading picture, so the battle runs smoothly from the first frame it shows.
//
//  - the emplaced guns' authored models are awaited and swapped in (they used to pop in, and compile, mid-battle);
//  - the battle runs a few seconds hidden and silent (the first boats under way, the first spawns, the crowd's
//    impostors baked, the AI and physics code compiled by the JavaScript engine);
//  - every material in the scene, and a copy of every loaded model (tanks, boats, vehicles, weapons that appear
//    later), is compiled into its shader program, with KHR_parallel_shader_compile where the GPU has it;
//  - every texture is uploaded;
//  - frames are drawn, with shadows, from the overview and from every spawn point (terrain, trees and grass
//    streamed in for each), so the GPU has every buffer and every shadow program before the first real frame.
import { Camera, Mesh, Object3D, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer } from 'three';
import { audio } from '../core/audio';
import { loadEmplacedModels } from '../entities/emplacedGun';
import { firstPersonTemplates, warmupTemplates } from '../world/models';
import type { Battle } from './battle';

/** Seconds of battle run hidden while loading (at 30 Hz). */
export const PRE_RUN_S = 3;

export type WarmProgress = (p: number, step: string) => void;

/** Lets the loading screen repaint (also in a hidden tab, where animation frames stop). */
const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Thrown inside the warm-up when another battle was started meanwhile (caught at its end, never escapes). */
class WarmupCancelled extends Error {}

/** The battle whose hidden pre-run holds the sound off (a cancelled warm-up never turns a newer one's back on). */
let quietHolder: Battle | null = null;

/** Every texture a material uses. */
function texturesOf(o: Object3D, out: Set<Texture>): void {
  o.traverse((x) => {
    const mats = (x as Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      for (const v of Object.values(m)) if (v && (v as Texture).isTexture) out.add(v as Texture);
      const u = (m as { uniforms?: Record<string, { value: unknown }> }).uniforms;
      if (u) for (const k in u) {
        const v = u[k]?.value;
        if (v && (v as Texture).isTexture) out.add(v as Texture);
      }
    }
  });
}

/** compileAsync where the renderer has it (parallel compile on the GPU driver), compile otherwise. */
async function compile(renderer: WebGLRenderer, scene: Object3D, camera: Camera, target: Scene): Promise<void> {
  const r = renderer as WebGLRenderer & { compileAsync?: (s: Object3D, c: Camera, t?: Scene) => Promise<unknown> };
  try {
    if (r.compileAsync) await r.compileAsync(scene, camera, target);
    else renderer.compile(scene, camera, target);
  } catch (e) {
    console.warn('[warmup] compile failed', e);
  }
}

/** Where the camera looks over the battle while the player picks his spawn (main.ts does the same). */
export function overviewCamera(b: Battle, cam: PerspectiveCamera, t = b.time * 0.05): void {
  const z = b.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
  const y = b.world.col.heightAt(z.x, z.z);
  const air = b.scenario.mode === 'aircraft';
  const r = air ? 900 : 90;
  cam.position.set(z.x + Math.cos(t) * r, y + (air ? 2600 : 35), z.z + Math.sin(t) * r);
  cam.lookAt(z.x, y, z.z);
  cam.updateMatrixWorld();
}

/**
 * Runs the warm-up, reporting progress from `p0` to `p1`. `camera` is the game camera (its aspect and planes are
 * used; it is left on the overview).
 */
export async function warmUp(b: Battle, renderer: WebGLRenderer, camera: PerspectiveCamera, progress: WarmProgress, p0 = 0.72, p1 = 0.97, extra: { scene: Scene; camera: Camera }[] = [], alive: () => boolean = () => true): Promise<void> {
  try {
    await warmUpSteps(b, renderer, camera, progress, p0, p1, extra, alive);
  } catch (e) {
    if (!(e instanceof WarmupCancelled)) throw e;
  }
}

async function warmUpSteps(b: Battle, renderer: WebGLRenderer, camera: PerspectiveCamera, progress: WarmProgress, p0: number, p1: number, extra: { scene: Scene; camera: Camera }[], alive: () => boolean): Promise<void> {
  // every pause is also where a superseded warm-up stops (it must not go on stepping and drawing a disposed battle)
  const breathe = async (): Promise<void> => {
    await pause();
    if (!alive()) throw new WarmupCancelled();
  };
  const progressIf: WarmProgress = (p, step) => {
    if (alive()) progress(p, step);
  };
  const at = (f: number): number => p0 + (p1 - p0) * f;
  const scene = b.world.scene;
  const air = b.scenario.mode === 'aircraft';
  const near = air ? 0.35 : 0.08, far = air ? 110000 : 24000;
  const cam = camera.clone();
  cam.near = near;
  cam.far = far;
  cam.updateProjectionMatrix();

  // 1. the emplaced guns' models
  progressIf(at(0), 'Guns and crews');
  await breathe();
  try {
    await Promise.race([loadEmplacedModels(), new Promise((r) => setTimeout(r, 8000))]);
  } catch {
    // the procedural stand-ins stay
  }
  for (const g of b.emplaced) g.refreshModel();

  // 2. a few seconds of the battle, hidden and silent
  overviewCamera(b, cam, 0);
  const fwd = new Vector3();
  quietHolder = b;
  audio.quiet = true;
  try {
    // (not online: the players of a room must share one clock)
    const steps = b.net ? 0 : Math.round(PRE_RUN_S * 30);
    for (let i = 0; i < steps; i++) {
      audio.setListener(cam.position, cam.getWorldDirection(fwd));
      b.update(1 / 30);
      if (i % 6 === 5) {
        progressIf(at(0.05 + 0.35 * (i / steps)), 'Opening moves');
        await breathe();
      }
    }
  } catch (e) {
    if (e instanceof WarmupCancelled) throw e;
    console.warn('[warmup] pre-run failed', e);
  } finally {
    if (quietHolder === b) {
      quietHolder = null;
      audio.quiet = false;
    }
  }

  // 3. shaders: the scene as it is now, and a copy of every model that may still appear (each compiled against the
  // world's own lights and fog, so the programs are the ones the battle will ask for)
  progressIf(at(0.42), 'Compiling shaders');
  await breathe();
  b.world.update(0, cam.position, cam.position, far);
  await compile(renderer, scene, cam, scene);
  if (!alive()) throw new WarmupCancelled();
  progressIf(at(0.55), 'Compiling shaders');
  await breathe();
  const zoo = new Scene();
  for (const t of warmupTemplates()) zoo.add(t);
  await compile(renderer, zoo, cam, scene);
  if (!alive()) throw new WarmupCancelled();
  // the first-person view: with the world's environment map (it takes it every frame in play) and a copy of every
  // weapon and of the soldier in it, so the gun and arms the player deploys with are not compiled on his first frame
  for (const x of extra) {
    const env = x.scene.environment;
    x.scene.environment = scene.environment;
    const guns = firstPersonTemplates();
    for (const gun of guns) x.scene.add(gun);
    try {
      await compile(renderer, x.scene, x.camera, x.scene);
    } finally {
      for (const gun of guns) x.scene.remove(gun);
      x.scene.environment = env;
    }
  }
  if (!alive()) throw new WarmupCancelled();

  // 4. textures
  progressIf(at(0.65), 'Uploading textures');
  await breathe();
  const tex = new Set<Texture>();
  texturesOf(scene, tex);
  texturesOf(zoo, tex);
  for (const x of extra) texturesOf(x.scene, tex);
  let n = 0;
  for (const t of tex) {
    try {
      renderer.initTexture(t);
    } catch {
      // a texture without its image yet: uploaded when it is first drawn
    }
    if (++n % 24 === 0) await breathe();
  }

  // 5. frames from the places the camera will be: every spawn point (the player's side last but one), then the
  // overview the deploy screen shows. Each spot streams its terrain, trees and grass before it is drawn.
  const spots: Vector3[] = [];
  for (const s of b.spawns) spots.push(new Vector3(s.pos.x, s.pos.y + 1.7, s.pos.z));
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const look = new Vector3();
  const zone = b.mission.activeCapture?.zone?.def ?? { x: 0, z: 0 };
  const frame = (): void => {
    b.world.update(1 / 60, cam.position, cam.position, far);
    // the terrain streams within a time budget per frame: give it all it needs here
    b.world.terrainRenderer?.update(cam.position, 1e9);
    renderer.render(scene, cam);
  };
  for (let i = 0; i < spots.length; i++) {
    cam.position.copy(spots[i]);
    // four headings, so what is behind the spawn is drawn too
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      look.set(spots[i].x + Math.sin(a) * 50, spots[i].y - 2, spots[i].z - Math.cos(a) * 50);
      if (k === 0) look.set(zone.x, spots[i].y, zone.z);
      cam.lookAt(look);
      cam.updateMatrixWorld();
      frame();
    }
    progressIf(at(0.72 + 0.22 * ((i + 1) / Math.max(1, spots.length))), 'Warming up');
    await breathe();
  }
  // the zoo once in view (front of the overview), so its buffers are uploaded too
  overviewCamera(b, cam, 0);
  const ahead = cam.getWorldDirection(new Vector3()).multiplyScalar(40).add(cam.position);
  for (const c of zoo.children) {
    c.position.copy(ahead);
    c.traverse((o) => {
      o.frustumCulled = false;
    });
  }
  scene.add(zoo);
  try {
    frame();
  } finally {
    scene.remove(zoo);
  }
  for (let k = 0; k < 4; k++) {
    overviewCamera(b, cam, k * 1.5);
    frame();
  }
  overviewCamera(b, cam, b.time * 0.05);
  frame();
  // wait for the GPU to finish all of it
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  camera.position.copy(cam.position);
  camera.quaternion.copy(cam.quaternion);
  camera.updateMatrixWorld();
  progressIf(at(1), 'Warming up');
  await breathe();
}
