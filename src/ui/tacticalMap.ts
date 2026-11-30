// Tactical map: a period-style staff map rendered from the battle's real terrain (heights, water,
// forest, fields, built-up ground), with relief shading, contour lines, roads, railways and the
// building footprints placed by the map builder. On top: grid squares, objectives with their
// current owner, spawn points, supply crates, friendly units, enemies according to the realism
// setting, and the player. Zoom with the wheel, pan by dragging; on the deploy screen spawn points
// can be clicked.
import { settings } from '../core/settings';
import { clamp } from '../core/math';
import { Faction } from '../sim/ballistics';
import type { Battle } from '../game/battle';
import type { Combatant } from '../entities/types';
import type { Tank } from '../entities/tank';
import type { Aircraft } from '../entities/aircraft';
import type { Soldier } from '../entities/soldier';

const FRIEND = '#2457a6';
const ENEMY = '#b3262b';
const NEUTRAL = '#6b6658';
const INKC = '#2b261c';

export interface MapOptions {
  faction: Faction;
  /** Deploy screen: spawn points can be clicked. */
  pickSpawn?: (id: string) => void;
  selectedSpawn?: () => string | undefined;
  /** Smaller legend for the deploy screen. */
  compact?: boolean;
}

const baseCache = new WeakMap<Battle, HTMLCanvasElement>();

export class TacticalMap {
  private base: HTMLCanvasElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private g: CanvasRenderingContext2D | null = null;
  private opts: MapOptions = { faction: Faction.Poland };
  private cx = 0;
  private cz = 0;
  /** Metres per CSS pixel. */
  private mpp = 1;
  private raf = 0;
  private drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
  private hoverSpawn: string | null = null;
  private readonly off: (() => void)[] = [];
  private fitted = false;
  /** The user zoomed or panned: stop re-fitting when the canvas changes size. */
  private userMoved = false;
  private lastSize = '';

  constructor(private readonly b: Battle) {}

  get battle(): Battle {
    return this.b;
  }

  // ------------------------------------------------------------------------------------------
  // Base layer (built once per battle)
  // ------------------------------------------------------------------------------------------
  private buildBase(): HTMLCanvasElement {
    const cached = baseCache.get(this.b);
    if (cached) return cached;
    const t = this.b.world.terrain;
    const col = this.b.world.col;
    const wf = this.b.world.weights;
    const spanX = t.maxX - t.minX, spanZ = t.maxZ - t.minZ;
    const N = 1200;
    const W = spanX >= spanZ ? N : Math.round((N * spanX) / spanZ);
    const H = spanX >= spanZ ? Math.round((N * spanZ) / spanX) : N;
    const mpp = spanX / W;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const big = spanX > 8000;
    const contour = big ? 50 : spanX > 2000 ? 5 : 2.5;
    // Heights at pixel centres (bilinear on the collision grid).
    const hs = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) hs[y * W + x] = col.heightAt(t.minX + (x + 0.5) * mpp, t.minZ + (y + 0.5) * mpp);
    }
    const ch = (x: number, z: number, k: number): number => (wf ? wf.sample(x, z, k) : 0);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const wx = t.minX + (x + 0.5) * mpp, wz = t.minZ + (y + 0.5) * mpp;
        const h = hs[i];
        let r = 233, gg = 224, bb = 198; // paper
        if (h < t.waterLevel) {
          const deep = clamp((t.waterLevel - h) / 3, 0, 1);
          r = 158 - deep * 30; gg = 186 - deep * 25; bb = 200 - deep * 10;
        } else {
          const farm = ch(wx, wz, 1), forest = ch(wx, wz, 2), sand = ch(wx, wz, 3), dirt = ch(wx, wz, 4) + ch(wx, wz, 5), urban = ch(wx, wz, 6);
          const mix = (cr: number, cg: number, cb: number, k: number): void => {
            k = clamp(k, 0, 1);
            r += (cr - r) * k; gg += (cg - gg) * k; bb += (cb - bb) * k;
          };
          mix(226, 214, 168, farm * 0.8);
          mix(236, 222, 176, sand);
          mix(214, 201, 170, dirt * 0.6);
          mix(204, 196, 178, urban * 0.9);
          mix(150, 176, 128, forest > 0.35 ? 0.85 : forest * 1.6);
          // Relief shading: light from the north-west.
          const hx = hs[i + (x < W - 1 ? 1 : 0)] - hs[i - (x > 0 ? 1 : 0)];
          const hz = hs[i + (y < H - 1 ? W : 0)] - hs[i - (y > 0 ? W : 0)];
          const shade = clamp(1 - (hx + hz) * (big ? 0.004 : 0.06) / Math.max(mpp, 0.5), 0.78, 1.12);
          r *= shade; gg *= shade; bb *= shade;
          // Contours
          if (x < W - 1 && y < H - 1) {
            const a = Math.floor(h / contour);
            if (a !== Math.floor(hs[i + 1] / contour) || a !== Math.floor(hs[i + W] / contour)) {
              const major = Math.floor(h / (contour * 5)) !== Math.floor(hs[i + 1] / (contour * 5)) || Math.floor(h / (contour * 5)) !== Math.floor(hs[i + W] / (contour * 5));
              const k = major ? 0.55 : 0.3;
              r += (150 - r) * k; gg += (112 - gg) * k; bb += (70 - bb) * k;
            }
          }
        }
        // Shoreline
        if (h >= t.waterLevel && ((x > 0 && hs[i - 1] < t.waterLevel) || (y > 0 && hs[i - W] < t.waterLevel) || (x < W - 1 && hs[i + 1] < t.waterLevel) || (y < H - 1 && hs[i + W] < t.waterLevel))) {
          r = 70; gg = 104; bb = 128;
        }
        img.data[i * 4] = r;
        img.data[i * 4 + 1] = gg;
        img.data[i * 4 + 2] = bb;
        img.data[i * 4 + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const px = (wx: number): number => (wx - t.minX) / mpp, pz = (wz: number): number => (wz - t.minZ) / mpp;
    const lw = (m: number): number => Math.max(1, m / mpp);
    // Roads
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const road of t.typedRoads) {
      const pts = road.points;
      if (pts.length < 2) continue;
      g.beginPath();
      g.moveTo(px(pts[0].x), pz(pts[0].z));
      for (const p of pts.slice(1)) g.lineTo(px(p.x), pz(p.z));
      if (road.kind === 'dirt') {
        g.strokeStyle = 'rgba(120,86,50,0.85)';
        g.lineWidth = Math.max(1.2, lw(road.width) * 0.8);
        g.setLineDash([4, 3]);
        g.stroke();
        g.setLineDash([]);
      } else {
        g.strokeStyle = '#3a3026';
        g.lineWidth = lw(road.width) + 2;
        g.stroke();
        g.strokeStyle = road.kind === 'asphalt' ? '#c9573c' : '#d99a4e';
        g.lineWidth = lw(road.width);
        g.stroke();
      }
    }
    // Railways: black line with white ties
    for (const line of t.rails) {
      if (line.length < 2) continue;
      g.beginPath();
      g.moveTo(px(line[0].x), pz(line[0].z));
      for (const p of line.slice(1)) g.lineTo(px(p.x), pz(p.z));
      g.strokeStyle = '#1d1a16';
      g.lineWidth = Math.max(2.5, lw(3));
      g.stroke();
      g.strokeStyle = '#f2ead2';
      g.lineWidth = Math.max(1, lw(3) - 2);
      g.setLineDash([6, 6]);
      g.stroke();
      g.setLineDash([]);
    }
    // Buildings
    g.fillStyle = '#3f372d';
    for (const [x, z, w, d, yaw] of this.b.world.footprints) {
      g.save();
      g.translate(px(x), pz(z));
      g.rotate(-yaw);
      g.fillRect(-Math.max(1, w / mpp) / 2, -Math.max(1, d / mpp) / 2, Math.max(1.5, w / mpp), Math.max(1.5, d / mpp));
      g.restore();
    }
    baseCache.set(this.b, c);
    return c;
  }

  // ------------------------------------------------------------------------------------------
  // View
  // ------------------------------------------------------------------------------------------
  attach(canvas: HTMLCanvasElement, opts: MapOptions): void {
    this.detach();
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.opts = opts;
    this.base = this.buildBase();
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      this.userMoved = true;
      const r = canvas.getBoundingClientRect();
      const before = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      this.mpp = clamp(this.mpp * (e.deltaY > 0 ? 1.2 : 1 / 1.2), this.minMpp(), this.maxMpp());
      const after = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      this.cx += before.x - after.x;
      this.cz += before.z - after.z;
    };
    const onDown = (e: PointerEvent): void => {
      this.drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = this.userMoved = true;
        this.cx = this.drag.cx - dx * this.mpp;
        this.cz = this.drag.cz - dy * this.mpp;
      }
      this.hoverSpawn = this.spawnAt(e.clientX - r.left, e.clientY - r.top);
      canvas.style.cursor = this.hoverSpawn && this.opts.pickSpawn ? 'pointer' : this.drag ? 'grabbing' : 'grab';
    };
    const onUp = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      if (this.drag && !this.drag.moved && this.opts.pickSpawn) {
        const id = this.spawnAt(e.clientX - r.left, e.clientY - r.top);
        if (id) this.opts.pickSpawn(id);
      }
      this.drag = null;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    this.off.push(() => canvas.removeEventListener('wheel', onWheel), () => canvas.removeEventListener('pointerdown', onDown),
      () => canvas.removeEventListener('pointermove', onMove), () => canvas.removeEventListener('pointerup', onUp));
    const loop = (): void => {
      if (!this.canvas || !this.canvas.isConnected) {
        this.detach();
        return;
      }
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    for (const f of this.off.splice(0)) f();
    this.canvas = null;
    this.g = null;
  }

  /**
   * Fits the view: the whole play area, or (deploy screen) the area around the spawn points and
   * objectives, which is where the decision is made.
   */
  fit(): void {
    const t = this.b.world.terrain;
    const c = this.canvas;
    if (!c || !c.clientWidth) return;
    let x0 = t.minX, x1 = t.maxX, z0 = t.minZ, z1 = t.maxZ;
    if (this.opts.compact && this.b.scenario.mode !== 'aircraft') {
      const pts = [...this.b.spawns.map((s) => s.pos), ...this.b.mission.captures.map((o) => o.zone!.def)];
      if (pts.length) {
        x0 = Math.min(...pts.map((p) => p.x)) - 60;
        x1 = Math.max(...pts.map((p) => p.x)) + 60;
        z0 = Math.min(...pts.map((p) => p.z)) - 60;
        z1 = Math.max(...pts.map((p) => p.z)) + 60;
      }
    }
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    this.mpp = clamp(Math.max((x1 - x0) / c.clientWidth, (z1 - z0) / c.clientHeight) * 1.04, this.minMpp(), this.maxMpp());
    this.fitted = true;
    this.userMoved = false;
  }

  /** Centre on a point at a zoom suitable for local orientation. */
  focus(x: number, z: number, mpp?: number): void {
    this.cx = x;
    this.cz = z;
    if (mpp) this.mpp = clamp(mpp, this.minMpp(), this.maxMpp());
  }

  zoomBy(f: number): void {
    this.mpp = clamp(this.mpp * f, this.minMpp(), this.maxMpp());
  }

  private minMpp(): number {
    return (this.b.world.terrain.maxX - this.b.world.terrain.minX) > 8000 ? 2 : 0.15;
  }

  private maxMpp(): number {
    const t = this.b.world.terrain;
    return Math.max(t.maxX - t.minX, t.maxZ - t.minZ) / 300;
  }

  private toWorld(sx: number, sy: number): { x: number; z: number } {
    const c = this.canvas!;
    return { x: this.cx + (sx - c.clientWidth / 2) * this.mpp, z: this.cz + (sy - c.clientHeight / 2) * this.mpp };
  }

  private sx(x: number): number {
    return this.canvas!.clientWidth / 2 + (x - this.cx) / this.mpp;
  }

  private sy(z: number): number {
    return this.canvas!.clientHeight / 2 + (z - this.cz) / this.mpp;
  }

  private spawnAt(sx: number, sy: number): string | null {
    for (const sp of this.b.spawnsFor(this.opts.faction)) {
      if (Math.hypot(this.sx(sp.pos.x) - sx, this.sy(sp.pos.z) - sy) < 13) return sp.def.id;
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // Drawing
  // ------------------------------------------------------------------------------------------
  private draw(): void {
    const c = this.canvas!, g = this.g!;
    const b = this.b;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    // Fit once the canvas has a size, and again when it changes size while untouched.
    const size = `${W}x${H}`;
    if (W > 0 && (!this.fitted || (size !== this.lastSize && !this.userMoved))) this.fit();
    this.lastSize = size;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#cfc5a6';
    g.fillRect(0, 0, W, H);
    // Base map
    const t = b.world.terrain;
    const base = this.base!;
    g.imageSmoothingEnabled = true;
    g.drawImage(base, this.sx(t.minX), this.sy(t.minZ), (t.maxX - t.minX) / this.mpp, (t.maxZ - t.minZ) / this.mpp);
    this.grid(W, H);
    const f = this.opts.faction;
    const rel = (o: Faction): string => (o === f ? FRIEND : o === Faction.None ? NEUTRAL : ENEMY);
    // Objectives
    const active = b.mission.activeCapture;
    b.mission.captures.forEach((o, i) => {
      const z = o.zone!;
      const x = this.sx(z.def.x), y = this.sy(z.def.z);
      const r = Math.max(9, z.def.radius / this.mpp);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = `${rel(z.owner)}33`;
      g.fill();
      g.lineWidth = o === active ? 3 : 1.5;
      g.strokeStyle = rel(z.owner);
      g.setLineDash(o === active ? [] : [5, 4]);
      g.stroke();
      g.setLineDash([]);
      this.label(`${String.fromCharCode(65 + i)}  ${z.def.name}`, x, y - r - 9, 12, rel(z.owner), true);
    });
    // Air map targets
    if (b.scenario.mode === 'aircraft') {
      for (const rw of b.runways) {
        const x = this.sx(rw.rw.x), y = this.sy(rw.rw.z);
        this.label(`✈ ${rw.name}`, x, y - 12, 11, rel(rw.faction), true);
      }
    }
    // Supply crates
    for (const cr of b.crates) {
      const x = this.sx(cr.pos.x), y = this.sy(cr.pos.z);
      g.fillStyle = cr.faction === f ? '#7a5c2e' : '#8c7d68';
      g.strokeStyle = INKC;
      g.fillRect(x - 4, y - 3, 8, 6);
      g.strokeRect(x - 4.5, y - 3.5, 9, 7);
    }
    // Spawn points (own side)
    const selected = this.opts.selectedSpawn?.();
    for (const sp of b.spawnsFor(f)) {
      const ok = b.spawnStatus(sp, f).ok;
      const x = this.sx(sp.pos.x), y = this.sy(sp.pos.z);
      const sel = sp.def.id === selected, hov = sp.def.id === this.hoverSpawn && !!this.opts.pickSpawn;
      g.lineWidth = sel ? 3 : 1.5;
      g.strokeStyle = ok ? FRIEND : NEUTRAL;
      g.fillStyle = ok ? (sel ? '#f0d38a' : '#e9eef7') : 'rgba(200,196,184,0.8)';
      g.beginPath();
      g.rect(x - 8, y - 8, 16, 16);
      g.fill();
      g.stroke();
      // Flag
      g.fillStyle = ok ? FRIEND : NEUTRAL;
      g.fillRect(x - 3, y - 5, 1.5, 10);
      g.beginPath();
      g.moveTo(x - 1.5, y - 5);
      g.lineTo(x + 5, y - 2.5);
      g.lineTo(x - 1.5, y);
      g.fill();
      if (!ok) {
        g.strokeStyle = ENEMY;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 6, y - 6);
        g.lineTo(x + 6, y + 6);
        g.stroke();
      }
      if (sel || hov || (!this.opts.compact && this.mpp < 1.5)) this.label(sp.def.name, x, y + 17, 11, ok ? FRIEND : NEUTRAL, sel || hov);
    }
    // Units
    for (const s of b.soldiers) {
      if (!s.alive || s.inVehicle || s.faction !== f || s.isPlayer) continue;
      this.unit(s, FRIEND);
    }
    for (const tk of b.tanks) if (tk.alive && tk.faction === f && tk !== b.playerTank) this.unit(tk, FRIEND);
    for (const a of b.aircraft) if (a.alive && a.faction === f && a !== b.playerAircraft) this.unit(a, FRIEND);
    for (const gun of b.aaGuns) if (gun.alive && gun.faction === f) this.unit(gun, FRIEND);
    const mode = settings.realismOptions.enemyMarkers;
    if (mode === 'all') {
      for (const c2 of b.combatants()) if (c2.alive && c2.faction !== f && c2.faction !== Faction.None) this.unit(c2, ENEMY);
    } else if (mode === 'detected') {
      for (const [c2, k] of b.knownEnemies(f)) {
        if (k.age < 1) this.unit(c2, ENEMY);
        else {
          // Last known position, fading with age.
          const x = this.sx(k.pos.x), y = this.sy(k.pos.z);
          g.globalAlpha = clamp(1 - k.age / 45, 0.2, 0.8);
          g.strokeStyle = ENEMY;
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(x, y, 6, 0, Math.PI * 2);
          g.stroke();
          this.label('?', x, y, 10, ENEMY, true);
          g.globalAlpha = 1;
        }
      }
    }
    // Online: friends (real players on our side) with their callsigns
    if (b.net) {
      for (const fr of b.net.friends(f)) {
        const x = this.sx(fr.pos.x), y = this.sy(fr.pos.z);
        g.fillStyle = '#2f7fd0';
        g.strokeStyle = INKC;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(x, y - 8);
        g.lineTo(x + 8, y);
        g.lineTo(x, y + 8);
        g.lineTo(x - 8, y);
        g.closePath();
        g.fill();
        g.stroke();
        this.label(fr.name, x, y - 16, 12, '#1d5a9e', true);
      }
    }
    // Player
    const me = b.playerSoldier && !b.playerSoldier.inVehicle ? b.playerSoldier : b.playerTank ?? b.playerAircraft;
    if (me && me.alive) {
      const p = me.center;
      const fwd = me.kind === 'soldier' ? (me as Soldier).forwardFlat() : me.kind === 'tank' ? (me as Tank).forward() : (me as Aircraft).forward();
      const ang = Math.atan2(fwd.x, -fwd.z);
      const x = this.sx(p.x), y = this.sy(p.z);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = '#f0c040';
      g.strokeStyle = INKC;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, -11);
      g.lineTo(7, 8);
      g.lineTo(0, 4);
      g.lineTo(-7, 8);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
    this.legend(W, H);
    this.scaleBar(W, H);
  }

  private grid(W: number, H: number): void {
    const g = this.g!;
    const t = this.b.world.terrain;
    const span = t.maxX - t.minX;
    const step = span > 8000 ? 2000 : span > 2000 ? 200 : 100;
    g.strokeStyle = 'rgba(60,50,35,0.28)';
    g.lineWidth = 1;
    g.font = `11px "Courier New", monospace`;
    g.fillStyle = 'rgba(43,38,28,0.8)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let x = t.minX, i = 0; x <= t.maxX; x += step, i++) {
      const sx = this.sx(x);
      if (sx < -2 || sx > W + 2) continue;
      g.beginPath();
      g.moveTo(sx, Math.max(0, this.sy(t.minZ)));
      g.lineTo(sx, Math.min(H, this.sy(t.maxZ)));
      g.stroke();
      const cx = this.sx(x + step / 2);
      if (x + step <= t.maxX + 1 && cx > 10 && cx < W - 10) g.fillText(String.fromCharCode(65 + (i % 26)), cx, Math.max(10, this.sy(t.minZ) + 10));
    }
    for (let z = t.minZ, j = 1; z <= t.maxZ; z += step, j++) {
      const sy = this.sy(z);
      if (sy < -2 || sy > H + 2) continue;
      g.beginPath();
      g.moveTo(Math.max(0, this.sx(t.minX)), sy);
      g.lineTo(Math.min(W, this.sx(t.maxX)), sy);
      g.stroke();
      const cy = this.sy(z + step / 2);
      if (z + step <= t.maxZ + 1 && cy > 10 && cy < H - 10) g.fillText(String(j), Math.max(12, this.sx(t.minX) + 12), cy);
    }
  }

  private unit(c: Combatant, color: string): void {
    const g = this.g!;
    const x = this.sx(c.center.x), y = this.sy(c.center.z);
    if (x < -20 || y < -20 || x > this.canvas!.clientWidth + 20 || y > this.canvas!.clientHeight + 20) return;
    g.fillStyle = color;
    g.strokeStyle = '#f4efe0';
    g.lineWidth = 1;
    if (c.kind === 'soldier') {
      g.beginPath();
      g.arc(x, y, 3.2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    } else if (c.kind === 'tank') {
      const tk = c as Tank;
      g.save();
      g.translate(x, y);
      g.rotate(-tk.yaw);
      g.fillRect(-4.5, -6.5, 9, 13);
      g.strokeRect(-4.5, -6.5, 9, 13);
      g.fillRect(-1, -12, 2, 7);
      g.restore();
    } else if (c.kind === 'aircraft') {
      const a = c as Aircraft;
      const fwd = a.forward();
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(fwd.x, -fwd.z));
      g.beginPath();
      g.moveTo(0, -8);
      g.lineTo(1.5, -2);
      g.lineTo(8, 0);
      g.lineTo(1.5, 1.5);
      g.lineTo(1, 6);
      g.lineTo(3, 8);
      g.lineTo(-3, 8);
      g.lineTo(-1, 6);
      g.lineTo(-1.5, 1.5);
      g.lineTo(-8, 0);
      g.lineTo(-1.5, -2);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    } else {
      g.beginPath();
      g.moveTo(x, y - 6);
      g.lineTo(x + 5.5, y + 4);
      g.lineTo(x - 5.5, y + 4);
      g.closePath();
      g.fill();
      g.stroke();
    }
  }

  private label(text: string, x: number, y: number, size: number, color: string, bold = false): void {
    const g = this.g!;
    g.font = `${bold ? 'bold ' : ''}${size}px "Courier New", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(240,234,214,0.85)';
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  private scaleBar(W: number, H: number): void {
    const g = this.g!;
    const target = 120 * this.mpp;
    const pow = Math.pow(10, Math.floor(Math.log10(target)));
    const nice = [1, 2, 5, 10].map((k) => k * pow).reduce((a, b2) => (Math.abs(b2 - target) < Math.abs(a - target) ? b2 : a));
    const px = nice / this.mpp;
    const x = 18, y = H - 22;
    g.fillStyle = 'rgba(240,234,214,0.85)';
    g.fillRect(x - 6, y - 18, px + 60, 30);
    g.fillStyle = INKC;
    g.fillRect(x, y, px, 3);
    g.fillRect(x, y - 5, 1.5, 8);
    g.fillRect(x + px - 1.5, y - 5, 1.5, 8);
    g.font = '11px "Courier New", monospace';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, x + px + 6, y + 1);
    // North arrow
    g.textAlign = 'center';
    g.font = 'bold 13px "Courier New", monospace';
    g.fillText('N', W - 26, 22);
    g.beginPath();
    g.moveTo(W - 26, 30);
    g.lineTo(W - 21, 44);
    g.lineTo(W - 26, 40);
    g.lineTo(W - 31, 44);
    g.closePath();
    g.fill();
  }

  private legend(W: number, H: number): void {
    const g = this.g!;
    const compact = !!this.opts.compact;
    const rows: [string, (x: number, y: number) => void][] = [
      ['You', (x, y) => { g.fillStyle = '#f0c040'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 4, y + 5); g.lineTo(x - 4, y + 5); g.fill(); }],
      ['Friendly infantry', (x, y) => { g.fillStyle = FRIEND; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); }],
      ['Friendly vehicle', (x, y) => { g.fillStyle = FRIEND; g.fillRect(x - 4, y - 5, 8, 10); }],
      [settings.realismOptions.enemyMarkers === 'all' ? 'Enemy' : settings.realismOptions.enemyMarkers === 'detected' ? 'Enemy (seen / reported)' : 'Enemies not shown', (x, y) => { g.fillStyle = ENEMY; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); }],
      ['Objective', (x, y) => { g.strokeStyle = NEUTRAL; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 5, 0, 7); g.stroke(); }],
      ['Spawn point', (x, y) => { g.strokeStyle = FRIEND; g.lineWidth = 1.5; g.strokeRect(x - 5, y - 5, 10, 10); }],
      ['Supply crate', (x, y) => { g.fillStyle = '#7a5c2e'; g.fillRect(x - 4, y - 3, 8, 6); }],
    ];
    if (compact) {
      rows.splice(2, 1);
      rows.splice(0, 1);
    } else {
      rows.push(
        ['Forest', (x, y) => { g.fillStyle = 'rgb(150,176,128)'; g.fillRect(x - 6, y - 4, 12, 8); }],
        ['Water', (x, y) => { g.fillStyle = 'rgb(150,180,196)'; g.fillRect(x - 6, y - 4, 12, 8); }],
        ['Buildings', (x, y) => { g.fillStyle = '#3f372d'; g.fillRect(x - 4, y - 4, 8, 8); }],
        ['Paved road', (x, y) => { g.fillStyle = '#c9573c'; g.fillRect(x - 7, y - 1.5, 14, 3); }],
        ['Dirt track', (x, y) => { g.fillStyle = 'rgb(120,86,50)'; g.fillRect(x - 7, y - 1, 4, 2); g.fillRect(x - 1, y - 1, 4, 2); g.fillRect(x + 5, y - 1, 3, 2); }],
        ['Railway', (x, y) => { g.fillStyle = '#1d1a16'; g.fillRect(x - 7, y - 1.5, 14, 3); }],
      );
    }
    const lh = 17, w = 196, h = rows.length * lh + 14 + (compact ? 0 : 16);
    const x0 = W - w - 12, y0 = H - h - 12;
    g.fillStyle = 'rgba(240,234,214,0.9)';
    g.fillRect(x0, y0, w, h);
    g.strokeStyle = 'rgba(43,38,28,0.6)';
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
    rows.forEach(([text, icon], i) => {
      const y = y0 + 14 + i * lh;
      icon(x0 + 16, y);
      g.fillStyle = INKC;
      g.font = '11px "Courier New", monospace';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(text, x0 + 30, y);
    });
    if (!compact) {
      const span = this.b.world.terrain.maxX - this.b.world.terrain.minX;
      g.fillStyle = 'rgba(43,38,28,0.75)';
      g.fillText(`Contours every ${span > 8000 ? 50 : span > 2000 ? 5 : 2.5} m`, x0 + 10, y0 + h - 12);
    }
  }
}
