// Physical supply crate at a spawn point or depot: a wooden weapons chest with a hinged lid, rope
// handles and a stencilled marking, plus a small ammunition box beside it. Opening it (F) brings up
// the equipment screen; the lid swings open while it is in use.
import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, SRGBColorSpace, Vector3 } from 'three';
import { Faction } from '../sim/ballistics';
import { mat } from '../world/assets';
import type { CollisionWorld } from '../world/collision';
import { crateStock, restockOne, type Stack } from '../sim/items';
import { mergeByMaterial } from '../world/mergeParts';

const LEN = 1.25, WID = 0.55, HGT = 0.5;

function stencil(text: string, sub: string): MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6d5a3c';
  g.fillRect(0, 0, 256, 96);
  // Wood grain
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(40,28,14,${0.08 + Math.random() * 0.1})`;
    g.beginPath();
    const y = Math.random() * 96;
    g.moveTo(0, y);
    g.bezierCurveTo(80, y + Math.random() * 6 - 3, 170, y + Math.random() * 6 - 3, 256, y);
    g.stroke();
  }
  g.fillStyle = 'rgba(20,18,14,0.85)';
  g.font = 'bold 34px "Courier New", monospace';
  g.textAlign = 'center';
  g.fillText(text, 128, 44);
  g.font = 'bold 18px "Courier New", monospace';
  g.fillText(sub, 128, 76);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, roughness: 0.9 });
}

const markCache = new Map<Faction, MeshStandardMaterial>();

export class SupplyCrate {
  readonly root = new Group();
  private readonly lid = new Object3D();
  private open = 0;
  /** Set while the player has the equipment screen open. */
  inUse = false;
  readonly center: Vector3;
  /** What is in it, item by item. */
  readonly stock: Stack[];
  private restock = 0;

  /** `main`: a main base crate, fully stocked and slowly refilled from the rear. */
  constructor(readonly faction: Faction, readonly pos: Vector3, readonly yaw: number, readonly name: string, col: CollisionWorld, readonly main = false) {
    this.stock = crateStock(faction, main);
    const pl = faction === Faction.Poland;
    const wood = mat(pl ? 0x6a5a3a : 0x5e5640, { roughness: 0.9 });
    const dark = mat(0x3c3324, { roughness: 0.95 });
    const iron = mat(0x2d2d2b, { metalness: 0.6, roughness: 0.5 });
    const rope = mat(0x8a7a58, { roughness: 1 });
    let mark = markCache.get(faction);
    if (!mark) {
      mark = pl ? stencil('AMUNICJA', 'WZ. 1939 · 2 SKŁ.') : stencil('MUNITION', 'GEWEHR · 7,92');
      markCache.set(faction, mark);
    }
    const add = (parent: Object3D, w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number): Mesh => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // Body and corner battens
    add(this.root, LEN, HGT, WID, wood, 0, HGT / 2, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(this.root, 0.05, HGT + 0.01, 0.05, dark, sx * (LEN / 2 - 0.02), HGT / 2, sz * (WID / 2 - 0.02));
    add(this.root, LEN + 0.01, 0.04, WID + 0.01, dark, 0, 0.08, 0);
    // Stencilled front panel
    const front = new Mesh(new BoxGeometry(LEN * 0.7, HGT * 0.55, 0.005), mark);
    front.position.set(0, HGT * 0.55, WID / 2 + 0.004);
    this.root.add(front);
    // Rope handles
    for (const sx of [-1, 1]) {
      const h = new Mesh(new CylinderGeometry(0.012, 0.012, 0.22, 6), rope);
      h.rotation.x = Math.PI / 2;
      h.position.set(sx * (LEN / 2 + 0.02), HGT * 0.62, 0);
      this.root.add(h);
    }
    // Hinged lid
    this.lid.position.set(0, HGT, -WID / 2);
    add(this.lid, LEN + 0.02, 0.05, WID + 0.02, wood, 0, 0.025, WID / 2);
    add(this.lid, 0.06, 0.02, 0.08, iron, LEN * 0.3, 0.05, WID - 0.03);
    add(this.lid, 0.06, 0.02, 0.08, iron, -LEN * 0.3, 0.05, WID - 0.03);
    this.root.add(this.lid);
    // Contents visible when open: rifles wrapped in oilcloth and clips
    for (let i = 0; i < 3; i++) add(this.root, LEN * 0.85, 0.05, 0.07, mat(0x4a4434), 0, HGT - 0.06, -0.15 + i * 0.13);
    // Ammunition box beside the chest
    const ammo = new Group();
    add(ammo, 0.45, 0.28, 0.3, dark, 0, 0.14, 0);
    add(ammo, 0.47, 0.03, 0.32, wood, 0, 0.285, 0);
    ammo.position.set(LEN / 2 + 0.4, 0, 0.12);
    ammo.rotation.y = 0.3;
    this.root.add(ammo);
    // The fixed parts and the lid's parts each drawn as one mesh per material (7 draw calls instead of 17).
    this.mergeParts(this.root.children.filter((c) => c !== this.lid), this.root);
    this.mergeParts([...this.lid.children], this.lid);
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    this.center = pos.clone().setY(pos.y + 0.4);
    col.addBox(pos.x, pos.y + HGT / 2, pos.z, LEN / 2, HGT / 2, WID / 2, yaw, 'wood');
  }

  private mergeParts(parts: Object3D[], frame: Object3D): void {
    const merged = mergeByMaterial(parts, frame);
    if (!merged) return;
    for (const p of parts) frame.remove(p);
    for (const { geometry, material } of merged) {
      const m = new Mesh(geometry, material);
      m.castShadow = true;
      m.receiveShadow = true;
      frame.add(m);
    }
  }

  update(dt: number): void {
    if (this.main) {
      this.restock += dt;
      if (this.restock > 12) {
        this.restock = 0;
        restockOne(this.stock);
      }
    }
    const want = this.inUse ? 1 : 0;
    this.open += (want - this.open) * Math.min(1, dt * 5);
    this.lid.rotation.x = -this.open * 1.75;
  }
}
