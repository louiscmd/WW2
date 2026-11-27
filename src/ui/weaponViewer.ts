// Large 3D view of a weapon for the crate screen: the authored model (same mesh as in first person)
// under studio lighting with a reflection environment, turning slowly; drag to rotate.
import {
  ACESFilmicToneMapping, Box3, DirectionalLight, Group, HemisphereLight, Mesh, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { weaponModel } from '../world/models';

export class WeaponViewer {
  private renderer: WebGLRenderer | null = null;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 0.05, 20);
  private readonly holder = new Group();
  private id = '';
  private yaw = -0.5;
  private pitch = 0.18;
  private dist = 2;
  private spin = true;
  private raf = 0;
  private canvas: HTMLCanvasElement | null = null;
  private last = 0;
  private readonly off: (() => void)[] = [];

  constructor() {
    this.scene.add(this.holder);
    this.scene.add(new HemisphereLight(0xfff4e0, 0x2a2618, 0.5));
    const key = new DirectionalLight(0xfff1dc, 2.2);
    key.position.set(1.5, 3, 2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -1;
    key.shadow.camera.right = key.shadow.camera.top = 1;
    key.shadow.radius = 4;
    this.scene.add(key);
    const rim = new DirectionalLight(0xbcd0ff, 1.1);
    rim.position.set(-2, 1.2, -2.5);
    this.scene.add(rim);
    const floor = new Mesh(new PlaneGeometry(6, 6), new ShadowMaterial({ opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.16;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  /** Puts the viewer into a canvas element and starts drawing. */
  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this.canvas = canvas;
    if (!this.renderer) {
      this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
      this.renderer.outputColorSpace = SRGBColorSpace;
      this.renderer.toneMapping = ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = PCFSoftShadowMap;
      this.renderer.setClearColor(0x000000, 0);
      const pm = new PMREMGenerator(this.renderer);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.8;
      pm.dispose();
    }
    const el = this.renderer.domElement;
    el.className = canvas.className;
    canvas.replaceWith(el);
    this.canvas = el;
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent): void => {
      drag = { x: e.clientX, y: e.clientY };
      this.spin = false;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (!drag) return;
      this.yaw -= (e.clientX - drag.x) * 0.01;
      this.pitch = Math.max(-0.6, Math.min(0.9, this.pitch + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = (): void => {
      drag = null;
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      this.dist = Math.max(0.5, Math.min(4, this.dist * (e.deltaY > 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this.off.push(() => el.removeEventListener('pointerdown', down), () => el.removeEventListener('pointermove', move),
      () => el.removeEventListener('pointerup', up), () => el.removeEventListener('wheel', wheel));
    this.last = performance.now();
    const loop = (): void => {
      this.raf = requestAnimationFrame(loop);
      this.draw();
    };
    loop();
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    for (const f of this.off.splice(0)) f();
    this.canvas = null;
  }

  /** Shows a weapon; false if there is no authored model for it. */
  show(id: string): boolean {
    if (id === this.id) return this.holder.children.length > 0;
    this.id = id;
    this.holder.clear();
    const wm = weaponModel(id);
    if (!wm) return false;
    const g = wm.high;
    // centre the weapon on the turntable
    const box = new Box3().setFromObject(g);
    const c = box.getCenter(new Vector3());
    g.position.sub(c);
    g.traverse((o) => {
      o.castShadow = true;
    });
    this.holder.add(g);
    const size = box.getSize(new Vector3());
    this.dist = Math.max(size.x, size.y, size.z) * 1.45 + 0.12;
    this.spin = true;
    return true;
  }

  private draw(): void {
    const r = this.renderer, el = this.canvas;
    if (!r || !el || !el.isConnected) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.spin) this.yaw += dt * 0.35;
    const w = el.clientWidth, h = el.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (el.width !== Math.floor(w * dpr) || el.height !== Math.floor(h * dpr)) {
      r.setPixelRatio(dpr);
      r.setSize(w, h, false);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const cp = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * cp * this.dist, Math.sin(this.pitch) * this.dist, Math.cos(this.yaw) * cp * this.dist);
    this.camera.lookAt(0, 0, 0);
    r.render(this.scene, this.camera);
  }
}
