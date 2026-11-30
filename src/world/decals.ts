// Bullet holes, dents, scorch and blood marks.
//
// World decals (walls, floors, ground, static objects) are one InstancedMesh with a procedural texture
// atlas: one draw call however long the battle runs. They live in a ring buffer with a fixed cap; once it
// is full the oldest marks fade out over the next few dozen hits instead of vanishing, so long battles stay
// fast. Each mark is a small quad lying on the hit surface, lifted a few millimetres along the normal and
// drawn with a polygon offset (no z-fighting), moved onto the drawn surface along the bullet's line and
// shrunk until that surface carries on all round it (never dropped: every hit on a drawn face leaves a mark).
//
// Marks on moving things (soldiers, their ragdolls, tanks, vehicles) are small meshes parented to the bone
// or part that was hit, so a stain stays on the uniform when the body falls and a dent stays on a turret
// as it turns. They come from a small pool with a cap per object and an overall cap; marks whose object
// has left the scene are returned to the pool.
import {
  BufferAttribute, CanvasTexture, Color, DataTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, LOD, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, Raycaster, RGBAFormat, Scene, SkinnedMesh, SRGBColorSpace, Texture,
  Vector3,
} from 'three';
import { audio } from '../core/audio';
import { quality } from '../core/quality';
import type { Collider, CollisionWorld } from './collision';
import { SurfaceIndex, type SurfaceHit } from './surfaceIndex';

/** Atlas cells (4 x 4). */
export const DecalCell = {
  brickA: 0, brickB: 1, concreteA: 2, concreteB: 3, woodA: 4, woodB: 5, steelA: 6, steelB: 7,
  glassA: 8, glassB: 9, earth: 10, sandbag: 11, bloodCloth: 12, bloodDrops: 13, bloodPool: 14, scorch: 15,
} as const;
type Cell = (typeof DecalCell)[keyof typeof DecalCell];

const GRID = 4;
const CELL_PX = 128;
/** Oldest marks fade over this many newer ones once the ring is full. */
const FADE = 48;
/** Moving-object marks: overall cap, and per object (soldier / vehicle). */
const ATTACHED_MAX = 160;
const PER_SOLDIER = 4;
const PER_VEHICLE = 18;
/** Marks are not made this far from the camera (nobody sees them, and they would push out near ones). */
const WORLD_RANGE = 320;
const ATTACH_RANGE = 160;
/** A mark narrower than this many metres per metre of distance (under ~1 pixel at 1080p) is not drawn. */
const MARK_PIXEL = 0.0012;
/**
 * Building collision boxes can sit a few centimetres inside the drawn facade (cladding, render, mouldings),
 * so a mark placed on the box face can lie a few centimetres behind the visible surface. Marks on structures are
 * therefore drawn with this depth bias (m, along the view ray: the mark keeps its place on screen and wins
 * the depth test against a surface up to this far in front of it). Ground marks get none, so blood under
 * a body never shows through the body. Back faces are culled, so a mark never shows through a wall.
 */
const SURFACE_BIAS = 0.08;
/**
 * A mark moved onto the drawn surface (see SurfaceIndex) needs only a little bias. The bullet's line is
 * searched this far before the box hit (a panel or a curved tank in front of its box) and this far behind
 * it (a box standing proud of the drawn wall).
 */
const SNAP_BIAS = 0.015;
const SNAP_BACK = 0.8;
/** (Kit roof slabs and plank boxes stand up to ~0.7 m proud of the drawn eave or wall.) */
const SNAP_AHEAD = 0.8;
/** The fallback cast that accepts faces turned either way stops this far past the box hit (not the wall's back). */
const SNAP_AHEAD_ANY = 0.12;
/** Depth bias of marks on soldiers and vehicles (see the attached material). */
const ATTACH_BIAS = 0.035;
/**
 * A mark on a drawn surface is shrunk (by this factor a step, up to FIT_STEPS times) until the surface
 * carries on all round it, then made at no less than MIN_MARK of its size: a bullet that met a drawn face
 * always leaves a mark there, if only a small one at a board's edge.
 */
const FIT_SHRINK = 0.7;
const FIT_STEPS = 3;
const MIN_MARK = 0.3;
/**
 * Hit boxes of tanks and vehicles are simpler than the drawn hull: a mudguard, a bonnet or a sloped plate
 * can stand this far in front of the box the bullet met (m), so the cast for the drawn surface starts there.
 */
const ATTACH_BACK = 1.2;

// ---------------------------------------------------------------------------------------------
// Atlas

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx2 = CanvasRenderingContext2D;

/** Irregular closed blob around (0,0). */
function blob(g: Ctx2, r: number, rough: number, rnd: () => number, points = 18): void {
  g.beginPath();
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * Math.PI * 2;
    const rr = r * (1 - rough * 0.5 + rough * rnd());
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

function radial(g: Ctx2, r: number, inner: string, outer: string): void {
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
}

function drawCell(g: Ctx2, cell: Cell, rnd: () => number): void {
  const R = CELL_PX * 0.42; // keep a margin so mipmaps do not bleed between cells
  switch (cell) {
    case DecalCell.brickA:
    case DecalCell.brickB: {
      // plaster spalled off around the hole: a pale dust ring, the brick showing, a dark hole
      radial(g, R, 'rgba(200,190,170,0.45)', 'rgba(200,190,170,0)');
      blob(g, R, 0.3, rnd);
      g.fill();
      // the broken face of the brick, shaded darker towards the hole (it is a shallow crater)
      radial(g, R * (cell === DecalCell.brickA ? 0.55 : 0.68), 'rgba(70,32,22,0.98)', cell === DecalCell.brickA ? 'rgba(128,62,44,0.97)' : 'rgba(146,74,52,0.97)');
      blob(g, R * (cell === DecalCell.brickA ? 0.55 : 0.68), 0.55, rnd, 14);
      g.fill();
      for (let i = 0; i < 14; i++) {
        g.fillStyle = `rgba(${90 + rnd() * 40},${40 + rnd() * 20},${30 + rnd() * 10},0.9)`;
        const a = rnd() * 6.28, d = rnd() * R * 0.5;
        g.fillRect(Math.cos(a) * d, Math.sin(a) * d, 2 + rnd() * 5, 2 + rnd() * 4);
      }
      radial(g, R * 0.2, 'rgba(18,12,10,1)', 'rgba(40,22,16,0.6)');
      blob(g, R * 0.2, 0.4, rnd, 10);
      g.fill();
      break;
    }
    case DecalCell.concreteA:
    case DecalCell.concreteB: {
      radial(g, R * 0.9, 'rgba(165,163,155,0.4)', 'rgba(165,163,155,0)');
      blob(g, R * 0.9, 0.3, rnd);
      g.fill();
      g.fillStyle = 'rgba(96,95,90,0.92)';
      blob(g, R * (cell === DecalCell.concreteA ? 0.42 : 0.5), 0.5, rnd, 12);
      g.fill();
      g.strokeStyle = 'rgba(185,182,172,0.7)';
      g.lineWidth = 2;
      blob(g, R * 0.46, 0.4, rnd, 12);
      g.stroke();
      radial(g, R * 0.16, 'rgba(25,25,24,1)', 'rgba(50,50,48,0.7)');
      blob(g, R * 0.16, 0.3, rnd, 9);
      g.fill();
      break;
    }
    case DecalCell.woodA:
    case DecalCell.woodB: {
      // splinters run along the grain (cell y)
      for (let i = 0; i < 16; i++) {
        const x = (rnd() - 0.5) * R * 0.5, len = R * (0.3 + rnd() * 0.65), w = 1 + rnd() * 3;
        const up = rnd() < 0.5 ? -1 : 1;
        g.fillStyle = `rgba(${175 + rnd() * 40},${135 + rnd() * 30},${85 + rnd() * 25},0.92)`;
        g.beginPath();
        g.moveTo(x - w, 0);
        g.lineTo(x + w, 0);
        g.lineTo(x + (rnd() - 0.5) * 4, up * len);
        g.closePath();
        g.fill();
      }
      g.fillStyle = 'rgba(70,48,28,0.85)';
      blob(g, R * (cell === DecalCell.woodA ? 0.24 : 0.3), 0.5, rnd, 10);
      g.fill();
      g.fillStyle = 'rgba(20,13,8,1)';
      blob(g, R * 0.13, 0.3, rnd, 9);
      g.fill();
      break;
    }
    case DecalCell.steelA:
    case DecalCell.steelB: {
      // a bullet strike on steel: a faint soot and lead-smear halo, the paint chipped off round the strike
      // down to bright bare metal, a grey lead splash and a dark dent at the centre (reads on dark paint)
      radial(g, R * 0.85, 'rgba(30,29,27,0.55)', 'rgba(30,29,27,0)');
      blob(g, R * 0.85, 0.3, rnd);
      g.fill();
      const chip = cell === DecalCell.steelA ? 0.5 : 0.42;
      radial(g, R * chip, 'rgba(150,148,142,0.98)', 'rgba(188,184,174,0.95)');
      blob(g, R * chip, 0.45, rnd, 16);
      g.fill();
      for (let i = 0; i < 10; i++) {
        // flakes of paint lifted at the chipped edge
        g.fillStyle = `rgba(${170 + rnd() * 40},${166 + rnd() * 40},${156 + rnd() * 36},0.9)`;
        const a = rnd() * 6.28, d = R * chip * (0.85 + rnd() * 0.3);
        g.fillRect(Math.cos(a) * d - 2, Math.sin(a) * d - 2, 2 + rnd() * 4, 2 + rnd() * 4);
      }
      if (cell === DecalCell.steelB) {
        // a glancing streak
        g.fillStyle = 'rgba(178,174,165,0.8)';
        g.beginPath();
        g.moveTo(-4, 0);
        g.lineTo(4, 0);
        g.lineTo(1.5, R * 0.95);
        g.lineTo(-1.5, R * 0.95);
        g.closePath();
        g.fill();
      }
      radial(g, R * 0.26, 'rgba(70,70,70,1)', 'rgba(110,110,108,0.95)');
      blob(g, R * 0.26, 0.25, rnd, 12);
      g.fill();
      radial(g, R * 0.12, 'rgba(10,10,10,1)', 'rgba(28,28,27,0.95)');
      blob(g, R * 0.12, 0.2, rnd, 10);
      g.fill();
      break;
    }
    case DecalCell.glassA:
    case DecalCell.glassB: {
      g.strokeStyle = 'rgba(225,235,240,0.85)';
      g.lineCap = 'round';
      const n = cell === DecalCell.glassA ? 9 : 13;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + rnd() * 0.4;
        let x = 0, y = 0;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, 0);
        const len = R * (0.6 + rnd() * 0.45);
        for (let s = 1; s <= 5; s++) {
          const aa = a + (rnd() - 0.5) * 0.35;
          x = Math.cos(aa) * (len * s) / 5;
          y = Math.sin(aa) * (len * s) / 5;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      // concentric fracture rings
      g.lineWidth = 1;
      for (const rr of [0.28, 0.5]) {
        g.beginPath();
        for (let i = 0; i <= 20; i++) {
          const a = (i / 20) * 6.28, r2 = R * rr * (0.85 + rnd() * 0.3);
          if (i === 0) g.moveTo(Math.cos(a) * r2, Math.sin(a) * r2);
          else g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
        }
        g.stroke();
      }
      radial(g, R * 0.2, 'rgba(235,240,242,0.9)', 'rgba(235,240,242,0.1)');
      blob(g, R * 0.2, 0.3, rnd, 12);
      g.fill();
      g.fillStyle = 'rgba(12,14,16,0.95)';
      blob(g, R * 0.08, 0.3, rnd, 8);
      g.fill();
      break;
    }
    case DecalCell.earth: {
      // a dark scuff of turned soil with a few clods thrown out
      radial(g, R * 0.6, 'rgba(45,34,24,0.85)', 'rgba(55,42,30,0)');
      blob(g, R * 0.6, 0.5, rnd, 14);
      g.fill();
      for (let i = 0; i < 12; i++) {
        const a = rnd() * 6.28, d = R * (0.3 + rnd() * 0.6);
        g.fillStyle = `rgba(${45 + rnd() * 25},${35 + rnd() * 20},${25 + rnd() * 10},0.8)`;
        g.beginPath();
        g.arc(Math.cos(a) * d, Math.sin(a) * d, 1.5 + rnd() * 3, 0, 6.28);
        g.fill();
      }
      g.fillStyle = 'rgba(25,18,12,0.9)';
      blob(g, R * 0.14, 0.4, rnd, 9);
      g.fill();
      break;
    }
    case DecalCell.sandbag: {
      // torn burlap: spilled sand, frayed fibres, a dark slit
      radial(g, R * 0.75, 'rgba(205,185,135,0.6)', 'rgba(205,185,135,0)');
      blob(g, R * 0.75, 0.4, rnd);
      g.fill();
      g.strokeStyle = 'rgba(150,125,85,0.9)';
      g.lineWidth = 1.5;
      for (let i = 0; i < 18; i++) {
        const a = rnd() * 6.28, d0 = R * 0.15, d1 = R * (0.25 + rnd() * 0.25);
        g.beginPath();
        g.moveTo(Math.cos(a) * d0, Math.sin(a) * d0);
        g.lineTo(Math.cos(a) * d1, Math.sin(a) * d1);
        g.stroke();
      }
      g.fillStyle = 'rgba(35,28,18,0.95)';
      blob(g, R * 0.17, 0.5, rnd, 9);
      g.fill();
      break;
    }
    case DecalCell.bloodCloth: {
      // soaked into the cloth: soft edged, darker at the middle, small
      radial(g, R * 0.85, 'rgba(48,6,5,0.9)', 'rgba(70,12,9,0)');
      blob(g, R * 0.85, 0.45, rnd, 16);
      g.fill();
      g.fillStyle = 'rgba(38,5,4,0.9)';
      blob(g, R * 0.3, 0.5, rnd, 10);
      g.fill();
      break;
    }
    case DecalCell.bloodDrops: {
      for (let i = 0; i < 9; i++) {
        const a = rnd() * 6.28, d = R * rnd() * 0.75, r = 2 + rnd() * (i < 3 ? 7 : 3.5);
        g.fillStyle = `rgba(${62 + rnd() * 20},8,6,${0.75 + rnd() * 0.2})`;
        g.beginPath();
        g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, 6.28);
        g.fill();
      }
      break;
    }
    case DecalCell.bloodPool: {
      // seeped into the ground: lobed, darker in the middle, soft rim
      for (let i = 0; i < 5; i++) {
        const a = rnd() * 6.28, d = R * 0.25 * rnd();
        g.save();
        g.translate(Math.cos(a) * d, Math.sin(a) * d);
        radial(g, R * (0.6 + rnd() * 0.2), 'rgba(50,7,5,0.9)', 'rgba(58,9,6,0)');
        blob(g, R * 0.75, 0.35, rnd, 14);
        g.fill();
        g.restore();
      }
      g.fillStyle = 'rgba(36,5,4,0.75)';
      blob(g, R * 0.42, 0.45, rnd, 12);
      g.fill();
      break;
    }
    case DecalCell.scorch: {
      radial(g, R, 'rgba(16,14,12,0.9)', 'rgba(26,22,18,0)');
      blob(g, R, 0.35, rnd, 20);
      g.fill();
      break;
    }
  }
}

function buildAtlas(): Texture {
  const size = GRID * CELL_PX;
  if (typeof document === 'undefined') {
    const t = new DataTexture(new Uint8Array(size * size * 4), size, size, RGBAFormat);
    t.needsUpdate = true;
    return t;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, size, size);
  for (let c = 0; c < GRID * GRID; c++) {
    const rnd = mulberry(1939 + c * 7919);
    g.save();
    // cell c sits at column c % GRID, row floor(c / GRID) counted from the top of the canvas
    g.translate((c % GRID) * CELL_PX + CELL_PX / 2, Math.floor(c / GRID) * CELL_PX + CELL_PX / 2);
    drawCell(g, c as Cell, rnd);
    g.restore();
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = true;
  t.needsUpdate = true;
  return t;
}

/** UV offset of a cell (texture flipped: canvas row 0 is the top, v = 1). */
function cellUv(cell: number): [number, number] {
  const col = cell % GRID, row = Math.floor(cell / GRID);
  return [col / GRID, 1 - (row + 1) / GRID];
}

// ---------------------------------------------------------------------------------------------

export type ImpactMaterial = 'brick' | 'concrete' | 'wood' | 'steel' | 'glass' | 'earth' | 'sand' | 'sandbag' | 'foliage' | 'flesh' | 'water';

/** Mark, base size (m, for a rifle bullet) and how far it stands proud of the surface. */
function markFor(mat: ImpactMaterial, rnd: number): { cell: Cell; size: number } | null {
  switch (mat) {
    case 'brick': return { cell: rnd < 0.5 ? DecalCell.brickA : DecalCell.brickB, size: 0.09 + rnd * 0.06 };
    case 'concrete': return { cell: rnd < 0.5 ? DecalCell.concreteA : DecalCell.concreteB, size: 0.07 + rnd * 0.04 };
    case 'wood': return { cell: rnd < 0.5 ? DecalCell.woodA : DecalCell.woodB, size: 0.08 + rnd * 0.04 };
    case 'steel': return { cell: rnd < 0.6 ? DecalCell.steelA : DecalCell.steelB, size: 0.07 + rnd * 0.03 };
    case 'glass': return { cell: rnd < 0.5 ? DecalCell.glassA : DecalCell.glassB, size: 0.18 + rnd * 0.14 };
    case 'earth': return { cell: DecalCell.earth, size: 0.12 + rnd * 0.08 };
    case 'sand': return { cell: DecalCell.earth, size: 0.1 + rnd * 0.06 };
    case 'sandbag': return { cell: DecalCell.sandbag, size: 0.08 + rnd * 0.05 };
    default: return null;
  }
}

/** Tints: sand is pale, so the earth scuff is lightened there. */
const TINT_SAND = new Color(2.2, 2.0, 1.7);
const WHITE = new Color(1, 1, 1);

interface Grow {
  slot: number;
  gen: number;
  pos: Vector3;
  quat: Quaternion;
  from: number;
  to: number;
  t: number;
  dur: number;
}

/** What the blood tracker needs to know about a soldier. */
export interface BleedingBody {
  alive: boolean;
  inVehicle: boolean;
  readonly pos: Vector3;
  injury: { bleedPerSecond: number };
  deathTime: number;
}

interface Tracked {
  s: BleedingBody;
  col: CollisionWorld;
  drops: number;
  nextDrop: number;
  last: Vector3;
  still: number;
  pooled: boolean;
  /** The stain at the wound (moves with the body), for where the blood pools. */
  wound: Object3D | null;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _s = new Vector3();
const _p = new Vector3();
const _n = new Vector3();
const _a = new Vector3();
const _from = new Vector3();
const _back = new Vector3();

/**
 * What a mark on a vehicle's or soldier's mesh hangs on. A merged stand-in (a vehicle's parts in one mesh
 * per material) names the object its marks belong to, so they stay when the separate parts are shown
 * instead. A part behind a LOD switch (a tank's hull or turret, detailed and plain versions) gives the
 * switch's parent, so the mark stays when the other level is shown: the levels share one frame.
 */
export function markParent(obj: Object3D): Object3D {
  const named = obj.parent?.userData.markRoot as Object3D | undefined;
  if (named) return named;
  for (let p: Object3D | null = obj; p && p.parent; p = p.parent) {
    if ((p.parent as LOD).isLOD) return p.parent.parent ?? p.parent;
  }
  return obj.parent ?? obj;
}
interface Snapped { point: Vector3; normal: Vector3; mat: ImpactMaterial; bias: number; drawn: boolean }
const _sn: Snapped = { point: new Vector3(), normal: new Vector3(), mat: 'brick', bias: 0, drawn: false };
const Z = new Vector3(0, 0, 1);
const DOWN = new Vector3(0, -1, 0);

export class Decals {
  private readonly mesh: InstancedMesh;
  private readonly cap: number;
  private readonly iDecal: InstancedBufferAttribute;
  private readonly baseAlpha: Float32Array;
  private readonly gen: Uint32Array;
  private head = 0;
  private filled = 0;
  private dirtyFrom = -1;
  private dirtyCount = 0;
  private readonly grows: Grow[] = [];
  // moving-object marks
  private readonly attachMat: MeshStandardMaterial;
  private readonly cellGeo: PlaneGeometry[] = [];
  private readonly attached: Mesh[] = [];
  private readonly free: Mesh[] = [];
  private readonly perRoot = new Map<Object3D, Mesh[]>();
  private readonly rootOf = new Map<Mesh, Object3D>();
  private readonly ray = new Raycaster();
  private readonly castList: Mesh[] = [];
  private readonly tracked = new Map<BleedingBody, Tracked>();
  private sweep = 0;
  private cullT = 0;
  private time = 0;
  /** For checks: marks made since the start. */
  made = 0;

  private readonly scene: Scene;
  private readonly snapHit: SurfaceHit = { t: 0, point: new Vector3(), normal: new Vector3(), surface: null };
  /** For checks: world marks moved onto the drawn surface, and box hits with no drawn surface near. */
  snapped = 0;
  unsnapped = 0;

  constructor(scene: Scene) {
    this.scene = scene;
    const atlas = buildAtlas();
    this.cap = Math.max(500, Math.min(2000, quality().maxParticles));
    const geo = new PlaneGeometry(1, 1);
    // atlas cell size baked into the base uv; the cell offset comes per instance
    const uv = geo.getAttribute('uv') as BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / GRID, uv.getY(i) / GRID);
    this.iDecal = new InstancedBufferAttribute(new Float32Array(this.cap * 4), 4).setUsage(DynamicDrawUsage);
    geo.setAttribute('iDecal', this.iDecal);
    const mat = new MeshStandardMaterial({
      map: atlas, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 iDecal;\nvarying float vDecalA;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv += iDecal.xy;\n#endif\nvDecalA = iDecal.z;')
        // depth bias in metres along the view ray (screen position unchanged): see SURFACE_BIAS
        .replace('#include <project_vertex>', `#include <project_vertex>
          if (iDecal.w > 0.0) {
            float len = length(mvPosition.xyz);
            vec3 mvB = mvPosition.xyz * (1.0 - min(iDecal.w, len * 0.5) / max(len, 1e-3));
            gl_Position = projectionMatrix * vec4(mvB, 1.0);
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDecalA;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vDecalA;\nif (diffuseColor.a < 0.02) discard;');
    };
    mat.customProgramCacheKey = () => 'ww2-decals';
    this.mesh = new InstancedMesh(geo, mat, this.cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, WHITE);
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'decals';
    scene.add(this.mesh);
    this.baseAlpha = new Float32Array(this.cap);
    this.gen = new Uint32Array(this.cap);

    this.attachMat = new MeshStandardMaterial({
      map: atlas, transparent: true, depthWrite: false, roughness: 0.9, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    // A mark follows one bone, the skin around it blends several, so as the body moves the mark can sink
    // a centimetre or two under the cloth: a small depth bias (along the view ray) keeps it showing.
    this.attachMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        {
          float len = length(mvPosition.xyz);
          gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(${ATTACH_BIAS.toFixed(3)}, len * 0.5) / max(len, 1e-3)), 1.0);
        }`);
    };
    this.attachMat.customProgramCacheKey = () => 'ww2-decals-attached';
    for (let c = 0; c < GRID * GRID; c++) {
      const g = new PlaneGeometry(1, 1);
      const [u0, v0] = cellUv(c);
      const a = g.getAttribute('uv') as BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setXY(i, u0 + a.getX(i) / GRID, v0 + a.getY(i) / GRID);
      this.cellGeo.push(g);
    }
  }

  /** World marks in use, and marks on moving objects. */
  get count(): number {
    return this.filled;
  }

  get attachedCount(): number {
    return this.attached.length;
  }

  get capacity(): number {
    return this.cap;
  }

  // -------------------------------------------------------------------------------------------
  // World marks

  /**
   * Puts a mark on a static surface. normal must be unit length. `drawn`: the point is on a drawn face
   * (see snap), and the mark is shrunk to fit it; otherwise `collider` (the box hit) lets the mark be shrunk
   * to fit its face so it never hangs off an edge.
   */
  stamp(point: Vector3, normal: Vector3, cell: number, size: number, opts: { collider?: Collider | null; alpha?: number;
    tint?: Color; lift?: number; grow?: number; spin?: number; bias?: number; drawn?: boolean } = {}): void {
    if (tooFar(point, WORLD_RANGE)) return;
    let s = size;
    if (opts.drawn) s = this.fitDrawn(point, normal, size);
    else if (opts.collider) {
      const fit = faceRoom(opts.collider, point, normal);
      if (fit < size * 0.6) {
        if (fit < size * 0.3 || fit < 0.025) return;
      }
      s = Math.min(s, fit);
    }
    const slot = this.head;
    this.head = (this.head + 1) % this.cap;
    if (this.filled < this.cap) this.filled++;
    this.gen[slot]++;
    _p.copy(point).addScaledVector(normal, opts.lift ?? 0.004);
    orientTo(normal, _q);
    _q2.setFromAxisAngle(Z, opts.spin ?? Math.random() * Math.PI * 2);
    _q.multiply(_q2);
    const s0 = opts.grow ? s * 0.35 : s;
    _s.set(s0, s0, 1);
    _m.compose(_p, _q, _s);
    this.mesh.setMatrixAt(slot, _m);
    this.mesh.setColorAt(slot, opts.tint ?? WHITE);
    const [u, v] = cellUv(cell);
    const a = opts.alpha ?? 1;
    this.baseAlpha[slot] = a;
    this.iDecal.setXYZW(slot, u, v, a, opts.bias ?? 0);
    if (opts.grow) this.grows.push({ slot, gen: this.gen[slot], pos: _p.clone(), quat: _q.clone(), from: s0, to: s, t: 0, dur: opts.grow });
    this.markDirty(slot);
    this.made++;
  }

  /**
   * Largest mark (edge, up to size) that the drawn surface through point carries all round (see
   * SurfaceIndex.covers), never below MIN_MARK of size: the mark sits on a drawn face, so it is made.
   * The collision box is not used here: it is a coarse copy of the drawn wall (a sloped roof as a flat slab,
   * a log wall as a few planks), and its faces would drop marks that sit well inside the drawn face.
   */
  private fitDrawn(point: Vector3, normal: Vector3, size: number): number {
    const idx = SurfaceIndex.find(this.scene);
    if (!idx) return size;
    let s = size;
    for (let i = 0; i <= FIT_STEPS; i++) {
      // the atlas marks fill about 0.4 of their quad's edge round the centre
      if (idx.covers(point, normal, s * 0.4)) return s;
      s *= FIT_SHRINK;
    }
    return size * MIN_MARK;
  }

  /**
   * Where the line of a shot that hit collider box c at `point` (unit direction dir) meets the drawn
   * surface: the first face turned towards the shot from SNAP_BACK before the box hit to SNAP_AHEAD past
   * it (a box corner standing proud of a round tank), or failing that any face up to SNAP_AHEAD_ANY past it. Null when nothing is drawn there or the map has no index.
   */
  private drawnSurface(point: Vector3, dir: Vector3): SurfaceHit | null {
    const idx = SurfaceIndex.find(this.scene);
    if (!idx) return null;
    _from.copy(point).addScaledVector(dir, -SNAP_BACK);
    return idx.cast(_from, dir, SNAP_BACK + SNAP_AHEAD, this.snapHit, true) ?? idx.cast(_from, dir, SNAP_BACK + SNAP_AHEAD_ANY, this.snapHit, false);
  }

  /**
   * Moves a mark on a collider box onto the drawn surface along the shot's line, and picks the mark for
   * what is drawn there: a crack only where a pane is drawn (a hit on the frame splinters wood), splinters
   * on a painted panel in front of a brick box. Returns false when no mark should be made (a glass box with
   * no pane drawn where it was hit).
   */
  private snap(point: Vector3, normal: Vector3, mat: ImpactMaterial, dir: Vector3 | undefined, out: Snapped): boolean {
    out.point.copy(point);
    out.normal.copy(normal);
    out.mat = mat;
    out.bias = SURFACE_BIAS;
    out.drawn = false;
    if (!dir) return true;
    const h = this.drawnSurface(point, dir);
    if (!h) {
      this.unsnapped++;
      // a glass box over an empty opening (or an index that does not cover it): nothing drawn to crack
      return mat !== 'glass' || !SurfaceIndex.find(this.scene);
    }
    this.snapped++;
    out.point.copy(h.point);
    out.normal.copy(h.normal);
    out.bias = SNAP_BIAS;
    out.drawn = true;
    if (h.surface) out.mat = h.surface;
    else if (mat === 'glass') out.mat = 'wood'; // unnamed material on a window box: the frame
    return true;
  }

  /**
   * A bullet strike on a static surface (one mark; exit marks are a second call with the exit point).
   * dir (the bullet's direction) lets a mark on a collider box be moved onto the drawn surface.
   */
  bulletHole(point: Vector3, normal: Vector3, mat: ImpactMaterial, big: boolean, collider: Collider | null, terrain = false, dir?: Vector3): void {
    let bias = 0, drawn = false;
    if (collider) {
      if (!this.snap(point, normal, mat, dir, _sn)) return;
      point = _sn.point;
      normal = _sn.normal;
      mat = _sn.mat;
      bias = _sn.bias;
      drawn = _sn.drawn;
    }
    const r = Math.random();
    const mk = markFor(mat, r);
    if (!mk) return;
    const scale = big ? 2.6 : 1;
    this.stamp(point, normal, mk.cell, mk.size * scale, {
      collider, tint: mat === 'sand' ? TINT_SAND : undefined, lift: terrain ? 0.03 : 0.004, bias, drawn,
      alpha: terrain ? 0.85 : 1, spin: grainSpin(mat),
    });
    if (big && mat !== 'glass') this.stamp(point, normal, DecalCell.scorch, mk.size * scale * 2.2, { collider, alpha: 0.5, lift: terrain ? 0.032 : 0.005, bias, drawn });
  }

  /** Exit point of a penetrating bullet through box c: the mark on the far face (dir: the bullet's direction). */
  exitHole(c: Collider, exit: Vector3, mat: ImpactMaterial, big: boolean, dir?: Vector3): void {
    const n = boxFaceNormal(c, exit, _n);
    // seen from beyond the far face, looking back along the shot
    if (dir) _back.copy(dir).negate();
    if (!this.snap(exit, n, mat, dir ? _back : undefined, _sn)) return;
    mat = _sn.mat;
    const mk = markFor(mat, Math.random());
    if (!mk) return;
    // the exit side spalls wider than the entry
    const grow = mat === 'brick' || mat === 'concrete' || mat === 'wood' ? 1.35 : 1;
    this.stamp(_sn.point, _sn.normal, mk.cell, mk.size * grow * (big ? 2.6 : 1), { collider: c, bias: _sn.bias, drawn: _sn.drawn, spin: grainSpin(mat) });
  }

  /** Scorch where a shell or bomb burst against a surface (dir: the shell's direction). */
  scorch(point: Vector3, normal: Vector3, radius: number, collider: Collider | null, terrain: boolean, dir?: Vector3): void {
    let bias = 0, drawn = false;
    if (collider) {
      this.snap(point, normal, 'brick', dir, _sn);
      point = _sn.point;
      normal = _sn.normal;
      bias = _sn.bias;
      drawn = _sn.drawn;
    }
    this.stamp(point, normal, DecalCell.scorch, radius * 2, { collider, alpha: 0.75, lift: terrain ? 0.04 : 0.006, bias, drawn });
  }

  private markDirty(slot: number): void {
    if (this.dirtyFrom < 0) {
      this.dirtyFrom = slot;
      this.dirtyCount = 1;
    } else this.dirtyCount = Math.min(this.cap, this.dirtyCount + 1);
  }

  private flush(): void {
    if (this.dirtyFrom < 0) return;
    const from = this.dirtyFrom;
    let count = this.dirtyCount;
    if (this.filled >= this.cap) {
      // the oldest marks (from head on) fade as newer ones arrive
      for (let k = 0; k < FADE; k++) {
        const slot = (this.head + k) % this.cap;
        this.iDecal.setZ(slot, this.baseAlpha[slot] * ((k + 1) / (FADE + 1)));
      }
      count = Math.min(this.cap, count + FADE);
    }
    this.mesh.count = this.filled;
    const im = this.mesh.instanceMatrix, ic = this.mesh.instanceColor!, id = this.iDecal;
    // (three merges the ranges at upload and clears them afterwards)
    const add = (start: number, n: number): void => {
      im.addUpdateRange(start * 16, n * 16);
      ic.addUpdateRange(start * 3, n * 3);
      id.addUpdateRange(start * 4, n * 4);
    };
    if (count >= this.cap) add(0, this.cap);
    else if (from + count <= this.cap) add(from, count);
    else {
      add(from, this.cap - from);
      add(0, from + count - this.cap);
    }
    im.needsUpdate = ic.needsUpdate = id.needsUpdate = true;
    this.dirtyFrom = -1;
    this.dirtyCount = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Marks on moving objects

  /**
   * Casts the bullet's line against the object's visible meshes and puts a mark where it meets the
   * real surface, parented to the bone or part hit. Returns the mark, or null when the line misses the meshes.
   * `skip`: a sub-tree not to mark (the soldier's rifle). `byPart` (vehicles): the mark follows the part's
   * material: splintered wood on a wooden bed, a crack in a windscreen, a tear in a canvas tilt, a dent
   * in painted or bare metal, a puncture in a tyre, nothing on the crew figures (their wounds are drawn as blood).
   */
  attachMark(root: Object3D, origin: Vector3, dir: Vector3, maxDist: number, cell: number, size: number,
    opts: { skip?: Object3D | null; soldier?: boolean; byPart?: boolean } = {}): Mesh | null {
    if (tooFar(origin, ATTACH_RANGE)) return null;
    root.updateMatrixWorld(true);
    // only the meshes actually drawn (kits carry hidden variants); skinned bounds move with the bones
    // (ragdoll), so they are recomputed before the cast. Behind a LOD switch the mark goes on the detailed
    // level whichever is shown: that is the one seen close up (a mark on the plain hull would sink under the
    // detailed one when the tank comes near), and from as far as the plain one shows a mark is under a pixel.
    const meshes = this.castList;
    meshes.length = 0;
    const collect = (o: Object3D, shown = false): void => {
      if ((!o.visible && !shown) || o === opts.skip) return;
      const mesh = o as Mesh;
      if (mesh.isMesh && mesh.material !== this.attachMat) {
        if ((o as SkinnedMesh).isSkinnedMesh) (o as SkinnedMesh).computeBoundingSphere();
        meshes.push(mesh);
      }
      const lod = o as LOD;
      for (const c of o.children) {
        if (lod.isLOD && lod.levels.length > 1) {
          const level = lod.levels.findIndex((l) => l.object === c);
          if (level > 0) continue;
          collect(c, level === 0);
        } else collect(c);
      }
    };
    collect(root);
    // vehicles (not soldiers: their hit shapes follow the body) are searched from further back along the
    // line: the drawn hull can stand in front of the box that was hit
    const back = opts.soldier ? 0 : ATTACH_BACK;
    this.ray.set(_from.copy(origin).addScaledVector(dir, -back), dir);
    this.ray.near = 0;
    this.ray.far = maxDist + back;
    const hit = this.ray.intersectObjects(meshes, false).find((h) => !!h.face);
    meshes.length = 0;
    if (!hit) return null;
    const obj = hit.object as Mesh;
    if (opts.byPart) {
      const part = partCell(obj, cell, size);
      if (!part) return null;
      cell = part.cell;
      size = part.size;
    }
    // world normal of the (skinned) face; an instanced part (road wheels, track links) through its instance
    _n.copy(hit.face!.normal);
    const inst = obj as InstancedMesh;
    if (inst.isInstancedMesh && hit.instanceId !== undefined) {
      inst.getMatrixAt(hit.instanceId, _m);
      _n.transformDirection(_m);
    }
    _n.transformDirection(obj.matrixWorld);
    if (_n.dot(dir) > 0) _n.negate();
    let parent = markParent(obj);
    const sm = obj as SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      const si = sm.geometry.getAttribute('skinIndex'), sw = sm.geometry.getAttribute('skinWeight');
      if (si && sw) {
        let best = -1, bw = -1;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(hit.face!.a, k);
          if (w > bw) {
            bw = w;
            best = si.getComponent(hit.face!.a, k);
          }
        }
        const bone = sm.skeleton.bones[best];
        if (bone) parent = bone;
      }
    }
    const list = this.perRoot.get(root) ?? [];
    const per = opts.soldier ? PER_SOLDIER : PER_VEHICLE;
    // a new mark close to an old one on the same body replaces it instead of piling up
    if (list.length >= per) this.release(list[0]);
    let m = this.free.pop();
    if (!m) {
      if (this.attached.length >= ATTACHED_MAX) this.release(this.attached[0]);
      m = this.free.pop() ?? new Mesh(this.cellGeo[0], this.attachMat);
      m.castShadow = false;
      m.receiveShadow = true;
      m.renderOrder = 1;
      m.frustumCulled = true;
    }
    m.geometry = this.cellGeo[cell];
    m.userData.size = size;
    m.visible = true;
    _a.copy(hit.point).addScaledVector(_n, 0.003);
    m.position.copy(_a);
    _q.setFromUnitVectors(Z, _n);
    _q2.setFromAxisAngle(Z, Math.random() * Math.PI * 2);
    m.quaternion.copy(_q).multiply(_q2);
    m.scale.set(size, size, 1);
    m.updateMatrixWorld(true);
    parent.attach(m);
    this.attached.push(m);
    const l2 = this.perRoot.get(root) ?? list;
    l2.push(m);
    this.perRoot.set(root, l2);
    this.rootOf.set(m, root);
    this.made++;
    return m;
  }

  private release(m: Mesh): void {
    m.removeFromParent();
    const i = this.attached.indexOf(m);
    if (i >= 0) this.attached.splice(i, 1);
    const root = this.rootOf.get(m);
    if (root) {
      const l = this.perRoot.get(root);
      if (l) {
        const j = l.indexOf(m);
        if (j >= 0) l.splice(j, 1);
        if (!l.length) this.perRoot.delete(root);
      }
      this.rootOf.delete(m);
    }
    this.free.push(m);
  }

  // -------------------------------------------------------------------------------------------
  // Blood on the ground

  /** Watches a soldier who was hit: drops where he bleeds, a dark patch where he comes to rest dead. */
  trackWounded(s: BleedingBody, col: CollisionWorld, wound: Object3D | null = null): void {
    let t = this.tracked.get(s);
    if (!t) {
      t = { s, col, drops: 0, nextDrop: this.time + 0.3 + Math.random() * 0.6, last: s.pos.clone(), still: 0, pooled: false, wound };
      this.tracked.set(s, t);
      // bounded: the oldest watch goes first (a body removed from the battle while still bleeding)
      if (this.tracked.size > 200) this.tracked.delete(this.tracked.keys().next().value!);
    } else if (s.alive) t.nextDrop = Math.min(t.nextDrop, this.time + 0.4);
    if (wound) t.wound = wound;
  }

  private groundMark(t: Tracked, x: number, z: number, y: number, cell: number, size: number, alpha: number, grow = 0): void {
    _a.set(x, y + 0.8, z);
    const h = t.col.raycast(_a, DOWN, 3);
    if (!h || h.water) return;
    if (h.normal.y < 0.5) return;
    this.stamp(h.point, h.normal, cell, size, { collider: h.collider, alpha, lift: h.terrain ? 0.035 : 0.006, grow });
  }

  private updateBlood(dt: number): void {
    for (const t of this.tracked.values()) {
      const s = t.s;
      if (s.inVehicle) continue;
      const moved = s.pos.distanceTo(t.last);
      t.last.copy(s.pos);
      t.still = moved < 0.03 * Math.max(dt * 30, 1) ? t.still + dt : 0;
      if (s.alive) {
        // a few drops while he bleeds, then nothing: no trails across the map
        if (s.injury.bleedPerSecond > 0.2 && this.time >= t.nextDrop && t.drops < 5) {
          t.drops++;
          t.nextDrop = this.time + 2.5 + Math.random() * 3;
          const a = Math.random() * 6.28, d = 0.15 + Math.random() * 0.3;
          this.groundMark(t, s.pos.x + Math.cos(a) * d, s.pos.z + Math.sin(a) * d, s.pos.y, DecalCell.bloodDrops, 0.18 + Math.random() * 0.12, 0.8);
        }
        if (s.injury.bleedPerSecond <= 0 && this.time > t.nextDrop + 20) this.tracked.delete(s);
        continue;
      }
      if (t.pooled) {
        this.tracked.delete(s);
        continue;
      }
      // dead: once the body has settled, a dark patch seeps out under the chest and a few drops
      if ((t.still > 0.8 && s.deathTime > 1.2) || s.deathTime > 6) {
        t.pooled = true;
        // centred under the wound (the stain rides on the body), part of it showing beside the body
        let cx = s.pos.x, cz = s.pos.z;
        if (t.wound && t.wound.parent) {
          t.wound.getWorldPosition(_a);
          if (Math.hypot(_a.x - cx, _a.z - cz) < 1.2) {
            cx = _a.x;
            cz = _a.z;
          }
        }
        const a = Math.random() * 6.28;
        this.groundMark(t, cx + Math.cos(a) * 0.15, cz + Math.sin(a) * 0.15, s.pos.y, DecalCell.bloodPool, 0.85 + Math.random() * 0.3, 0.85, 14);
        for (let i = 0; i < 2; i++) {
          const b = Math.random() * 6.28, d = 0.35 + Math.random() * 0.4;
          this.groundMark(t, s.pos.x + Math.cos(b) * d, s.pos.z + Math.sin(b) * d, s.pos.y, DecalCell.bloodDrops, 0.2 + Math.random() * 0.12, 0.75);
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------

  update(dt: number): void {
    this.time += dt;
    this.updateBlood(dt);
    for (let i = this.grows.length - 1; i >= 0; i--) {
      const g = this.grows[i];
      if (this.gen[g.slot] !== g.gen) {
        this.grows.splice(i, 1);
        continue;
      }
      g.t = Math.min(g.dur, g.t + dt);
      const k = g.t / g.dur, e = 1 - (1 - k) * (1 - k);
      const s = g.from + (g.to - g.from) * e;
      _m.compose(g.pos, g.quat, _s.set(s, s, 1));
      this.mesh.setMatrixAt(g.slot, _m);
      this.mesh.instanceMatrix.addUpdateRange(g.slot * 16, 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      if (g.t >= g.dur) this.grows.splice(i, 1);
    }
    this.flush();
    // marks on bodies and vehicles smaller than about a pixel are not drawn (each one is a draw call)
    this.cullT -= dt;
    if (this.cullT <= 0) {
      this.cullT = 0.25;
      const L = audio.listenerPos;
      const placed = L.x !== 0 || L.y !== 0 || L.z !== 0;
      for (const m of this.attached) {
        m.getWorldPosition(_a);
        m.visible = !placed || _a.distanceTo(L) * MARK_PIXEL < ((m.userData.size as number | undefined) ?? 1);
      }
    }
    // return marks whose body or vehicle has been taken out of the scene
    this.sweep -= dt;
    if (this.sweep <= 0) {
      this.sweep = 2;
      for (let i = this.attached.length - 1; i >= 0; i--) {
        const m = this.attached[i];
        if (!inScene(m)) this.release(m);
      }
    }
  }
}

function inScene(o: Object3D): boolean {
  let p: Object3D | null = o;
  while (p.parent) p = p.parent;
  return (p as Scene).isScene === true;
}

/** Local box coordinates (same frame as CollisionWorld.rayBox). */
function toLocal(c: Collider, p: Vector3): [number, number, number] {
  const dx = p.x - c.cx, dz = p.z - c.cz;
  return [dx * c.cos - dz * c.sin, p.y - c.cy, dx * c.sin + dz * c.cos];
}

/** Outward normal of the box face nearest to a point on its surface. */
export function boxFaceNormal(c: Collider, p: Vector3, out: Vector3): Vector3 {
  const [lx, ly, lz] = toLocal(c, p);
  const ex = Math.abs(Math.abs(lx) - c.hx), ey = Math.abs(Math.abs(ly) - c.hy), ez = Math.abs(Math.abs(lz) - c.hz);
  let nx = 0, ny = 0, nz = 0;
  if (ex <= ey && ex <= ez) nx = Math.sign(lx) || 1;
  else if (ey <= ez) ny = Math.sign(ly) || 1;
  else nz = Math.sign(lz) || 1;
  return out.set(nx * c.cos + nz * c.sin, ny, -nx * c.sin + nz * c.cos);
}

/** Largest mark (edge length) that fits on the face around p without hanging over an edge. */
function faceRoom(c: Collider, p: Vector3, n: Vector3): number {
  const [lx, ly, lz] = toLocal(c, p);
  const lnx = n.x * c.cos - n.z * c.sin, lnz = n.x * c.sin + n.z * c.cos;
  const ax = Math.abs(lnx), ay = Math.abs(n.y), az = Math.abs(lnz);
  let room: number;
  if (ax >= ay && ax >= az) room = Math.min(c.hy - Math.abs(ly), c.hz - Math.abs(lz));
  else if (ay >= az) room = Math.min(c.hx - Math.abs(lx), c.hz - Math.abs(lz));
  else room = Math.min(c.hx - Math.abs(lx), c.hy - Math.abs(ly));
  // a square mark turned any way needs its half-diagonal inside the face
  return Math.max(0, room) * 2 / 1.414;
}

/** Beyond range of the camera (the audio listener follows it; at the origin it has not been placed yet). */
function tooFar(p: Vector3, range: number): boolean {
  const L = audio.listenerPos;
  if (L.x === 0 && L.y === 0 && L.z === 0) return false;
  return p.distanceToSquared(L) > range * range;
}

const _bx = new Vector3();
const _by = new Vector3();
const _bm = new Matrix4();
const UP = new Vector3(0, 1, 0);

/**
 * Rotation taking the quad's +Z to n. On walls the quad's +Y is turned to world up (so wood splinters
 * follow vertical boards and a spin of 0 means "upright"); on floors and the ground any frame does.
 */
function orientTo(n: Vector3, out: Quaternion): Quaternion {
  if (Math.abs(n.y) > 0.9) return out.setFromUnitVectors(Z, n);
  _bx.crossVectors(UP, n).normalize();
  _by.crossVectors(n, _bx);
  _bm.makeBasis(_bx, _by, n);
  return out.setFromRotationMatrix(_bm);
}

/** Wood splits along the grain: keep splinters near upright (or upside down); anything else spins freely. */
function grainSpin(mat: ImpactMaterial): number | undefined {
  if (mat !== 'wood') return undefined;
  return (Math.random() - 0.5) * 0.3 + (Math.random() < 0.5 ? 0 : Math.PI);
}

/** Vehicle parts by material name (the models name them: paint, dark, chrome, wood, canvas, glass, rubber). */
function partCell(obj: Mesh, metalCell: number, size: number): { cell: number; size: number } | null {
  const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
  const name = (mat?.name ?? '').toLowerCase();
  // unnamed and untextured: crew figures and small props (an unnamed textured material is camouflage paint)
  if (!name) return (mat as MeshStandardMaterial | undefined)?.map ? { cell: metalCell, size } : null;
  // a bullet through a tyre: a grey scuff with a dark puncture
  if (name.includes('rubber') || name.includes('tyre') || name.includes('tire')) return { cell: DecalCell.concreteA, size: size * 0.6 };
  if (name.includes('glass')) return { cell: Math.random() < 0.5 ? DecalCell.glassA : DecalCell.glassB, size: size * 1.9 };
  if (name.includes('wood')) return { cell: Math.random() < 0.5 ? DecalCell.woodA : DecalCell.woodB, size: size };
  if (name.includes('canvas') || name.includes('leather')) return { cell: DecalCell.sandbag, size: size * 0.75 };
  return { cell: metalCell, size };
}
