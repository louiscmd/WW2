// An item lying on the ground: dropped by a soldier (X) or left by the dead. Anyone can pick it up
// with F; picking up a weapon drops the one it replaces in its place.
import { CylinderGeometry, Group, LatheGeometry, Mesh, Object3D, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three';
import { findGrenade } from '../sim/infantry';
import type { ItemKind, Stack } from '../sim/items';
import { itemInfo } from '../sim/items';
import { mat } from '../world/assets';
import { weaponModel } from '../world/models';

const canvas = mat(0x4a4634, { roughness: 0.95 });
const steel = mat(0x2b2c2a, { metalness: 0.6, roughness: 0.45 });
const card = mat(0x8b7b55, { roughness: 0.9 });
const cloth = mat(0xd9d2bc, { roughness: 1 });
const wood = mat(0x6b4a2a, { roughness: 0.7 });
const fieldGrey = mat(0x5b5e4a, { roughness: 0.7, metalness: 0.2 });

function itemMesh(kind: ItemKind, id: string): Object3D {
  const g = new Group();
  const add = (m: Mesh, x = 0, y = 0, z = 0): Mesh => {
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  switch (kind) {
    case 'weapon': {
      const wm = weaponModel(id);
      if (wm) {
        // lying on its left side, bore horizontal
        const w = wm.low;
        w.rotation.z = Math.PI / 2;
        w.position.y = 0.035;
        g.add(w);
      } else {
        // no authored model yet: an oilcloth-wrapped bundle of the right length
        const len = 1.1;
        const m = add(new Mesh(new CylinderGeometry(0.05, 0.06, len, 10), canvas), 0, 0.055, 0);
        m.rotation.x = Math.PI / 2;
        for (const z of [-0.35, 0.05, 0.4]) {
          const t = add(new Mesh(new TorusGeometry(0.057, 0.008, 6, 14), steel), 0, 0.055, z);
          t.rotation.y = 0;
        }
      }
      break;
    }
    case 'ammo': {
      // a cardboard packet of cartridges
      const m = add(new Mesh(new CylinderGeometry(0.045, 0.045, 0.07, 4), card), 0, 0.035, 0);
      m.rotation.y = Math.PI / 4;
      m.scale.set(1.4, 1, 0.7);
      break;
    }
    case 'grenade': {
      if (findGrenade(id).id === 'stg24') {
        const h = add(new Mesh(new CylinderGeometry(0.013, 0.013, 0.28, 8), wood), 0, 0.035, 0.05);
        h.rotation.x = Math.PI / 2;
        const head = add(new Mesh(new CylinderGeometry(0.035, 0.035, 0.075, 12), fieldGrey), 0, 0.035, -0.12);
        head.rotation.x = Math.PI / 2;
      } else {
        const pts = [0, 0.02, 0.031, 0.033, 0.03, 0.02, 0.008, 0].map((r, i) => new Vector2(r, i * 0.013));
        const body = add(new Mesh(new LatheGeometry(pts, 12), fieldGrey), 0, 0.03, 0);
        body.rotation.x = Math.PI / 2;
      }
      break;
    }
    case 'bandage':
      add(new Mesh(new CylinderGeometry(0.03, 0.03, 0.06, 12), cloth), 0, 0.03, 0);
      break;
    case 'medkit':
    case 'repairkit': {
      const m = add(new Mesh(new CylinderGeometry(0.09, 0.1, 0.12, 8), kind === 'medkit' ? mat(0x6e6a4e, { roughness: 1 }) : canvas), 0, 0.06, 0);
      m.scale.set(1.3, 1, 0.8);
      break;
    }
    case 'binoculars':
      for (const x of [-0.035, 0.035]) {
        const t = add(new Mesh(new CylinderGeometry(0.024, 0.028, 0.11, 12), steel), x, 0.03, 0);
        t.rotation.x = Math.PI / 2;
      }
      add(new Mesh(new SphereGeometry(0.012, 8, 6), steel), 0, 0.03, 0.02);
      break;
  }
  return g;
}

export class GroundItem {
  readonly root = new Group();
  readonly center: Vector3;
  readonly name: string;
  /** Seconds since dropped (items are cleared after a while to keep the scene light). */
  age = 0;
  taken = false;

  constructor(readonly stack: Stack, readonly pos: Vector3, yaw: number) {
    this.root.add(itemMesh(stack.kind, stack.id));
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    this.center = pos.clone().setY(pos.y + 0.1);
    const info = itemInfo(stack.kind, stack.id);
    this.name = stack.kind === 'ammo' ? `${info.name} ×${stack.count}` : stack.count > 1 ? `${info.name} ×${stack.count}` : info.name;
  }
}
