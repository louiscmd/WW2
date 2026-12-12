// Stalingrad, autumn 1942: 9 January Square in the city centre, Pavlov's House and the Gerhardt mill.
//
// A compact, simplified version of the ground (not a survey); layout in src/sim/terrains/stalingrad.ts
// (STALINGRAD). From the west: the German rear in the ruined blocks of the centre; the street along the west side
// of the square with the Milk House and the military shop (Voentorg) the Germans hold, barricaded, an MG in the
// Milk House yard; the L-shaped house to the north-west and the Railwaymen's House beyond it; the square, its
// lawns and paths churned by shells, dead trees, craters, a forward Soviet trench along its east edge; Penzenskaya
// Street with a burnt-out tram and lorries; Pavlov's House facing the square, wired and mined in front, every
// window a firing slot, its four stairwells climbable to the roof; the burnt Zabolotny house north of it; the yard
// behind with the communication trench to the mill and the river; the mill, gutted red brick with its shell holes;
// the riverside streets of burnt wooden houses (only the stoves and chimneys stand); the steep Volga bank with the
// dugouts and the landing stage at the mouth of the gully; the river.
//
// Every apartment block is built from its own plan (length, depth, storeys, bays, damage, the floors that fell):
// none is a copy of another. Ground floors are open to the AI (doorways in the navigation grid); the upper floors,
// stairs and roofs are for players.
// Coordinates: x = east, z = south. The Germans attack from the west.
import { BoxGeometry, Color, CylinderGeometry, MeshStandardMaterial, Vector3 } from 'three';
import { Faction, type SurfaceMaterial } from '../../sim/ballistics';
import { roadEdgeDistance, Vec2 } from '../../sim/terrain';
import { inPlot, inSquare, Plot, STALINGRAD, STALINGRAD_ROADS } from '../../sim/terrains/stalingrad';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { kitMaterial } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { burntCottage, fieldKitchen, foxhole } from './kock';
import { coverLine } from './railwayTown';

const S = STALINGRAD;
const roadDist = (x: number, z: number): number => roadEdgeDistance(STALINGRAD_ROADS, x, z).d;

type Side = 'front' | 'back' | 'left' | 'right';

/** A multi-storey brick block, built from its plan (see block()). */
interface BlockOpts {
  floors: number;
  /** Storey height (m, default 3.2). */
  fh?: number;
  color: number;
  /** Doors on the ground floor: side and position along it (local m from the middle of that side). */
  doors?: [Side, number][];
  /** Stairwells: local x and the floor the stairs reach (floors = the roof, if it has one). */
  stairs?: { x: number; to: number }[];
  /** Concrete floors between the storeys (false: gutted, only the outer walls stand). */
  floorsInside?: boolean;
  roof?: boolean;
  /** 0..1: shell holes in the facades (more higher up). */
  damage?: number;
  /** Collapsed sections: local x range, the storeys still standing there (0 = down to the ground). */
  collapse?: { from: number; to: number; keep: number }[];
  /** Ground-floor windows that are firing positions (cover points inside them); strong for one side. */
  cover?: Side[];
  strong?: Side;
  /** Interior cross walls (local x) with a door in each. */
  partitions?: number[];
  /** Window width (default 1.3) and bay width (default 3.6). */
  window?: number;
  bay?: number;
  /** Burnt out: the upper storeys blackened. */
  burnt?: boolean;
}

const shade = (c: number, k: number): number => {
  const r = Math.min(255, ((c >> 16) & 255) * k), g = Math.min(255, ((c >> 8) & 255) * k), bl = Math.min(255, (c & 255) * k);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};

// ---------------------------------------------------------------------------------------------
// Surfaces: the building kit's brick, plaster, concrete and rubble textures (public/models/buildings/tex) at their
// true scale on every wall, floor and heap of this map, so the blocks read as brick and stucco rather than flat
// paint. Each plan colour picks a texture (red brick, ochre, cream, grey or white stucco) and a brightness; the
// insides of the walls are sooty interior plaster, so every empty window shows a dark room behind it. Without the
// kit (unit tests) the plain colours stand in.
// ---------------------------------------------------------------------------------------------
type Skin = 'brick' | 'ochre' | 'cream' | 'grey' | 'white' | 'concrete' | 'interior' | 'rubble' | 'stone' | 'charred';
/** Kit material and its period (metres per texture repeat, as authored in tools/blender/building_lib.py). */
const KIT: Record<Skin, [string, number]> = {
  brick: ['bld_brick_red', 2], ochre: ['bld_plaster_ochre', 4], cream: ['bld_plaster_cream', 4], grey: ['bld_plaster_grey', 4],
  white: ['bld_plaster_white', 4], concrete: ['bld_concrete', 2], interior: ['bld_interior_plaster', 2], rubble: ['bld_rubble', 1.5],
  stone: ['bld_stone_plinth', 2], charred: ['bld_wood_charred', 1],
};
const skinMats = new Map<string, MeshStandardMaterial>();
type Surf = { m: MeshStandardMaterial; period: number };

/** The kit texture `skin` darkened to `tint` (quantised, so the map keeps a handful of batches), or null without the kit. */
function skinMat(skin: Skin, tint: number): Surf | null {
  const [name, period] = KIT[skin];
  const base = kitMaterial(name);
  if (!base) return null;
  const q = Math.round(Math.max(0.15, Math.min(1.1, tint)) * 6) / 6;
  const key = `${name}|${q.toFixed(3)}`;
  let m = skinMats.get(key);
  if (!m || m.map !== base.map) {
    m = new MeshStandardMaterial({
      map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap, roughness: base.roughness, metalness: 0,
      color: new Color(q, q, q),
    });
    m.normalScale.copy(base.normalScale);
    m.name = `st_${name}_${q.toFixed(2)}`;
    skinMats.set(key, m);
  }
  return { m, period };
}

/** The texture and brightness for a plan colour: red brick, or ochre, cream, grey or white stucco. */
function skinOf(color: number): Surf | null {
  const r = ((color >> 16) & 255) / 255, g = ((color >> 8) & 255) / 255, bl = (color & 255) / 255;
  const l = 0.3 * r + 0.59 * g + 0.11 * bl, sat = r - bl;
  // a city two months under fire: brick dust, smoke and soot over every wall (the kit's clean colours darkened)
  if (r > g * 1.3) return skinMat('brick', (0.85 * l) / 0.36);
  if (sat > 0.27) return skinMat('ochre', (0.62 * l) / 0.6);
  if (sat > 0.12) return skinMat('cream', (0.6 * l) / 0.62);
  if (l > 0.66) return skinMat('white', (0.58 * l) / 0.74);
  return skinMat('grey', (0.64 * l) / 0.6);
}

/** Texture coordinates in metres / period on a box (u along the face, v up it), continuous between neighbours. */
function metricUV(geo: BoxGeometry, cx: number, cy: number, cz: number, yaw: number, period: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const px = cx * c - cz * s, pz = cx * s + cz * c;
  const pos = geo.getAttribute('position'), nrm = geo.getAttribute('normal'), uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
    let u: number, v: number;
    if (ay > 0.5) { u = x + px; v = z + pz; } else if (ax > 0.5) { u = z + pz; v = y + cy; } else { u = x + px; v = y + cy; }
    uv.setXY(i, u / period, v / period);
  }
}

/**
 * A box with its bottom at y drawn with a kit surface (or `color` without the kit). A collider of `surface` unless
 * it is null.
 */
function tbox(b: Builder, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, color: number,
  surface: SurfaceMaterial | null, sf: Surf | null = skinOf(color), opts: { pitch?: number; roll?: number } = {}): void {
  if (!sf) {
    b.box(x, y, z, w, h, d, yaw, color, surface, opts);
    return;
  }
  const geo = new BoxGeometry(w, h, d);
  metricUV(geo, x, y + h / 2, z, yaw, sf.period);
  b.add(geo, sf.m, x, y + h / 2, z, yaw, opts.pitch ?? 0, opts.roll ?? 0);
  if (surface) b.col.addBox(x, y + h / 2, z, w / 2, h / 2, d / 2, yaw, surface, true, true);
}

/**
 * A brick apartment block or works building from its plan: the facades bay by bay (piers, sills and lintels round
 * the empty windows: the glass went in the first days), shell holes, collapsed sections, concrete floors, switch-back
 * stairs in the stairwells (risers of 0.2 m: a man climbs them), the flat roof with its parapet, cross walls with
 * doors. Ground-floor doors are kept open in the navigation grid; ground-floor windows give cover points.
 */
function block(b: Builder, p: Plot, o: BlockOpts): void {
  const fh = o.fh ?? 3.2, t = 0.45, F = o.floors;
  const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
  const at = (lx: number, lz: number): [number, number] => [p.x + lx * c + lz * sn, p.z - lx * sn + lz * c];
  b.footprint(p.x, p.z, p.w, p.d, p.yaw);
  let g = -Infinity, lo = Infinity;
  for (let u = -1; u <= 1; u += 0.5) {
    for (let v = -1; v <= 1; v += 0.5) {
      const h = b.ground(...at((u * p.w) / 2, (v * p.d) / 2));
      g = Math.max(g, h);
      lo = Math.min(lo, h);
    }
  }
  g += 0.1;
  const keep = (lx: number, f: number): boolean => !(o.collapse ?? []).some((k) => lx > k.from && lx < k.to && f >= k.keep);
  const colorAt = (f: number): number => (o.burnt ? shade(o.color, f === 0 ? 0.8 : 0.55 - 0.05 * f) : f === F - 1 ? shade(o.color, 0.93) : o.color);
  const bx = (lx: number, lz: number, w: number, y0: number, y1: number, d: number, color: number, m: SurfaceMaterial | null = 'brick',
    sf: Surf | null = m === 'concrete' ? skinMat('concrete', 0.75) : skinOf(color)): void => {
    if (y1 - y0 < 0.05 || w < 0.05 || d < 0.05) return;
    const [x, z] = at(lx, lz);
    tbox(b, x, y0, z, w, y1 - y0, d, p.yaw, color, m, sf);
  };
  // the inside face of the outer walls: interior plaster, sooted (black where the rooms burnt out)
  const plastered = ((o.color >> 16) & 255) <= ((o.color >> 8) & 255) * 1.3;
  const inner = skinMat('interior', o.burnt || o.floorsInside === false ? 0.15 : 0.22);
  // the ground floor: a slab on the levelled plot
  bx(0, 0, p.w - 2 * t, lo - 0.4, g, p.d - 2 * t, 0x5f5a52, 'concrete');
  const win = o.window ?? 1.3;
  const facade = (side: Side): void => {
    const along = side === 'front' || side === 'back';
    const L = along ? p.w : p.d - 2 * t;
    const off = side === 'front' ? p.d / 2 - t / 2 : side === 'back' ? -(p.d / 2 - t / 2) : side === 'right' ? p.w / 2 - t / 2 : -(p.w / 2 - t / 2);
    // outward normal in local coordinates
    const nl: [number, number] = side === 'front' ? [0, 1] : side === 'back' ? [0, -1] : side === 'right' ? [1, 0] : [-1, 0];
    const n = Math.max(1, Math.round(L / (o.bay ?? 3.6))), bw = L / n;
    const loc = (u: number, inward = 0): [number, number] => (along ? [u, off - nl[1] * inward] : [off - nl[0] * inward, u]);
    // a piece of the wall: one collider, drawn as the facade skin outside and the sooty plaster inside
    const piece = (u0: number, u1: number, y0: number, y1: number, color: number): void => {
      if (u1 - u0 < 0.05 || y1 - y0 < 0.05) return;
      const um = (u0 + u1) / 2;
      if (!inner) {
        const [lx, lz] = loc(um);
        if (along) bx(lx, lz, u1 - u0, y0, y1, t, color);
        else bx(lx, lz, t, y0, y1, u1 - u0, color);
        return;
      }
      const [lx, lz] = loc(um), [ox, oz] = loc(um, -0.2 * t), [ix, iz] = loc(um, 0.3 * t);
      const [cx, cz] = at(lx, lz);
      const hw = along ? (u1 - u0) / 2 : t / 2, hd = along ? t / 2 : (u1 - u0) / 2;
      b.col.addBox(cx, (y0 + y1) / 2, cz, hw, (y1 - y0) / 2, hd, p.yaw, 'brick', true, true);
      // stucco shot off the brick behind it, more of it the harder the house was hit
      const sf = !plastered || b.rng.next() > 0.03 + 0.12 * (o.damage ?? 0) ? skinOf(color) : skinMat('brick', o.burnt ? 0.3 : 0.45);
      if (along) {
        bx(ox, oz, u1 - u0, y0, y1, 0.6 * t, color, null, sf);
        bx(ix, iz, u1 - u0, y0, y1, 0.4 * t, color, null, inner);
      } else {
        bx(ox, oz, 0.6 * t, y0, y1, u1 - u0, color, null, sf);
        bx(ix, iz, 0.4 * t, y0, y1, u1 - u0, color, null, inner);
      }
    };
    // trim proud of the wall (no collider): the cornice, the band over the ground floor, the plinth
    const trim = (u0: number, u1: number, y0: number, y1: number, proud: number, sf: Surf | null, color: number): void => {
      const th = t / 2 + proud, [lx, lz] = loc((u0 + u1) / 2, -th / 2);
      if (along) bx(lx, lz, u1 - u0, y0, y1, th, color, null, sf);
      else bx(lx, lz, th, y0, y1, u1 - u0, color, null, sf);
    };
    for (let f = 0; f < F; f++) {
      const gf = g + f * fh, y0 = f === 0 ? lo - 0.3 : gf, top = g + (f + 1) * fh;
      const color = colorAt(f);
      // each bay: the half-width of its opening, or null where the wall is down
      const ow: (number | null)[] = [];
      const kinds: ('door' | 'win' | 'hole' | 'gone')[] = [];
      const bitten: boolean[] = [];
      for (let i = 0; i < n; i++) {
        const u = -L / 2 + (i + 0.5) * bw;
        const [lx] = loc(u);
        if (!keep(lx, f)) {
          ow.push(null);
          kinds.push('gone');
          continue;
        }
        const door = f === 0 && (o.doors ?? []).some(([sd, du]) => sd === side && Math.abs(du - u) < bw / 2);
        const hole = !door && b.rng.next() < (o.damage ?? 0) * (0.25 + 0.18 * f);
        kinds.push(door ? 'door' : hole ? 'hole' : 'win');
        ow.push(door ? 0.75 : hole ? Math.min(bw / 2 - 0.25, 1.15) : win / 2);
      }
      for (let k = 0; k <= n; k++) {
        const uk = -L / 2 + k * bw;
        const left = k > 0 ? ow[k - 1] : null, right = k < n ? ow[k] : null;
        if (left === null && right === null) continue;
        const a = k === 0 ? uk : left !== null ? -L / 2 + (k - 0.5) * bw + left : uk;
        const e = k === n ? uk : right !== null ? -L / 2 + (k + 0.5) * bw - right : uk;
        // a shell hole takes a bite out of the top of the pier beside it
        const bite = (kinds[k - 1] === 'hole' || kinds[k] === 'hole') && b.rng.next() < 0.4 ? b.rng.range(0.4, 1.4) : 0;
        bitten[k] = bite > 0;
        // brick and plaster weathered unevenly, pier by pier
        if (e - a > 0.05) piece(a, e, y0, top - bite, shade(color, b.rng.range(0.96, 1.02)));
      }
      for (let i = 0; i < n; i++) {
        const kd = kinds[i];
        if (kd === 'gone') continue;
        const u = -L / 2 + (i + 0.5) * bw, h = ow[i]!;
        const sill = kd === 'door' ? 0 : kd === 'hole' ? b.rng.range(0.1, 0.6) : 0.9;
        const head = kd === 'hole' ? fh - b.rng.range(0.2, 0.9) : 2.3;
        if (sill > 0) piece(u - h, u + h, y0, gf + sill, color);
        // soot above the windows where the rooms burnt
        piece(u - h, u + h, gf + head, top, b.rng.next() < (o.burnt ? 0.5 : 0.1) ? shade(color, 0.62) : color);
        const [lx, lz] = loc(u);
        const [wx, wz] = at(lx, lz);
        const nx = nl[0] * c + nl[1] * sn, nz = -nl[0] * sn + nl[1] * c;
        if (kd === 'door') b.doorways.push({ x: wx, z: wz, nx, nz });
        else if (f === 0 && kd === 'win' && (o.cover ?? []).includes(side)) {
          const [ix, iz] = at(...loc(u, 0.95));
          b.cover.push({ x: ix, y: g, z: iz, nx, nz, claimedBy: -1, strong: o.strong === side });
        }
      }
      // the trim: a plinth of rendered concrete, a band over the ground floor, the cornice under the roof line
      const fsf = skinOf(color);
      for (let i = 0; i < n; i++) {
        if (kinds[i] === 'gone') continue;
        const u0 = -L / 2 + i * bw, u1 = u0 + bw;
        if (f === 0 && kinds[i] !== 'door') trim(u0, u1, lo - 0.3, g + 0.55, 0.08, skinMat('concrete', 0.6), 0x6a655c);
        if (f === 1 && !bitten[i] && !bitten[i + 1]) trim(u0, u1, gf - 0.16, gf + 0.12, 0.12, fsf, shade(color, 0.92));
        if (f === F - 1 && !o.roof && !bitten[i] && !bitten[i + 1] && kinds[i] !== 'hole') trim(u0, u1, top - 0.4, top, 0.3, fsf, shade(color, 0.9));
      }
      if (f === F - 1 && o.roof) for (let i = 0; i < n; i++) {
        if (kinds[i] === 'gone' || kinds[i] === 'hole' || bitten[i] || bitten[i + 1]) continue;
        const u0 = -L / 2 + i * bw;
        trim(u0, u0 + bw, top - 0.35, top, 0.32, fsf, shade(color, 0.9));
      }
      // the parapet above the roof
      if (f === F - 1 && o.roof) {
        for (let i = 0; i < n; i++) {
          if (kinds[i] === 'gone') continue;
          const u = -L / 2 + (i + 0.5) * bw;
          piece(u - bw / 2, u + bw / 2, top, top + 0.9, shade(o.color, 0.85));
        }
      }
    }
  };
  for (const sd of ['front', 'back', 'left', 'right'] as Side[]) facade(sd);

  // the stairs: two flights a storey, switching back (lane A up towards +z, lane B back towards -z)
  const nSteps = Math.round(fh / 0.2), rise = fh / nSteps, tread = 0.27, run = nSteps * tread;
  const zr0 = -p.d / 2 + t + 1.3, zr1 = zr0 + run;
  const lane = (sx: number, f: number): number => sx + (f % 2 === 0 ? -0.7 : 0.7);
  for (const st of o.stairs ?? []) {
    for (let f = 0; f < st.to; f++) {
      if (!keep(st.x, f) || !keep(st.x, f + 1 < F ? f + 1 : F - 1)) break;
      const gf = g + f * fh, lx = lane(st.x, f);
      for (let k = 0; k < nSteps; k++) {
        const z = f % 2 === 0 ? zr0 + (k + 0.5) * tread : zr1 - (k + 0.5) * tread;
        bx(lx, z, 1.3, gf, gf + (k + 1) * rise, tread + 0.01, 0x7a756c, 'concrete');
      }
    }
    // the wall of the stairwell (between the two flights the stairs need no wall: an open well)
  }
  // the floors: concrete slabs, open over the flights that come up through them, holed by shells
  const levels = o.floorsInside === false ? [] : Array.from({ length: o.roof ? F : F - 1 }, (_, i) => i + 1);
  const ix0 = -p.w / 2 + t, ix1 = p.w / 2 - t, iz0 = -p.d / 2 + t, iz1 = p.d / 2 - t;
  for (const f of levels) {
    const y = g + f * fh;
    // holes: [x0, x1, z0, z1]
    const holes: [number, number, number, number][] = [];
    for (const st of o.stairs ?? []) if (f <= st.to) {
      const lx = lane(st.x, f - 1);
      holes.push([lx - 0.7, lx + 0.7, zr0 - 0.05, zr1 + 0.05]);
    }
    const nh = Math.floor(b.rng.range(0, 1 + 3 * (o.damage ?? 0)));
    for (let i = 0; i < nh; i++) {
      const hx = b.rng.range(ix0 + 3, ix1 - 3), hz = b.rng.range(iz0 + 1, iz1 - 1), r = b.rng.range(0.9, 2.2);
      if ((o.stairs ?? []).some((st) => Math.abs(hx - st.x) < 4)) continue;
      holes.push([hx - r, hx + r, Math.max(iz0, hz - r), Math.min(iz1, hz + r)]);
    }
    const cuts = new Set<number>([ix0, ix1]);
    for (const [h0, h1] of holes) {
      cuts.add(Math.max(ix0, Math.min(ix1, h0)));
      cuts.add(Math.max(ix0, Math.min(ix1, h1)));
    }
    for (const k of o.collapse ?? []) {
      cuts.add(Math.max(ix0, Math.min(ix1, k.from)));
      cuts.add(Math.max(ix0, Math.min(ix1, k.to)));
    }
    const xs = [...cuts].sort((a, e) => a - e);
    for (let i = 0; i + 1 < xs.length; i++) {
      const x0 = xs[i], x1 = xs[i + 1], xm = (x0 + x1) / 2;
      if (x1 - x0 < 0.05 || !keep(xm, Math.min(f, F - 1))) continue;
      const zh = holes.filter(([h0, h1]) => xm > h0 && xm < h1).map(([, , z0, z1]) => [z0, z1] as [number, number]).sort((a, e) => a[0] - e[0]);
      let z = iz0;
      for (const [z0, z1] of [...zh, [iz1, iz1] as [number, number]]) {
        if (z0 - z > 0.05) bx(xm, (z + z0) / 2, x1 - x0, y - 0.25, y, z0 - z, 0x6d6860, 'concrete');
        z = Math.max(z, z1);
      }
    }
  }
  // cross walls with a door, every storey
  for (const px of o.partitions ?? []) {
    for (let f = 0; f < F; f++) {
      if (!keep(px, f)) continue;
      const gf = g + f * fh, top = g + (f + 1) * fh - 0.25;
      const dz = b.rng.range(-1.5, 1.5);
      bx(px, (iz0 + dz - 0.7) / 2, 0.25, gf, top, dz - 0.7 - iz0, shade(o.color, 0.9), 'brick', inner ?? undefined);
      bx(px, (dz + 0.7 + iz1) / 2, 0.25, gf, top, iz1 - dz - 0.7, shade(o.color, 0.9), 'brick', inner ?? undefined);
      bx(px, dz, 0.25, gf + 2.2, top, 1.4, shade(o.color, 0.9), 'brick', inner ?? undefined);
      if (f === 0) {
        const [x, z] = at(px, dz);
        b.doorways.push({ x, z, nx: c, nz: -sn });
      }
    }
  }
  // rubble where the storeys came down: brick heaps at the foot of the gap, inside and out
  for (const k of o.collapse ?? []) {
    const n = Math.ceil((k.to - k.from) / 2.5);
    for (let i = 0; i < n; i++) {
      const lx = b.rng.range(k.from, k.to), lz = b.rng.range(-p.d / 2 - 2.5, p.d / 2 + 2.5);
      const [x, z] = at(lx, lz);
      const h = b.rng.range(0.5, k.keep === 0 ? 1.6 : 1.0);
      const col = b.rng.next() < 0.6 ? shade(o.color, 0.8) : 0x6a655c;
      tbox(b, x, b.ground(x, z) - 0.3, z, b.rng.range(1.6, 3.2), h + 0.3, b.rng.range(1.4, 2.8), b.rng.range(0, 3), col, 'brick',
        col === 0x6a655c ? skinMat('rubble', 0.8) : skinOf(col), { pitch: b.rng.range(-0.2, 0.2), roll: b.rng.range(-0.2, 0.2) });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------------------------

/** A burnt-out tram car on its bogies (Stalingrad's trams stood where the fighting caught them). */
function tram(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const rust = 0x5a3b2a, char = 0x2a2420;
  for (const lx of [-3.2, 3.2]) {
    const [px, pz] = at(lx, 0);
    b.box(px, g, pz, 2.2, 0.7, 1.6, yaw, char, 'steel');
  }
  // floor, then the body: posts between empty windows, the roof sagging
  b.box(x, g + 0.7, z, 10.4, 0.25, 2.3, yaw, rust, 'steel');
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 6; i++) {
      const [px, pz] = at(-5 + (i * 10) / 6, side * 1.1);
      b.box(px, g + 0.95, pz, 0.18, 1.7, 0.1, yaw, i % 3 === 0 ? char : rust, 'steel');
    }
    const [px, pz] = at(0, side * 1.1);
    b.box(px, g + 0.95, pz, 10.2, 0.85, 0.06, yaw, rust, 'steel');
  }
  for (const lx of [-5.1, 5.1]) {
    const [px, pz] = at(lx, 0);
    b.box(px, g + 0.95, pz, 0.1, 1.7, 2.2, yaw, rust, 'steel');
  }
  b.add(new BoxGeometry(10.2, 0.08, 2.3), mat(char), x, g + 2.72, z, yaw, 0.03, 0.06);
}

/** A burnt lorry (GAZ-AA or Opel), on its rims, the cab gutted. */
function lorryWreck(b: Builder, x: number, z: number, yaw: number, tipped = false): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const rust = 0x4d3a2c, char = 0x221d1a;
  const roll = tipped ? 0.35 : 0;
  b.box(x, g + 0.35, z, 5.2, 0.3, 1.9, yaw, char, 'steel', { roll });
  const [cx, cz] = at(1.6, 0);
  b.box(cx, g + 0.65, cz, 1.6, 1.3, 1.9, yaw, rust, 'steel', { roll });
  const [hx, hz] = at(2.9, 0);
  b.box(hx, g + 0.6, hz, 1.0, 0.8, 1.2, yaw, char, 'steel', { roll });
  const [bxx, bzz] = at(-1.0, 0);
  for (const side of [-1, 1]) {
    const [px, pz] = at(-1.0, side * 0.92);
    b.add(new BoxGeometry(3.0, 0.5, 0.06), mat(char), px, g + 0.9, pz, yaw, 0, roll);
  }
  b.add(new BoxGeometry(3.0, 0.06, 1.9), mat(rust), bxx, g + 0.68, bzz, yaw, 0, roll);
  for (const [lx, lz] of [[2.6, -0.8], [2.6, 0.8], [-1.6, -0.8], [-1.6, 0.8]]) {
    const [px, pz] = at(lx, lz);
    b.add(new CylinderGeometry(0.38, 0.38, 0.18, 10), mat(0x1a1817), px, g + 0.36, pz, yaw, Math.PI / 2, 0);
  }
}

/** A knocked-out Panzer III, burnt: hull, the turret turned off its line. */
function deadTank(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const hull = 0x3d3a33;
  for (const side of [-1, 1]) {
    const [px, pz] = at(0, side * 1.25);
    b.box(px, g, pz, 5.4, 0.95, 0.55, yaw, 0x2a2724, 'steel');
  }
  b.box(x, g + 0.4, z, 5.3, 1.2, 2.0, yaw, hull, 'steel');
  b.box(x, g + 1.6, z, 3.2, 0.5, 2.9, yaw, hull, 'steel');
  const ty = yaw + 0.7;
  const [tx, tz] = at(0.2, 0);
  b.box(tx, g + 2.1, tz, 2.2, 0.85, 1.9, ty, 0x36332d, 'steel');
  const gx = tx + Math.cos(ty) * 1.9, gz = tz - Math.sin(ty) * 1.9;
  b.add(new CylinderGeometry(0.06, 0.07, 2.2, 8), mat(0x2a2724), gx, g + 2.5, gz, ty, 0, Math.PI / 2 - 0.08);
}

/** A tree of the square shot to pieces: the trunk broken off, a limb or two, a stump. */
function deadTree(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  const h = b.rng.range(1.2, 5.5), r = b.rng.range(0.16, 0.3);
  b.cylinder(x, g, z, r * 0.7, r, h, 0x3b3128, 'wood', 7);
  if (h > 2.5 && b.rng.next() < 0.7) {
    const a = b.rng.range(0, 6.28);
    b.add(new CylinderGeometry(r * 0.3, r * 0.45, b.rng.range(1.5, 3), 6), mat(0x3b3128), x + Math.cos(a) * 0.7, g + h * 0.75, z + Math.sin(a) * 0.7, a, 0, 0.9);
  }
  if (b.rng.next() < 0.4) {
    const a = b.rng.range(0, 6.28), L = b.rng.range(3, 6);
    b.add(new CylinderGeometry(r * 0.6, r * 0.8, L, 7), mat(0x342b23), x + Math.cos(a) * (L / 2 + 0.5), g + 0.25, z + Math.sin(a) * (L / 2 + 0.5), -a, 0, Math.PI / 2);
  }
}

/** A brick rubble heap (a man climbs it, it stops bullets). */
function rubble(b: Builder, x: number, z: number, r: number, color = PALETTE.brick): void {
  const n = Math.ceil(r * 1.6);
  for (let i = 0; i < n; i++) {
    const a = b.rng.range(0, 6.28), d = b.rng.range(0, r * 0.7);
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const h = (1 - d / r) * b.rng.range(0.6, 1.3) * Math.min(1.6, r * 0.4);
    const brick = b.rng.next() < 0.65;
    tbox(b, px, b.ground(px, pz) - 0.3, pz, b.rng.range(1.2, 2.6), h + 0.3, b.rng.range(1.0, 2.2), b.rng.range(0, 3),
      brick ? color : 0x6d675e, 'brick', brick ? skinOf(color) : skinMat('rubble', 0.85), { pitch: b.rng.range(-0.25, 0.25), roll: b.rng.range(-0.25, 0.25) });
  }
}

/**
 * A smaller house or workshop shot down to its walls: the outer walls broken off at heights that rise and fall along
 * them (a wall stands highest at the corners, where it is braced, and is torn out lowest where a shell came in),
 * window openings where enough of it stands, the brick of the upper floor heaped inside, a charred beam or two.
 */
function brokenHouse(b: Builder, x: number, z: number, yaw: number, w: number, d: number, h: number, color: number): void {
  b.footprint(x, z, w, d, yaw);
  const g = b.ground(x, z) - 0.2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const t = 0.4, wall = skinOf(color), inner = skinMat('interior', 0.18);
  // corner heights, shared by the two walls meeting there
  const corner = [0, 1, 2, 3].map(() => h * b.rng.range(0.45, 1));
  // walls: from corner a to corner b along local x or z
  const walls: [number, number, number, number, number, number][] = [
    [-w / 2, -d / 2, w / 2, -d / 2, 0, 1], [w / 2, -d / 2, w / 2, d / 2, 1, 2], [w / 2, d / 2, -w / 2, d / 2, 2, 3], [-w / 2, d / 2, -w / 2, -d / 2, 3, 0],
  ];
  const doorWall = Math.floor(b.rng.next() * 4);
  walls.forEach(([ax, az, ex, ez, ca, cb], wi) => {
    const L = Math.hypot(ex - ax, ez - az), along = Math.abs(ex - ax) > 0.1;
    const n = Math.max(2, Math.round(L / 1.6)), sl = L / n;
    // where a shell tore the wall out (a dip in the profile), and the door
    const breach = b.rng.next() < 0.7 ? b.rng.range(0.2, 0.8) : -1, bw = b.rng.range(0.12, 0.3);
    const door = wi === doorWall ? Math.floor(b.rng.range(1, n - 1)) : -1;
    for (let i = 0; i < n; i++) {
      const tm = (i + 0.5) / n;
      let hh = corner[ca] + (corner[cb] - corner[ca]) * tm;
      hh *= 1 - 0.55 * Math.sin(Math.PI * tm) * b.rng.range(0.2, 1);
      if (breach >= 0 && Math.abs(tm - breach) < bw) hh *= b.rng.range(0, 0.3);
      hh += b.rng.range(-0.25, 0.25);
      if (hh < 0.35) continue;
      const lx = ax + (ex - ax) * tm, lz = az + (ez - az) * tm;
      const [px, pz] = at(lx, lz);
      const sw = along ? sl + 0.01 : t, sd = along ? t : sl + 0.01;
      // window bays (every other segment, where the wall stands above the lintel), the door
      const win = i % 2 === 1 && hh > 2.5 && i !== door;
      const parts: [number, number][] = i === door ? (hh > 2.4 ? [[2.15, hh]] : []) : win ? [[0, 0.95], [2.15, hh]] : [[0, hh]];
      for (const [y0, y1] of parts) {
        b.col.addBox(px, g + (y0 + y1) / 2, pz, sw / 2, (y1 - y0) / 2, sd / 2, yaw, 'brick', true, true);
        if (!wall || !inner) {
          b.box(px, g + y0, pz, sw, y1 - y0, sd, yaw, color, null);
          continue;
        }
        // facade outside, plaster inside (the outward normal points away from the middle of the house)
        const nx = along ? 0 : Math.sign(lx), nz = along ? Math.sign(lz) : 0;
        const [ox, oz] = at(lx + nx * 0.1, lz + nz * 0.1), [ix, iz] = at(lx - nx * 0.1, lz - nz * 0.1);
        tbox(b, ox, g + y0, oz, along ? sw : t / 2, y1 - y0, along ? t / 2 : sd, yaw, color, null, wall);
        tbox(b, ix, g + y0, iz, along ? sw : t / 2, y1 - y0, along ? t / 2 : sd, yaw, color, null, inner);
      }
      if (i === door) b.doorways.push({ x: px, z: pz, nx: along ? Math.sign(lz) * s : Math.sign(lx) * c, nz: along ? Math.sign(lz) * c : -Math.sign(lx) * s });
    }
  });
  // the upper floor fallen in: brick heaps against the walls and in the middle
  const nr = Math.ceil((w * d) / 30);
  for (let i = 0; i < nr; i++) {
    const [px, pz] = at(b.rng.range(-w / 2 + 1, w / 2 - 1), b.rng.range(-d / 2 + 1, d / 2 - 1));
    const brick = b.rng.next() < 0.55;
    tbox(b, px, g - 0.2, pz, b.rng.range(1.2, 2.8), b.rng.range(0.4, 1.2), b.rng.range(1.0, 2.4), b.rng.range(0, 3), brick ? color : 0x6a655c, 'brick',
      brick ? wall : skinMat('rubble', 0.75), { pitch: b.rng.range(-0.2, 0.2), roll: b.rng.range(-0.2, 0.2) });
  }
  for (let i = 0; i < 2; i++) {
    const [px, pz] = at(b.rng.range(-w / 3, w / 3), b.rng.range(-d / 3, d / 3));
    tbox(b, px, g + b.rng.range(0.3, 1.4), pz, 0.24, 0.24, b.rng.range(3, 6), b.rng.range(0, 3), PALETTE.woodDark, null, skinMat('charred', 0.7),
      { pitch: b.rng.range(-0.5, 0.5) });
  }
}

/** All that is left of a wooden house: the chimney stack on its stove base in a patch of ash and cinders. */
function loneChimney(b: Builder, x: number, z: number, yaw: number): void {
  b.footprint(x, z, 4, 4, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const g = b.ground(x, z);
  const brick = skinOf(0x7a4434), soot = skinMat('charred', 0.5);
  for (let i = 0; i < 3; i++) {
    const [px, pz] = at(b.rng.range(-2.5, 2.5), b.rng.range(-2, 2));
    tbox(b, px, b.ground(px, pz) - 0.06, pz, b.rng.range(2.5, 4.5), 0.08, b.rng.range(2, 3.5), yaw + b.rng.range(-0.5, 0.5), 0x2c2824, null, soot);
  }
  const stove = b.rng.range(0.9, 1.7), h = b.rng.range(3.2, 5.6);
  tbox(b, x, g - 0.3, z, b.rng.range(1.4, 2.0), stove + 0.3, b.rng.range(1.1, 1.5), yaw, 0x7a4434, 'brick', brick);
  const [cx, cz] = at(b.rng.range(-0.4, 0.4), 0);
  tbox(b, cx, g + stove, cz, 0.62, h - stove, 0.62, yaw, 0x7a4434, 'brick', brick);
  b.add(new BoxGeometry(0.66, 0.8, 0.66), mat(0x241e1a), cx, g + h - 0.4, cz, yaw);
  // the iron of the house: a bed frame, a bucket, roof sheets blown off
  for (let i = 0; i < 2; i++) {
    const [px, pz] = at(b.rng.range(-3, 3), b.rng.range(-2.5, 2.5));
    b.add(new BoxGeometry(b.rng.range(1.2, 2), 0.03, b.rng.range(0.7, 1)), mat(0x4a4744, { metalness: 0.4 }), px, b.ground(px, pz) + 0.05, pz,
      b.rng.range(0, 3), b.rng.range(-0.15, 0.15), b.rng.range(-0.1, 0.1));
  }
}

/** A plank shed or summer kitchen burnt to a charred corner: two low walls, fallen boards, a sheet of roof iron. */
function charredShed(b: Builder, x: number, z: number, yaw: number, w: number, d: number): void {
  b.footprint(x, z, w, d, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const char = skinMat('charred', 0.55), g = b.ground(x, z);
  const ks = b.rng.next() < 0.5 ? -1 : 1, kz = b.rng.next() < 0.5 ? -1 : 1;
  // the corner still standing, burnt down at a slant (in steps)
  const lw = w * b.rng.range(0.5, 0.85), ld = d * b.rng.range(0.4, 0.8), h0 = b.rng.range(1.6, 2.6);
  for (let i = 0; i < 4; i++) {
    const f = i / 4, sl = lw / 4;
    const [px, pz] = at(ks * (w / 2 - sl / 2 - f * lw), kz * d / 2);
    tbox(b, px, g - 0.1, pz, sl, h0 * (1 - f * 0.7), 0.15, yaw, 0x2a241f, 'wood', char);
    const sd = ld / 4;
    const [qx, qz] = at(ks * w / 2, kz * (d / 2 - sd / 2 - f * ld));
    tbox(b, qx, g - 0.1, qz, 0.15, h0 * (1 - f * 0.75), sd, yaw, 0x2a241f, 'wood', char);
  }
  for (let i = 0; i < 4; i++) {
    const [px, pz] = at(b.rng.range(-w / 2, w / 2), b.rng.range(-d / 2, d / 2));
    tbox(b, px, b.ground(px, pz) + 0.05, pz, b.rng.range(1.5, 3), 0.05, 0.22, yaw + b.rng.range(-1, 1), 0x2a241f, null, char, { roll: b.rng.range(-0.1, 0.1) });
  }
  const [rx, rz] = at(-ks * w * 0.2, -kz * d * 0.1);
  b.add(new BoxGeometry(2.2, 0.03, 1.4), mat(0x55504a, { metalness: 0.45, roughness: 0.6 }), rx, b.ground(rx, rz) + 0.35, rz, yaw + 0.4, 0.25, 0.1);
}

/** A street barricade: rubble, beams and a few sandbags, cover on the side away from `threat`. */
function barricade(b: Builder, ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number }): void {
  const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
  const n = Math.ceil(len / 2.2);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const r = b.rng.next();
    if (r < 0.45) b.box(x, b.ground(x, z) - 0.2, z, 2.3, b.rng.range(1.0, 1.4), 1.1, yaw + b.rng.range(-0.15, 0.15), r < 0.2 ? 0x6d675e : PALETTE.brick, 'brick');
    else if (r < 0.75) b.box(x, b.ground(x, z) - 0.1, z, 2.2, 1.1, 0.7, yaw, PALETTE.sandbag, 'sandbag');
    else b.box(x, b.ground(x, z) + 0.2, z, 2.6, 0.3, 0.3, yaw + b.rng.range(-0.4, 0.4), PALETTE.woodDark, 'wood', { roll: b.rng.range(-0.4, 0.4) });
  }
  coverLine(b, ax, az, bx, bz, threat);
}

/** A dugout cut into the river bank: timber frame, a door, earth over the roof. */
function dugout(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.box(x - 0.6, g - 0.4, z, 1.4, 2.4, 3.2, 0, PALETTE.earth, 'earth');
  b.box(x + 0.25, g, z - 1.1, 0.25, 2.0, 0.25, 0, PALETTE.woodDark, 'wood');
  b.box(x + 0.25, g, z + 1.1, 0.25, 2.0, 0.25, 0, PALETTE.woodDark, 'wood');
  b.box(x + 0.25, g + 2.0, z, 0.3, 0.3, 2.6, 0, PALETTE.woodDark, 'wood');
  b.add(new BoxGeometry(0.05, 1.8, 1.9), mat(0x3a2e22), x + 0.15, g + 0.9, z);
}

/** A Volga boat (the ferries that brought the 13th Guards over by night): a low wooden hull. */
function boat(b: Builder, x: number, z: number, yaw: number, wreck = false): void {
  const y = wreck ? -0.4 : 0.05;
  b.box(x, y, z, 7.5, 0.9, 2.4, yaw, wreck ? 0x2c241c : 0x4e4234, wreck ? 'wood' : null, { roll: wreck ? 0.3 : 0 });
  b.add(new BoxGeometry(2.0, 0.6, 1.6), mat(0x3a3128), x, y + 1.1, z, yaw);
}

// ---------------------------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------------------------
export function buildStalingrad(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1942_09_27);
  const guns: EmplacementDef[] = [];
  const posts: { x: number; z: number; kind: 'rifle' | 'mortar' }[] = [];
  const WEST = { x: -300, z: 0 }, EAST = { x: 300, z: 0 };
  const sp = S.spawns, zn = S.zones;
  const KEEP: { x: number; z: number; r: number }[] = [
    { ...S.germanBase, r: 26 }, { ...S.sovietBase, r: 20 },
    ...Object.values(sp).map((p) => ({ ...p, r: 9 })), ...Object.values(zn).map((p) => ({ ...p, r: 7 })),
  ];
  const clear = (x: number, z: number, m = 0): boolean => KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + m);
  // shell holes (x, z, radius of the dug bowl)
  const holes: [number, number, number][] = [];
  /** A shell hole dug into the height grid, its rim thrown up, clods of earth and brick round it; false if no room. */
  const shellHole = (x: number, z: number, r: number): boolean => {
    const R = Math.max(4.2, r * 1.8);
    if (!clear(x, z, R + 2) || holes.some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr + R * 0.8)) return false;
    b.col.crater(x, z, R, 0.6 + 0.2 * r);
    holes.push([x, z, R]);
    const n = 4 + Math.floor(b.rng.next() * 4);
    for (let i = 0; i < n; i++) {
      const a = b.rng.range(0, 6.28), dd = R * b.rng.range(0.9, 1.25), px = x + Math.cos(a) * dd, pz = z + Math.sin(a) * dd;
      const brick = b.rng.next() < 0.3;
      tbox(b, px, b.ground(px, pz) - 0.15, pz, b.rng.range(0.3, 0.9), b.rng.range(0.2, 0.4), b.rng.range(0.3, 0.8), b.rng.range(0, 3),
        brick ? PALETTE.brick : PALETTE.earth, null, brick ? skinOf(PALETTE.brick) : skinMat('rubble', 0.55), { pitch: b.rng.range(-0.3, 0.3) });
    }
    // a man lies in it facing either way
    b.cover.push({ x: x - R * 0.45, y: b.ground(x - R * 0.45, z), z, nx: -1, nz: 0, claimedBy: -1 });
    b.cover.push({ x: x + R * 0.45, y: b.ground(x + R * 0.45, z), z, nx: 1, nz: 0, claimedBy: -1 });
    return true;
  };

  // ======================== Pavlov's House ========================
  // Four storeys, four stairwells entered from the yard (east); the long west facade on Penzenskaya Street faces the
  // square. Local x runs north (-z) to south, local +z is east (the yard), so 'front' is the yard side and 'back' the
  // square. The north-west end was holed by the guns; the defenders broke through between the stairwells.
  const P = S.pavlov;
  block(b, P, {
    floors: 4, color: 0xa08a6a, roof: true, damage: 0.35,
    doors: [['front', -21], ['front', -7], ['front', 7], ['front', 21], ['back', -14], ['left', 0]],
    stairs: [{ x: -21, to: 4 }, { x: 7, to: 3 }],
    partitions: [-14, 0, 14],
    cover: ['back', 'left', 'right'], strong: 'back',
    collapse: [{ from: 22, to: 29, keep: 3 }],
  });
  // the Maxim at the north-west corner, behind sandbags, along the square and the street
  // (the house's own guns fired from the windows; the emplaced Maxim of its group is in the forward trench, below)
  // mines and wire in front of the house: the wire in short lengths along the street edge (gaps where the
  // defenders' paths ran), mine warning stakes. The 5.5 m gaps sit on the 2 m navigation grid (cell centres on odd z):
  // after the wire is widened by a man's radius two cells stay open in each, so the AI can still get through.
  for (let z = -45; z < 10; z += 10) b.barbedWire(64, z, 64, z + 4.5);
  for (let i = 0; i < 10; i++) {
    const x = b.rng.range(60, 70), z = b.rng.range(-44, 8), g = b.ground(x, z);
    b.add(new BoxGeometry(0.05, 0.6, 0.05), mat(PALETTE.woodDark), x, g + 0.3, z);
  }
  // the yard: sandbagged entrances, the field kitchen in the lee of the house, ammunition boxes
  for (const lx of [-21, -7, 7, 21]) {
    const z = P.z + lx, x = P.x + 8.4;
    b.sandbags(x, z - 2.4, x + 1.6, z - 2.0, EAST, 1.0);
    b.sandbags(x, z + 2.4, x + 1.6, z + 2.0, EAST, 1.0);
  }
  fieldKitchen(b, P.x + 18, P.z + 18, 1.4, 0x4a4a36);
  crates(b, P.x + 14, P.z - 16, 5);

  // ======================== The Zabolotny house (burnt) ========================
  block(b, S.zabolotny, {
    floors: 4, color: 0xa08a6c, burnt: true, damage: 0.7, floorsInside: false,
    doors: [['front', -6], ['front', 9], ['back', 3]],
    collapse: [{ from: -16, to: -5, keep: 1 }, { from: 6, to: 16, keep: 2 }],
    cover: ['back', 'left'],
  });

  // ======================== The Gerhardt mill ========================
  // Red brick, four high storeys, the floors burnt out, the roof gone; tall windows and the shell holes the
  // whole siege put in it. The engine house beside it, lower.
  block(b, S.mill, {
    floors: 4, fh: 4.0, color: 0x7c4433, floorsInside: false, damage: 0.75, window: 1.5, bay: 3.75,
    doors: [['left', -3], ['front', 4], ['back', -6], ['right', 2]],
    cover: ['left', 'back', 'front'], strong: 'left',
    collapse: [{ from: 8, to: 15, keep: 3 }],
  });
  // a fragment of the first floor in the north-east corner, reached up a heap of fallen brick
  {
    const M = S.mill, g0 = b.ground(M.x, M.z), y = g0 + 4.1;
    b.box(M.x + 11.25, y - 0.3, M.z - 5.5, 6.5, 0.3, 8, 0, 0x6d6860, 'concrete');
    for (let k = 0; k < 14; k++) b.box(M.x + 8 - (13.5 - k) * 0.32, g0, M.z - 7.6, 0.33, (4.1 * (k + 1)) / 14, 3.2, 0, k % 2 ? 0x7a3f2c : 0x6d675e, 'brick');
  }
  block(b, S.millAnnex, {
    floors: 2, fh: 3.8, color: 0x733d2e, floorsInside: false, damage: 0.5,
    doors: [['right', 0], ['front', -3]], cover: ['front', 'back'],
  });
  guns.push(gunNest(b, 'maxim1910', 128, 52, { x: 0, z: 20 }, 'Mill, west side: the south half of the square and Penzenskaya Street'));

  // ======================== The square ========================
  const SQ = S.square;
  // shell holes dug into the lawns (bowls in the ground itself, the earth thrown up into a rim a man can lie behind),
  // more of them towards the German side where the Soviet guns from across the river fell, none on the trench line
  for (let i = 0; i < 70 && holes.length < 30; i++) {
    const x = Math.max(SQ.minX + 3, b.rng.range(SQ.minX + 3, 12) - b.rng.range(0, 14) * b.rng.next()), z = b.rng.range(SQ.minZ + 4, SQ.maxZ - 4);
    shellHole(x, z, b.rng.range(1.4, 3.6));
  }
  // dead trees where the lawns were, along the old paths
  for (let i = 0; i < 46; i++) {
    const x = b.rng.range(SQ.minX + 4, SQ.maxX - 4), z = b.rng.range(SQ.minZ + 4, SQ.maxZ - 4);
    if (clear(x, z, 4) && !holes.some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr * 0.7)) deadTree(b, x, z);
  }
  // the Soviet forward trench along the east edge of the square, zig-zag, two gaps for crossing
  const fwd: Vec2[][] = [
    [{ x: 26, z: -88 }, { x: 31, z: -74 }, { x: 25, z: -60 }, { x: 30, z: -46 }],
    [{ x: 29, z: -32 }, { x: 24, z: -18 }, { x: 30, z: -4 }, { x: 25, z: 10 }, { x: 30, z: 24 }],
    [{ x: 28, z: 64 }, { x: 24, z: 78 }, { x: 30, z: 92 }],
  ];
  for (const tr of fwd) b.trench(tr, WEST);
  guns.push(gunNest(b, 'maxim1910', 31, -39, { x: -70, z: -44 }, "Forward trench in front of Pavlov's House: across the square to the Voentorg and the Milk House"));
  guns.push(gunNest(b, 'maxim1910', 33, 38, { x: -70, z: 30 }, 'Forward trench at the east edge of the square: across the lawns to the Milk House'));
  for (const tr of fwd) for (let i = 0; i + 1 < tr.length; i++) posts.push({ x: (tr[i].x + tr[i + 1].x) / 2, z: (tr[i].z + tr[i + 1].z) / 2, kind: 'rifle' });
  // brick heaps blown out of the blocks round the square, a fallen lamp post, paving torn up by shells
  for (const [x, z, r, c] of [[-44, -70, 2.6, 0xb9b3a4], [-30, 34, 2.2, 0x9d968a], [-8, -30, 1.8, 0xa08a6a], [8, 74, 2.4, 0x8a4a35], [-50, 88, 2.0, 0xb89a66],
    [14, -90, 2.2, 0x9d968a], [-20, 10, 1.6, 0x8a4a35], [4, 30, 1.8, 0xb9b3a4]] as [number, number, number, number][]) {
    if (clear(x, z, r + 2)) rubble(b, x, z, r, c);
  }
  for (const [x, z, yaw] of [[-12, -52, 0.6], [18, 12, 2.2], [-38, 60, 1.1]] as [number, number, number][]) {
    const g = b.ground(x, z);
    b.add(new CylinderGeometry(0.07, 0.1, 6.5, 6), mat(0x2c2a27, { metalness: 0.5 }), x, g + 0.12, z, yaw, 0, Math.PI / 2);
  }
  // German foxholes at the west edge of the square
  for (let z = -86; z < 92; z += b.rng.range(14, 22)) {
    const x = SQ.minX + b.rng.range(3, 9);
    if (clear(x, z, 3)) foxhole(b, x, z, EAST);
  }

  // ======================== Penzenskaya Street ========================
  tram(b, S.penzenskayaX + 2, 70, Math.PI / 2 + 0.05);
  lorryWreck(b, S.penzenskayaX - 3, -96, Math.PI / 2 + 0.3);
  lorryWreck(b, S.penzenskayaX + 3, 30, -Math.PI / 2 + 0.2, true);
  deadTank(b, 4, -70, 0.4);
  rubble(b, 150, -124, 3.2, 0xb59c78);

  // ======================== The German side ========================
  block(b, S.milkHouse, {
    floors: 3, color: 0xb9b3a4, roof: true, damage: 0.45,
    doors: [['back', -10], ['back', 8], ['front', 0], ['right', 0]],
    stairs: [{ x: -4, to: 3 }], partitions: [-12, 10],
    cover: ['front', 'left', 'right'], strong: 'front',
    collapse: [{ from: 12, to: 19, keep: 1 }],
  });
  guns.push(gunNest(b, 'mg34_lafette', -84, -26, { x: 72, z: -20 }, "Milk House yard: straight across the square at Pavlov's House"));
  block(b, S.voentorg, {
    floors: 4, color: 0xb89a66, damage: 0.55, floorsInside: true,
    doors: [['back', -6], ['front', 4], ['left', 2]], stairs: [{ x: 8, to: 3 }], partitions: [-4],
    cover: ['front', 'right'],
    collapse: [{ from: -15, to: -8, keep: 2 }],
  });
  block(b, S.lHouseA, {
    floors: 5, color: 0x9d968a, damage: 0.5, floorsInside: true,
    doors: [['back', -24], ['back', 0], ['back', 22], ['front', -10], ['front', 14]],
    stairs: [{ x: -24, to: 4 }, { x: 22, to: 2 }], partitions: [-12, 10],
    cover: ['front', 'right'],
    collapse: [{ from: 28, to: 36, keep: 2 }],
  });
  block(b, S.lHouseB, {
    floors: 5, color: 0x958e82, damage: 0.55, floorsInside: true,
    doors: [['front', -6], ['back', 12], ['left', 0]], partitions: [8],
    cover: ['front'],
    collapse: [{ from: -25, to: -14, keep: 3 }],
  });
  block(b, S.railwaymen, {
    floors: 4, color: 0x8a4a35, damage: 0.65, floorsInside: false,
    doors: [['front', -8], ['front', 10], ['back', 0]], cover: ['front'],
    collapse: [{ from: -22, to: -12, keep: 1 }],
  });
  guns.push(gunNest(b, 'mg34_lafette', 34, -122, { x: 20, z: -10 }, "L-shaped house, south side: down the east half of the square to Pavlov's House"));
  // barricades across the street west of the square (rubble, beams, bags), gaps for the attack
  barricade(b, S.westStreetX - 5, -64, S.westStreetX + 5, -66, EAST);
  barricade(b, S.westStreetX - 5, 58, S.westStreetX + 5, 56, EAST);
  barricade(b, S.westStreetX - 6, -112, S.westStreetX + 6, -112, EAST);

  // ======================== The rest of the city: ruined blocks, each its own ========================
  // German rear (west of the street) and the blocks north and south of the square
  const ruins: [Plot, BlockOpts][] = [
    [{ x: -168, z: 56, w: 26, d: 12, yaw: 1.55 }, { floors: 3, color: 0xc4b79a, damage: 0.6, floorsInside: false, doors: [['front', 4], ['back', -6]], collapse: [{ from: 4, to: 13, keep: 1 }] }],
    [{ x: -176, z: -52, w: 34, d: 14, yaw: 1.62 }, { floors: 2, color: 0xa79b84, damage: 0.5, floorsInside: false, doors: [['front', -8], ['front', 9]], cover: ['front'] }],
    [{ x: -240, z: -140, w: 22, d: 13, yaw: 0.1 }, { floors: 3, color: 0x7f4434, damage: 0.8, floorsInside: false, doors: [['front', 0]], collapse: [{ from: -11, to: 2, keep: 0 }] }],
    [{ x: -238, z: 148, w: 30, d: 12, yaw: -0.05 }, { floors: 4, color: 0xb3a68c, damage: 0.55, floorsInside: false, doors: [['back', -5], ['front', 7]], collapse: [{ from: 7, to: 15, keep: 2 }] }],
    [{ x: -140, z: 150, w: 40, d: 14, yaw: 0.02 }, { floors: 3, color: 0x9a8e78, damage: 0.45, floorsInside: true, doors: [['back', -12], ['back', 10], ['front', 0]], stairs: [{ x: -2, to: 2 }], cover: ['back'] }],
    [{ x: -250, z: 52, w: 18, d: 11, yaw: 0.0 }, { floors: 2, color: 0x8b5038, damage: 0.4, floorsInside: false, doors: [['right', 0], ['front', -3]] }],
    [{ x: -30, z: 146, w: 44, d: 13, yaw: 0.0 }, { floors: 4, color: 0xbfae8c, damage: 0.5, floorsInside: true, roof: true, doors: [['back', -14], ['back', 12], ['front', 0]], stairs: [{ x: -14, to: 4 }], partitions: [2], cover: ['back'], collapse: [{ from: 14, to: 22, keep: 2 }] }],
    [{ x: 84, z: 150, w: 30, d: 12, yaw: 0.04 }, { floors: 3, color: 0x93877a, damage: 0.6, floorsInside: false, doors: [['back', -6], ['back', 8]], cover: ['back'], collapse: [{ from: -15, to: -6, keep: 1 }] }],
    [{ x: -100, z: -150, w: 24, d: 13, yaw: 0.0 }, { floors: 4, color: 0xa69a82, damage: 0.65, floorsInside: false, doors: [['front', 0]], collapse: [{ from: 2, to: 12, keep: 0 }] }],
    [{ x: 104, z: -160, w: 36, d: 14, yaw: -0.03 }, { floors: 5, color: 0x8f877a, damage: 0.55, floorsInside: false, doors: [['front', -10], ['front', 8]], cover: ['front'], collapse: [{ from: -18, to: -8, keep: 2 }, { from: 9, to: 18, keep: 3 }] }],
    [{ x: -40, z: -246, w: 50, d: 14, yaw: 0.03 }, { floors: 4, color: 0xb6a888, damage: 0.5, floorsInside: false, doors: [['front', -14], ['front', 12]], collapse: [{ from: -25, to: -14, keep: 1 }] }],
    [{ x: 196, z: -62, w: 20, d: 10, yaw: 0.08 }, { floors: 2, color: 0x8a4a35, damage: 0.55, floorsInside: false, doors: [['left', 0], ['back', 3]], cover: ['left'] }],
    [{ x: 250, z: 46, w: 28, d: 14, yaw: 1.5 }, { floors: 3, color: 0xc8bca0, damage: 0.6, floorsInside: false, doors: [['back', -6], ['front', 8]], collapse: [{ from: 6, to: 14, keep: 1 }] }],
    [{ x: 300, z: -150, w: 24, d: 12, yaw: 1.62 }, { floors: 2, color: 0x7d4636, damage: 0.5, floorsInside: false, doors: [['back', 0]] }],
  ];
  for (const [p, o] of ruins) block(b, p, o);

  // The blocks filled in, so the centre reads as a city of the 1930s (perimeter blocks of brick and stuccoed flats
  // along the streets, courtyards behind them) and not islands in a field. Each plan is its own: lengths, depths,
  // storeys, colours, the sections that fell. The lanes the fight runs along are left open: Penzenskaya Street,
  // the square, the yard between Pavlov's House and the mill, the street west of the square.
  const infill: [Plot, BlockOpts][] = [
    // east of Penzenskaya, between the Zabolotny house and the riverside lane
    [{ x: 150, z: -78, w: 26, d: 11, yaw: 0.0 }, { floors: 2, color: 0xa3927a, damage: 0.6, floorsInside: false, doors: [['back', -6], ['front', 5]], cover: ['back'], collapse: [{ from: 4, to: 13, keep: 1 }] }],
    // a low ruin stub between the house and the mill: cover for whoever pushes on from the house
    [{ x: 106, z: 84, w: 18, d: 10, yaw: 0.12 }, { floors: 2, color: 0x8e5a40, damage: 0.7, floorsInside: false, doors: [['left', 0], ['right', 1]], cover: ['left', 'back'], collapse: [{ from: -9, to: 1, keep: 0 }, { from: 1, to: 9, keep: 1 }] }],
    // the school east of the mill (three storeys, stuccoed, the roof burnt off)
    [{ x: 200, z: 30, w: 32, d: 13, yaw: 1.57 }, { floors: 3, color: 0xc9b896, damage: 0.55, floorsInside: true, doors: [['back', -8], ['back', 9], ['front', 0]], stairs: [{ x: -8, to: 2 }], partitions: [2], cover: ['back'], collapse: [{ from: 10, to: 16, keep: 1 }] }],
    // north of Solnechnaya Street, east side
    [{ x: 170, z: -152, w: 30, d: 12, yaw: 0.05 }, { floors: 3, color: 0xb2a07e, damage: 0.5, floorsInside: false, doors: [['front', -7], ['front', 8]], collapse: [{ from: -15, to: -7, keep: 1 }] }],
    [{ x: 92, z: -212, w: 42, d: 13, yaw: 0.02 }, { floors: 4, color: 0x9a8c76, damage: 0.55, floorsInside: false, doors: [['front', -12], ['front', 10]], collapse: [{ from: 12, to: 21, keep: 2 }] }],
    [{ x: 160, z: -236, w: 22, d: 14, yaw: 1.6 }, { floors: 2, color: 0x7e4535, damage: 0.65, floorsInside: false, doors: [['back', 0]] }],
    [{ x: 26, z: -200, w: 30, d: 12, yaw: 0.0 }, { floors: 3, color: 0xa89c86, damage: 0.6, floorsInside: false, doors: [['front', -6], ['back', 7]], collapse: [{ from: -15, to: -4, keep: 0 }] }],
    [{ x: 10, z: -272, w: 36, d: 13, yaw: -0.02 }, { floors: 4, color: 0xbcae92, damage: 0.45, floorsInside: false, doors: [['front', 0], ['back', -9]], collapse: [{ from: -18, to: -10, keep: 2 }] }],
    // south of the square and the mill
    [{ x: 150, z: 160, w: 36, d: 13, yaw: 0.03 }, { floors: 4, color: 0x988a72, damage: 0.55, floorsInside: true, roof: true, doors: [['back', -10], ['back', 9], ['front', 0]], stairs: [{ x: -10, to: 4 }], partitions: [0], cover: ['back'], collapse: [{ from: 10, to: 18, keep: 2 }] }],
    [{ x: 110, z: 222, w: 28, d: 12, yaw: -0.04 }, { floors: 3, color: 0xc0b08e, damage: 0.6, floorsInside: false, doors: [['back', 5], ['front', -4]], collapse: [{ from: -14, to: -5, keep: 1 }] }],
    [{ x: 28, z: 150, w: 30, d: 12, yaw: 0.0 }, { floors: 3, color: 0x8b4c37, damage: 0.65, floorsInside: false, doors: [['back', -5], ['front', 6]], cover: ['back'], collapse: [{ from: 6, to: 15, keep: 0 }] }],
    [{ x: 18, z: 204, w: 34, d: 13, yaw: 0.06 }, { floors: 4, color: 0xa69a84, damage: 0.5, floorsInside: false, doors: [['back', -8], ['back', 9]], collapse: [{ from: -17, to: -9, keep: 1 }] }],
    [{ x: -44, z: 232, w: 26, d: 12, yaw: 1.52 }, { floors: 5, color: 0xb7aa8e, damage: 0.55, floorsInside: false, doors: [['front', 0], ['back', 4]], collapse: [{ from: 6, to: 13, keep: 3 }] }],
    // the German side: blocks west of the street, the rear
    [{ x: -140, z: 92, w: 30, d: 12, yaw: 1.57 }, { floors: 3, color: 0xa5937a, damage: 0.55, floorsInside: false, doors: [['front', -5], ['back', 6]], cover: ['front'], collapse: [{ from: 8, to: 15, keep: 1 }] }],
    [{ x: -212, z: 96, w: 24, d: 12, yaw: 0.04 }, { floors: 2, color: 0x7f4a38, damage: 0.5, floorsInside: false, doors: [['front', 0], ['right', 0]] }],
    [{ x: -140, z: -100, w: 26, d: 12, yaw: 0.0 }, { floors: 3, color: 0xb3a587, damage: 0.6, floorsInside: false, doors: [['back', -6], ['front', 6]], cover: ['back'], collapse: [{ from: -13, to: -4, keep: 1 }] }],
    [{ x: -204, z: -98, w: 36, d: 13, yaw: 0.05 }, { floors: 4, color: 0x958976, damage: 0.55, floorsInside: true, doors: [['back', -10], ['back', 9], ['front', 0]], stairs: [{ x: -10, to: 3 }], partitions: [0], cover: ['back'], collapse: [{ from: 10, to: 18, keep: 1 }] }],
    [{ x: -284, z: -96, w: 30, d: 12, yaw: -0.06 }, { floors: 2, color: 0xc2b394, damage: 0.45, floorsInside: false, doors: [['front', -6], ['front', 7]] }],
    [{ x: -300, z: 150, w: 28, d: 12, yaw: 1.6 }, { floors: 3, color: 0x8d5440, damage: 0.65, floorsInside: false, doors: [['back', 0]], collapse: [{ from: -14, to: -5, keep: 0 }] }],
    [{ x: -200, z: -206, w: 28, d: 13, yaw: 0.08 }, { floors: 3, color: 0xa0947e, damage: 0.6, floorsInside: false, doors: [['front', -6], ['back', 6]], collapse: [{ from: 5, to: 14, keep: 1 }] }],
    [{ x: -110, z: 200, w: 32, d: 12, yaw: -0.03 }, { floors: 4, color: 0xb0a184, damage: 0.5, floorsInside: false, doors: [['back', -8], ['front', 8]], collapse: [{ from: -16, to: -8, keep: 2 }] }],
  ];
  for (const [p, o] of infill) {
    // never on a street or a kept spawn
    if (!clear(p.x, p.z, Math.max(p.w, p.d) / 2) || roadDist(p.x, p.z) < Math.min(p.w, p.d) / 2 + 2) continue;
    block(b, p, o);
  }
  // brick heaps in the courtyards behind the blocks
  for (const [x, z, r, c] of [[-150, 30, 2.8, 0xa5937a], [-190, -70, 3.0, 0x958976], [-120, 170, 2.4, 0xb0a184], [120, -186, 2.6, 0x9a8c76],
    [180, -110 + 30, 2.2, 0xa3927a], [60, 178, 2.6, 0x8b4c37], [170, 130, 2.8, 0x988a72], [-260, -170, 3.0, 0x7f4434], [-250, 10 + 70, 2.4, 0x8b5038]] as [number, number, number, number][]) {
    if (clear(x, z, r + 2) && roadDist(x, z) > r + 1) rubble(b, x, z, r, c);
  }

  // ======================== The riverside streets ========================
  // The wooden houses along the lanes at the top of the bank burnt down in the August bombing: plot after plot along
  // each lane, the house set back behind its fence and facing the lane. What is left differs plot by plot: the stove
  // and chimney in the ash of the log house, a brick cottage standing to its window sills, a lone chimney, a charred
  // shed, an empty plot with a shell hole in the garden.
  {
    const lanes = STALINGRAD_ROADS.filter((r) => r.kind === 'dirt' && r.points.every((q) => q.x > 200) && r.points[0].z < 100).map((r) => r.points);
    const okPlot = (x: number, z: number, w0: number, d0: number, yaw: number): boolean => {
      const r = Math.hypot(w0, d0) / 2;
      if (x > S.bankX(z) - 12 - r || !clear(x, z, r + 4)) return false;
      if (x > 205 && Math.abs(z - S.gullyZ(Math.max(210, x))) < 18 + r) return false;
      if (inPlot(S.mill, x, z, 10) || inPlot(S.millAnnex, x, z, 8) || inPlot(P, x, z, 14) || inPlot(S.zabolotny, x, z, 12)) return false;
      if (holes.some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr * 1.5 + r + 1)) return false;
      const c = Math.cos(yaw), sn = Math.sin(yaw);
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
        if (roadDist(x + (u * w0 / 2) * c + (v * d0 / 2) * sn, z - (u * w0 / 2) * sn + (v * d0 / 2) * c) < 1.2) return false;
      }
      return !b.footprints.some(([fx, fz, fw, fd]) => Math.hypot(x - fx, z - fz) < r + Math.hypot(fw, fd) / 2 + 1.5);
    };
    for (const lane of lanes) {
      // arc lengths along the lane
      const cum = [0];
      for (let i = 1; i < lane.length; i++) cum.push(cum[i - 1] + Math.hypot(lane[i].x - lane[i - 1].x, lane[i].z - lane[i - 1].z));
      const total = cum[cum.length - 1];
      const point = (sv: number): [number, number, number, number] => {
        let i = 1;
        while (i < lane.length - 1 && cum[i] < sv) i++;
        const t = (sv - cum[i - 1]) / Math.max(0.01, cum[i] - cum[i - 1]);
        const ax = lane[i - 1].x, az = lane[i - 1].z, ex = lane[i].x, ez = lane[i].z, l = Math.hypot(ex - ax, ez - az) || 1;
        return [ax + (ex - ax) * t, az + (ez - az) * t, (ex - ax) / l, (ez - az) / l];
      };
      for (const side of [-1, 1]) {
        let sv = b.rng.range(2, 12);
        while (sv < total - 8) {
          const plotW = b.rng.range(15, 25);
          const [lx, lz, tx, tz] = point(sv + plotW / 2);
          // the normal from the lane to this side, and the house's yaw (its door side, local +z, faces the lane)
          const nx = -tz * side, nz = tx * side;
          const yaw = Math.atan2(-nx, -nz) + b.rng.range(-0.08, 0.08);
          const kind = b.rng.next();
          const w0 = b.rng.range(7.5, 11), d0 = b.rng.range(6, 8), back = b.rng.range(4.5, 8);
          const x = lx + nx * (back + d0 / 2), z = lz + nz * (back + d0 / 2);
          if (okPlot(x, z, w0, d0, yaw)) {
            if (kind < 0.38) burntCottage(b, x, z, yaw, w0, d0);
            else if (kind < 0.58) {
              // a brick or whitewashed cottage: its walls stand to the sills or a little above, the roof gone
              brokenHouse(b, x, z, yaw, w0, d0, b.rng.range(1.6, 3.4), b.rng.next() < 0.6 ? [0x8a4a35, 0x7c4433, 0x94503a][Math.floor(b.rng.next() * 3)] : 0xc9c4b6);
            } else if (kind < 0.72) loneChimney(b, x, z, yaw);
            else if (kind < 0.85) charredShed(b, x, z, yaw, w0 * 0.7, d0 * 0.8);
            else if (!shellHole(x, z, b.rng.range(1.6, 3))) loneChimney(b, x, z, yaw);
            // what is left of the fence along the lane: short runs of posts and rails, burnt or knocked flat
            for (let k = 0; k < 2; k++) {
              if (b.rng.next() < 0.45) continue;
              const f0 = b.rng.range(-plotW / 2, plotW / 4), f1 = f0 + b.rng.range(2.5, 7);
              const fx0 = lx + tx * f0 + nx * 2.2, fz0 = lz + tz * f0 + nz * 2.2, fx1 = lx + tx * f1 + nx * 2.2, fz1 = lz + tz * f1 + nz * 2.2;
              if (roadDist(fx0, fz0) > 0.5 && roadDist(fx1, fz1) > 0.5 && clear(fx0, fz0, 2)) b.fence(fx0, fz0, fx1, fz1);
            }
          }
          sv += plotW + (b.rng.next() < 0.15 ? b.rng.range(5, 14) : b.rng.range(0, 2));
        }
      }
    }
  }
  // a few burnt wooden houses west of the square too, among the brick ruins (each its own remains)
  for (const [px, pz, k] of [[-210, -10, 0], [-280, -60, 1], [-300, 90, 2], [-200, 210, 0], [-120, 230, 3], [-280, -230, 1], [-170, -280, 0], [-90, 260, 2]] as [number, number, number][]) {
    if (!clear(px, pz, 14) || roadDist(px, pz) < 8) continue;
    const yaw = b.rng.range(-0.2, 0.2) + (b.rng.next() < 0.5 ? 0 : Math.PI / 2);
    if (k === 0) burntCottage(b, px, pz, yaw, b.rng.range(8, 10), b.rng.range(6, 7.5));
    else if (k === 1) brokenHouse(b, px, pz, yaw, b.rng.range(8, 10), b.rng.range(7, 8), b.rng.range(1.8, 3.2), 0xc9c4b6);
    else if (k === 2) charredShed(b, px, pz, yaw, b.rng.range(6, 8), b.rng.range(5, 6));
    else loneChimney(b, px, pz, yaw);
  }

  // ======================== The yard behind Pavlov's House ========================
  // Open ground the defenders crossed only by the trench: shell holes (none on the trench line), the garden wall of
  // the house that stood by the mill, broken off to chest height, a woodpile, the well.
  {
    const trenches: Vec2[][] = [
      [{ x: 100, z: -12 }, { x: 122, z: -4 }, { x: 140, z: -14 }, { x: 160, z: -6 }, { x: 182, z: -16 }, { x: 204, z: -8 }],
      [{ x: 128, z: 6 }, { x: 134, z: 26 }, { x: 128, z: 42 }],
    ];
    const offTrench = (x: number, z: number, m: number): boolean => trenches.every((tr) => tr.every((q, i) => {
      if (i === 0) return true;
      const a = tr[i - 1], dx = q.x - a.x, dz = q.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) > m;
    }));
    for (const [x, z, r] of [[152, -46, 2.8], [178, -40, 2.2], [198, -54, 3.0], [162, 30, 2.4], [192, 22, 3.1], [114, -50, 2.0], [206, 38, 2.6], [176, 50, 1.8], [106, 34, 2.2], [112, 64, 2.8], [100, 88, 2.0], [138, 88, 1.8], [150, -70, 2.4]] as [number, number, number][]) {
      const R = Math.max(4.2, r * 1.8);
      if (offTrench(x, z, R * 1.5 + 3) && Math.hypot(x - 118, z + 40) > R + 6 && Math.hypot(x - 142, z - 24) > R + 6) shellHole(x, z, r);
    }
    // the garden wall, north-south, broken into stretches (cover from the west)
    const wallSf = skinOf(0x8e5a40);
    for (const [z0, z1] of [[12, 19], [22.5, 31], [35, 40]] as [number, number][]) {
      for (let zz = z0; zz < z1 - 0.5; zz += 1.5) {
        const x = 168 + (zz - 12) * 0.05, h = b.rng.range(1.0, 1.7) * (1 - 0.3 * Math.sin(((zz - z0) / (z1 - z0)) * Math.PI));
        tbox(b, x, b.ground(x, zz) - 0.3, zz + 0.75, 0.38, h + 0.3, 1.52, 0, 0x8e5a40, 'brick', wallSf);
      }
      coverLine(b, 168.6 + (z0 - 12) * 0.05, z0, 168.6 + (z1 - 12) * 0.05, z1, WEST);
    }
    // the cottage that stood behind the garden wall, burnt to its brick walls, a shed and a burnt lorry by the trench
    brokenHouse(b, 188, 31, 0.04, 13, 9.5, 4.2, 0x8e5a40);
    charredShed(b, 204, -44, 0.1, 6, 5);
    lorryWreck(b, 160, -38, 2.6);
    // the woodpile and the well
    {
      const x = 186, z = -34, g = b.ground(x, z);
      for (let k = 0; k < 9; k++) b.add(new CylinderGeometry(0.12, 0.12, 1.1, 6), mat(k % 3 ? 0x5a4632 : 0x3a2e22), x + (k % 5) * 0.26 - 0.5, g + 0.13 + Math.floor(k / 5) * 0.23, z, 0, Math.PI / 2, 0);
      b.col.addBox(x, g + 0.3, z, 0.8, 0.3, 0.6, 0, 'wood', true, true);
      const wx = 146, wz = 40, wg = b.ground(wx, wz);
      b.cylinder(wx, wg - 0.2, wz, 0.75, 0.8, 1.1, 0x7a756c, 'concrete', 12);
      b.add(new CylinderGeometry(0.6, 0.6, 0.02, 12), mat(0x111111), wx, wg + 0.85, wz);
    }
  }

  // Shell holes in the yards and back plots, dug before the smaller ruins are placed round them (those keep out of
  // the holes): clear of every building, street, spawn, the props set below and the communication trench.
  {
    const props: [number, number][] = [[118, -40], [142, 24], [210, 120], [-60, 120], [-20, -112], [206, -112], [-150, 108], [-40, 108],
      [-150, 30], [-190, -70], [-120, 170], [120, -186], [180, -80], [60, 178], [170, 130], [-260, -170], [-250, 80]];
    let n = 0;
    for (let i = 0; i < 900 && n < 70; i++) {
      const x = b.rng.range(-420, 320), z = b.rng.range(-340, 340), r = b.rng.range(1.4, 3.4), R = Math.max(4.2, r * 1.8) * 1.5;
      if (x > S.bankX(z) - 16 - R || inSquare(x, z, R + 2) || roadDist(x, z) < R + 1) continue;
      if (x > 92 && x < 214 && z > -28 && z < 50) continue;
      if (props.some(([px, pz]) => Math.hypot(x - px, z - pz) < R + 5) || guns.some((gn) => Math.hypot(x - gn.x, z - gn.z) < R + 6)) continue;
      if (b.footprints.some(([fx, fz, fw, fd]) => Math.hypot(x - fx, z - fz) < R + Math.hypot(fw, fd) / 2 + 1)) continue;
      if (shellHole(x, z, r)) n++;
    }
  }
  // ======================== The smaller buildings, shot down to their walls ========================
  // The two-storey houses, workshops and sheds that stood between the big blocks: by October only broken walls
  // with the brick of their upper floors heaped inside. Placed plot by plot on the empty ground of the blocks, never on
  // a street, the square, a spawn, the bank or the open yard the defenders crossed between the house and the mill.
  {
    const tones = [0x8a4a35, 0x9d968a, 0xb59c78, 0x7c4433, 0xa79b84, 0xc4b79a, 0x6f5a48];
    const free = (x: number, z: number, w0: number, d0: number, yaw: number): boolean => {
      const r = Math.max(w0, d0) / 2;
      if (x > S.bankX(z) - 14 - r || inSquare(x, z, r + 6) || !clear(x, z, r + 6)) return false;
      if (guns.some((gn) => Math.hypot(x - gn.x, z - gn.z) < r + 10)) return false;
      if (x > 200 && Math.abs(z - S.gullyZ(x)) < 26) return false;
      if (x > 88 && x < 146 && z > -14 && z < 100) return false;
      // nothing between Penzenskaya Street and the fronts of Pavlov's and the Zabolotny house (the wire and mines)
      if (x + r > 56 && x - r < 74 && z + r > -104 && z - r < 24) return false;
      if (holes.some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr * 1.5 + r + 1)) return false;
      // its own extent along x and z, against every footprint so far
      const ex = Math.abs(Math.cos(yaw)) * w0 / 2 + Math.abs(Math.sin(yaw)) * d0 / 2, ez = Math.abs(Math.sin(yaw)) * w0 / 2 + Math.abs(Math.cos(yaw)) * d0 / 2;
      if (b.footprints.some(([fx, fz, fw, fd, fy]) => {
        const fex = Math.abs(Math.cos(fy ?? 0)) * fw / 2 + Math.abs(Math.sin(fy ?? 0)) * fd / 2, fez = Math.abs(Math.sin(fy ?? 0)) * fw / 2 + Math.abs(Math.cos(fy ?? 0)) * fd / 2;
        return Math.abs(x - fx) < ex + fex + 1 && Math.abs(z - fz) < ez + fez + 1;
      })) return false;
      // corners clear of every street (the building lines stop short of the crossings)
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (roadDist(x + sx * ex, z + sz * ez) < 1) return false;
      return true;
    };
    // The street fronts: the building lines along both sides of each street, house after house with the gaps the
    // shells and the fires made: mostly walls standing to a storey or two, now and then a block still three or four
    // storeys high with its floors burnt out.
    const fronts: { along: 'x' | 'z'; at: number; from: number; to: number; half: number }[] = [
      { along: 'z', at: S.penzenskayaX, from: -350, to: 350, half: 6 },
      { along: 'z', at: S.westStreetX, from: -350, to: 350, half: 6 },
      { along: 'x', at: S.northStreetZ, from: -430, to: 300, half: 7 },
      { along: 'x', at: S.southStreetZ, from: -430, to: 225, half: 6 },
    ];
    for (const f of fronts) {
      for (const side of [-1, 1]) {
        let t = f.from + b.rng.range(0, 10);
        while (t < f.to) {
          const w0 = b.rng.range(12, 30), d0 = b.rng.range(10, 14), gap = b.rng.next() < 0.3 ? b.rng.range(8, 16) : b.rng.range(2, 4);
          const c = t + w0 / 2, off = f.half + 2 + d0 / 2 + b.rng.range(0, 1.5);
          // the street's real line at this point (the polylines bend a little)
          const x = f.along === 'z' ? f.at + side * off + (f.at === S.westStreetX ? (c > 112 ? -4 * (c - 112) / 248 : c < -112 ? 3 * (-112 - c) / 248 : 0) : (c > 112 ? -3 * (c - 112) / 248 : 0)) : c;
          const z = f.along === 'x' ? f.at + side * off : c;
          const yaw = f.along === 'x' ? b.rng.range(-0.03, 0.03) : Math.PI / 2 + b.rng.range(-0.03, 0.03);
          if (b.rng.next() > 0.12 && free(x, z, w0, d0, yaw)) {
            const col = tones[Math.floor(b.rng.next() * tones.length)];
            if (b.rng.next() < 0.3) {
              const floors = 2 + Math.floor(b.rng.next() * 3), cut = b.rng.range(-w0 / 2, w0 / 4);
              block(b, { x, z, w: w0, d: d0, yaw }, {
                floors, color: col, damage: b.rng.range(0.5, 0.8), floorsInside: false, burnt: b.rng.next() < 0.3,
                doors: [[side > 0 ? 'back' : 'front', b.rng.range(-w0 / 4, w0 / 4)]],
                collapse: [{ from: cut, to: cut + b.rng.range(4, w0 / 2), keep: Math.floor(b.rng.next() * floors) }],
              });
            } else {
              brokenHouse(b, x, z, yaw, w0, d0, b.rng.range(2.5, 7), col);
            }
          }
          t += w0 + gap;
        }
      }
    }
    // Behind the street fronts, in the courtyards and on the back plots: houses, workshops and sheds, each where a
    // free plot is (tried at random spots, not on a grid), their size and the way they face their own.
    for (let i = 0; i < 3200; i++) {
      const x = b.rng.range(-410, 330), z = b.rng.range(-340, 340);
      const w0 = b.rng.range(8, 19), d0 = b.rng.range(7, 12), yaw = b.rng.range(-0.15, 0.15) + (b.rng.next() < 0.5 ? 0 : Math.PI / 2);
      if (!free(x, z, w0 + 6, d0 + 6, yaw) || roadDist(x, z) < Math.max(w0, d0) / 2 + 3) continue;
      brokenHouse(b, x, z, yaw, w0, d0, b.rng.range(1.8, 5.8), tones[Math.floor(b.rng.next() * tones.length)]);
    }
  }

  // ======================== The communication trench and the yard ========================
  // from Pavlov's House east to the riverside lane, a branch south to the mill (the defenders' lifeline)
  b.trench([{ x: 100, z: -12 }, { x: 122, z: -4 }, { x: 140, z: -14 }, { x: 160, z: -6 }, { x: 182, z: -16 }, { x: 204, z: -8 }], { x: 150, z: -200 });
  b.trench([{ x: 128, z: 6 }, { x: 134, z: 26 }, { x: 128, z: 42 }], WEST);
  rubble(b, 118, -40, 3.5, 0xb59c78);
  rubble(b, 142, 24, 2.8);
  rubble(b, 210, 120, 3.0);
  rubble(b, -60, 120, 3.4, 0xbfae8c);
  rubble(b, -20, -112, 2.6, 0x9d968a);
  lorryWreck(b, 206, -112, 0.1);
  lorryWreck(b, -150, 108, 3.0);
  deadTank(b, -40, 108, -0.3);

  // ======================== Trees and poles ========================
  // The poplars and acacias of the yards and the street lines, shot to stumps and bare forks; the telegraph and
  // tram poles along the streets, some snapped or leaning.
  {
    const inFoot = (x: number, z: number, m: number): boolean => b.footprints.some(([fx, fz, fw, fd]) => Math.hypot(x - fx, z - fz) < Math.hypot(fw, fd) / 2 + m);
    let n = 0;
    for (let i = 0; i < 1200 && n < 150; i++) {
      const x = b.rng.range(-420, 330), z = b.rng.range(-340, 340);
      if (x > S.bankX(z) - 8 || inSquare(x, z, 2) || roadDist(x, z) < 1.5 || !clear(x, z, 3) || inFoot(x, z, 1.5)) continue;
      if (holes.some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr * 0.8)) continue;
      deadTree(b, x, z);
      n++;
    }
    const pole = (x: number, z: number, lean: number, yaw: number, snapped: boolean): void => {
      const g = b.ground(x, z), h = snapped ? b.rng.range(1.5, 4) : b.rng.range(7, 8.5);
      b.add(new CylinderGeometry(0.11, 0.14, h, 7), mat(0x3a3027), x - Math.sin(lean) * h * 0.5 * Math.cos(yaw), g + (h / 2) * Math.cos(lean), z + Math.sin(lean) * h * 0.5 * Math.sin(yaw), yaw, 0, lean);
      if (!snapped) {
        const tx = x - Math.sin(lean) * (h - 0.6) * Math.cos(yaw), tz = z + Math.sin(lean) * (h - 0.6) * Math.sin(yaw);
        b.add(new BoxGeometry(1.6, 0.1, 0.1), mat(0x3a3027), tx, g + (h - 0.6) * Math.cos(lean), tz, yaw + Math.PI / 2, 0, 0);
      }
      b.col.addBox(x, g + 1.5, z, 0.14, 1.5, 0.14, 0, 'wood', true, false);
    };
    for (const road of STALINGRAD_ROADS) {
      if (road.kind === 'dirt') continue;
      const pts = road.points;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], e = pts[i], L = Math.hypot(e.x - a.x, e.z - a.z), tx = (e.x - a.x) / L, tz = (e.z - a.z) / L;
        for (let d = b.rng.range(5, 30); d < L; d += b.rng.range(30, 42)) {
          const off = road.width / 2 + 1.2, x = a.x + tx * d - tz * off, z = a.z + tz * d + tx * off;
          if (!clear(x, z, 2) || inFoot(x, z, 0.5) || x > S.bankX(z) - 6 || b.rng.next() < 0.2) continue;
          const r = b.rng.next();
          pole(x, z, r < 0.25 ? b.rng.range(0.15, 0.45) : b.rng.range(0, 0.04), b.rng.range(0, 6.28), r > 0.8);
        }
      }
    }
  }

  // ======================== Debris ========================
  // Brick, broken plaster, charred timber and roof iron spilled out of every ruin into its yard and onto the
  // pavement, thickest on the side the walls fell (visual only: men walk over it).
  {
    const bits = skinMat('rubble', 0.7), char = skinMat('charred', 0.6), iron = mat(0x4f4b46, { metalness: 0.45, roughness: 0.6 });
    for (const [fx, fz, fw, fd, fy] of [...b.footprints]) {
      if (fw < 6 || b.rng.next() < 0.25) continue;
      const c = Math.cos(fy ?? 0), sn = Math.sin(fy ?? 0);
      const side = b.rng.next() < 0.5 ? -1 : 1, along = b.rng.next() < 0.7;
      const n = Math.min(14, 3 + Math.floor((fw + fd) / 5));
      for (let i = 0; i < n; i++) {
        const lx = along ? b.rng.range(-fw / 2, fw / 2) : side * (fw / 2 + b.rng.range(0.3, 4)), lz = along ? side * (fd / 2 + b.rng.range(0.3, 4)) : b.rng.range(-fd / 2, fd / 2);
        const x = fx + lx * c + lz * sn, z = fz - lx * sn + lz * c;
        if (!clear(x, z, 1) || inSquare(x, z, -2)) continue;
        const r = b.rng.next(), g = b.ground(x, z);
        if (r < 0.62) {
          tbox(b, x, g - 0.12, z, b.rng.range(0.4, 1.3), b.rng.range(0.18, 0.5), b.rng.range(0.4, 1.1), b.rng.range(0, 3), 0x7a6e62, null,
            b.rng.next() < 0.5 ? bits : skinOf([0x8a4a35, 0xb59c78, 0x9d968a][Math.floor(b.rng.next() * 3)]), { pitch: b.rng.range(-0.3, 0.3), roll: b.rng.range(-0.3, 0.3) });
        } else if (r < 0.85) {
          tbox(b, x, g + 0.02, z, b.rng.range(1.5, 3.8), 0.16, 0.2, b.rng.range(0, 3), 0x2a241f, null, char, { pitch: b.rng.range(-0.15, 0.15), roll: b.rng.range(-0.2, 0.2) });
        } else {
          b.add(new BoxGeometry(b.rng.range(1, 2), 0.025, b.rng.range(0.7, 1)), iron, x, g + 0.06, z, b.rng.range(0, 3), b.rng.range(-0.2, 0.2), b.rng.range(-0.2, 0.2));
        }
      }
    }
  }

  // ======================== The Volga bank ========================
  // dugouts along the foot of the bank and in the gully, the landing stage at its mouth, boats on the water
  for (let z = -280; z < 280; z += b.rng.range(22, 40)) {
    const x = S.bankX(z) + b.rng.range(4, 10);
    if (Math.abs(z - S.gullyZ(x)) > 18) dugout(b, x, z);
  }
  {
    const gx = S.shoreX(S.gullyZ(380)), gz = S.gullyZ(380);
    for (let i = 0; i < 6; i++) b.box(gx - 2 + i * 3, -0.5, gz, 3.05, 1.0, 3.2, 0, PALETTE.woodDark, 'wood');
    boat(b, gx + 22, gz + 8, 0.2);
    boat(b, gx + 40, gz - 30, 1.1, true);
    boat(b, S.shoreX(-120) + 30, -120, 0.4);
  }
  // the battalion's area at the top of the bank: ammunition, the field kitchen, sandbagged command post
  {
    const B = S.sovietBase;
    crates(b, B.x - 14, B.z + 16, 8);
    fieldKitchen(b, B.x + 10, B.z + 22, 0.2, 0x4a4a36);
    b.sandbags(B.x - 4, B.z - 22, B.x + 8, B.z - 22, WEST, 1.2);
    b.sandbags(B.x - 4, B.z - 22, B.x - 4, B.z - 14, WEST, 1.2);
  }
  // the German rear: ammunition, the field kitchen in a courtyard
  {
    const B = S.germanBase;
    crates(b, B.x + 18, B.z - 20, 8);
    fieldKitchen(b, B.x - 12, B.z + 24, 0.4, 0x4c5246);
    b.sandbags(B.x + 22, B.z + 10, B.x + 22, B.z + 24, EAST, 1.1);
  }

  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  // the shell holes in the ground colours: wet, churned earth in the bowl, blackened at the bottom, spoil on the rim
  w.paintGround = (wf, col) => {
    const t = col.terrain, cell = col.cell;
    for (const [hx, hz, R] of holes) {
      const rim = R * 1.6;
      for (let j = Math.floor((hz - rim - t.minZ) / cell); j <= Math.ceil((hz + rim - t.minZ) / cell); j++) {
        for (let i = Math.floor((hx - rim - t.minX) / cell); i <= Math.ceil((hx + rim - t.minX) / cell); i++) {
          if (i < 0 || j < 0 || i >= col.cols || j >= col.rows) continue;
          const d = Math.hypot(t.minX + i * cell - hx, t.minZ + j * cell - hz) / R;
          if (d > 1.6) continue;
          const o = (j * col.cols + i) * 8;
          const ws = [0, 0, 0, 0, 0, 0, 0, 0];
          if (d < 1) { ws[5] = 0.55 + 0.25 * (1 - d); ws[7] = 0.55 * (1 - d); ws[4] = 0.2; } else { ws[4] = 0.7; ws[5] = 0.2; ws[6] = 0.1; }
          const k = d < 1 ? 1 : (1.6 - d) / 0.6;
          for (let ch = 0; ch < 8; ch++) wf.data[o + ch] = Math.round(wf.data[o + ch] * (1 - k) + ws[ch] * 255 * k);
        }
      }
    }
  };
  w.finalize(b.trees, new Vector3(S.zones.square.x, 40, S.zones.square.z));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    emplacements: guns,
    posts,
    spawns: {
      [Faction.Poland]: [S.sovietBase, sp.su_pavlov, sp.su_mill],
      [Faction.Germany]: [S.germanBase, sp.de_fob, sp.de_fob2],
    },
  };
}
