// Oriented-box hit testing shared by vehicles.
import { Quaternion, Vector3 } from 'three';

export interface HitBox {
  zone: string;
  /** Centre and half extents in the vehicle (or turret) local frame. */
  c: Vector3;
  h: Vector3;
}

export interface BoxHit {
  zone: string;
  t: number;
  tExit: number;
  /** Local-space entry normal. */
  nLocal: Vector3;
}

/** Ray (world) against a list of boxes defined in a local frame given by position + orientation. */
export function rayBoxes(boxes: HitBox[], pos: Vector3, quat: Quaternion, origin: Vector3, dir: Vector3, maxDist: number): BoxHit[] {
  const inv = quat.clone().invert();
  const o = origin.clone().sub(pos).applyQuaternion(inv);
  const d = dir.clone().applyQuaternion(inv);
  const hits: BoxHit[] = [];
  for (const b of boxes) {
    let tmin = -Infinity, tmax = Infinity;
    let axis = 0, sign = 0;
    let ok = true;
    for (let k = 0; k < 3 && ok; k++) {
      const oc = (k === 0 ? o.x : k === 1 ? o.y : o.z) - (k === 0 ? b.c.x : k === 1 ? b.c.y : b.c.z);
      const dk = k === 0 ? d.x : k === 1 ? d.y : d.z;
      const hk = k === 0 ? b.h.x : k === 1 ? b.h.y : b.h.z;
      if (Math.abs(dk) < 1e-9) {
        if (oc < -hk || oc > hk) ok = false;
        continue;
      }
      let t1 = (-hk - oc) / dk, t2 = (hk - oc) / dk;
      let s = -1;
      if (t1 > t2) {
        const tt = t1;
        t1 = t2;
        t2 = tt;
        s = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        axis = k;
        sign = s;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) ok = false;
    }
    if (!ok || tmax < 0 || tmin > maxDist) continue;
    const n = new Vector3();
    if (axis === 0) n.x = sign;
    else if (axis === 1) n.y = sign;
    else n.z = sign;
    hits.push({ zone: b.zone, t: Math.max(0, tmin), tExit: tmax, nLocal: n });
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}
