// Warsaw, western districts, September 1939.
import { BoxGeometry, CylinderGeometry, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Faction } from '../../sim/ballistics';
import { WARSAW } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { MapLayout, railway, flagPole, crates, EmplacementDef, gunNest } from './common';
import { cart } from './railwayTown';


// =============================================================================================
// WARSAW, western district (September 1939). Perimeter blocks of 3-5 storey tenements with
// courtyards, a square with a church, a tram depot, a park, the railway embankment to the south,
// and allotment gardens on the western edge where the attack forms up. Street barricades with an
// overturned tram, sandbags and steel anti-tank obstacles. The plan is invented.
// =============================================================================================
/** Distant stand-in colours for a shelled tenement: smoke-stained plaster and a charred, broken roof. */
const BURNT_ROOF = 0x2f2b27;
const scorched = (c: number): number => {
  const k = 0.72;
  return ((((c >> 16) & 255) * k) << 16) | ((((c >> 8) & 255) * k) << 8) | ((c & 255) * k);
};
const TENEMENT_COLORS = [0xc9b79a, 0xb7a487, 0xd2c3a5, 0xa99a80, 0xbfae8f, 0x9d8f78, 0xc4a98b];

const RAIL_STEEL = mat(0x4a4038, { metalness: 0.55, roughness: 0.6 }); // weathered, rust-brown tram rail
const RAIL_HEAD = mat(0x6e6a64, { metalness: 0.7, roughness: 0.4 }); // the worn running surface

/**
 * A length of tram rail along its local Z (foot, web and head of the flat-bottomed profile, 0.15 m high),
 * centred at (x, y, z) and turned by yaw, then pitch. Geometry only.
 */
function railBeam(b: Builder, x: number, y: number, z: number, yaw: number, pitch: number, len: number, roll = 0): void {
  const foot = new BoxGeometry(0.125, 0.014, len).translate(0, -0.068, 0);
  const web = new BoxGeometry(0.018, 0.1, len).translate(0, -0.012, 0);
  b.add(mergeGeometries([foot, web], false)!, RAIL_STEEL, x, y, z, yaw, pitch, roll);
  b.add(new BoxGeometry(0.062, 0.042, len).translate(0, 0.058, 0), RAIL_HEAD, x, y, z, yaw, pitch, roll);
}

/**
 * Anti-tank "hedgehog" (kozioł przeciwczołgowy) welded from three lengths of tram rail. The three rails are
 * mutually perpendicular and stand on their ends (a cube standing on a corner: each rail 35.3 degrees
 * off the horizontal, 120 degrees apart), with a plate at the crossing. The lower ends sit on the setts.
 */
function hedgehog(b: Builder, x: number, z: number, turn = 0): void {
  const g = b.ground(x, z);
  const len = 2.1, tilt = Math.atan(1 / Math.SQRT2); // 35.26 degrees
  const cy = g + Math.sin(tilt) * len / 2 + 0.02;
  for (let i = 0; i < 3; i++) railBeam(b, x, cy, z, turn + (i * Math.PI * 2) / 3, tilt, len, i * 0.7);
  b.add(new BoxGeometry(0.26, 0.26, 0.26), RAIL_STEEL, x, cy, z, turn + 0.3, 0.6, 0.4); // gusset plates at the crossing
  b.col.addBox(x, g + 0.6, z, 0.8, 0.6, 0.8, 0, 'steel', true, false);
}

/** Rail sections torn up from the tram line and driven into the street at an angle, leaning at the enemy. */
function railStakes(b: Builder, at: (l: number, f: number) => [number, number], yaw: number, l0: number, l1: number, f: number): void {
  const lean = 1.05; // about 60 degrees off the ground
  for (let l = l0; l <= l1 + 1e-6; l += 1.3) {
    const ll = l + b.rng.range(-0.2, 0.2), ff = f + b.rng.range(-0.4, 0.4);
    const [px, pz] = at(ll, ff + 0.24);
    const g = b.ground(px, pz);
    // 2.2 m of rail with 0.6 m in the ground: the visible part stands 1.4 m high
    railBeam(b, px, g + 0.44, pz, yaw + b.rng.range(-0.15, 0.15), -lean, 2.2, b.rng.range(0, 1.5));
    b.col.addBox(px, g + 0.65, pz, 0.25, 0.65, 0.35, yaw, 'steel', true, false);
  }
}

/**
 * A Warsaw tram (red with a cream window band, as the city's Lilpop/Konstal cars were) pushed over onto its
 * side to block the street. The car is 10.8 m long and 2.15 m wide (now its height); its roof faces the
 * defenders (-f), its floor, underframe and two wheelsets face the street toward the enemy (+f).
 * at(l, f) maps barricade coordinates to the world; l0 is the middle of the car along the barricade.
 */
function tramOnSide(b: Builder, at: (l: number, f: number) => [number, number], yaw: number, l0: number): void {
  const [cx, cz] = at(l0, 0);
  const g = b.ground(cx, cz) - 0.04;
  const red = mat(0x8a2a22, { roughness: 0.65 }), cream = mat(0xd6cbac, { roughness: 0.7 });
  const roof = mat(0x4e4b46, { roughness: 0.8 }), glass = mat(0x171b1d, { roughness: 0.4 });
  const dark = mat(0x22211f, { metalness: 0.5, roughness: 0.6 }), wheel = mat(0x2e2b28, { metalness: 0.6, roughness: 0.5 });
  // box from (l0..l1, y0..y1, f0..f1) in car coordinates
  const part = (la: number, lb: number, y0: number, y1: number, f0: number, f1: number, m: typeof red): void => {
    const [px, pz] = at(l0 + (la + lb) / 2, (f0 + f1) / 2);
    b.add(new BoxGeometry(lb - la, y1 - y0, f1 - f0), m, px, g + (y0 + y1) / 2, pz, yaw);
  };
  // standing height h maps to f = 1.3 - h (floor at +1.3, roof at -1.3)
  const L = 4.6;
  part(-L, L, 0, 2.15, 0.3, 1.3, red); // lower body panels
  part(-L, L, 0.02, 2.13, 0.22, 0.32, cream); // waist rail
  // window band: cream pillars and recessed dark glass between them
  const nWin = 8, pitchW = (2 * L) / nWin;
  for (let i = 0; i <= nWin; i++) part(-L + i * pitchW - 0.09, -L + i * pitchW + 0.09, 0, 2.15, -0.55, 0.22, cream);
  for (let i = 0; i < nWin; i++) part(-L + i * pitchW + 0.09, -L + (i + 1) * pitchW - 0.09, 0.07, 2.08, -0.55, 0.22, glass);
  part(-L, L, 0, 2.15, -1.0, -0.55, cream); // letterboard
  part(-L - 0.1, L + 0.1, 0.12, 2.03, -1.3, -1.0, roof); // roof
  part(-3.6, 3.6, 0.6, 1.55, -1.5, -1.3, roof); // lantern roof
  // the open platforms at each end: narrower, with the dash panel and end windows
  for (const e of [-1, 1]) {
    const a = e < 0 ? -L - 0.8 : L, z1 = e < 0 ? -L : L + 0.8;
    part(a, z1, 0.15, 2.0, 0.3, 1.3, red);
    part(a, z1, 0.22, 1.93, -0.55, 0.3, glass);
    part(e < 0 ? a : z1 - 0.08, e < 0 ? a + 0.08 : z1, 0.15, 2.0, -0.55, 0.3, cream); // end window frame
    part(a + (e < 0 ? 0.1 : -0.1), z1 + (e < 0 ? 0.1 : -0.1), 0.15, 2.0, -1.0, -0.55, cream);
    part(a, z1, 0.3, 1.85, -1.25, -1.0, roof);
    part(e < 0 ? a - 0.25 : z1, e < 0 ? a : z1 + 0.25, 0.25, 1.9, 1.15, 1.55, dark); // fender (life guard)
  }
  // underframe, two wheelsets with axle boxes and leaf springs, the brake rigging
  part(-4.2, 4.2, 0.25, 1.9, 1.3, 1.52, dark);
  for (const wl of [-1.5, 1.5]) {
    for (const wy of [0.33, 1.82]) {
      const [px, pz] = at(l0 + wl, 1.92);
      b.add(new CylinderGeometry(0.42, 0.42, 0.11, 18), wheel, px, g + wy, pz, yaw);
      b.add(new CylinderGeometry(0.46, 0.46, 0.03, 18), wheel, px, g + wy + (wy < 1 ? -0.07 : 0.07), pz, yaw); // flange
      part(wl - 0.16, wl + 0.16, wy + (wy < 1 ? -0.26 : 0.06), wy + (wy < 1 ? -0.06 : 0.26), 1.7, 2.1, dark); // axle box
      part(wl - 0.7, wl + 0.7, wy + (wy < 1 ? -0.22 : 0.1), wy + (wy < 1 ? -0.1 : 0.22), 1.52, 1.66, dark); // leaf spring
    }
    const [ax, az] = at(l0 + wl, 1.92);
    b.add(new CylinderGeometry(0.07, 0.07, 1.5, 10), wheel, ax, g + 1.075, az, yaw); // axle
  }
  part(-0.5, 0.5, 0.5, 1.6, 1.52, 1.9, dark); // motor case
  // trolley pole, bent, lying along the roof
  const [qx, qz] = at(l0 - 2.4, -1.62);
  b.add(new CylinderGeometry(0.035, 0.045, 4.6, 8), dark, qx, g + 1.2, qz, yaw + 0.04, 0, Math.PI / 2);
  // collider: the whole car body with its running gear
  const [kx, kz] = at(l0, 0.45);
  b.col.addBox(kx, g + 1.1, kz, 5.4, 1.1, 1.85, yaw, 'steel', true, true);
  b.cover.push(
    ...[-3, 0, 3].map((dl) => {
      const [px, pz] = at(l0 + dl, -2.0);
      return { x: px, y: b.ground(px, pz), z: pz, nx: Math.sin(yaw), nz: Math.cos(yaw), claimedBy: -1 };
    }),
  );
}

/**
 * Sandbag wall built of individual bags: two bags deep, laid in courses with the joints staggered, the
 * upper courses stepped in (a battered face). One collider per 1.2 m and cover points on the side away
 * from the threat, as Builder.sandbags gives.
 */
function sandbagWall(b: Builder, ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number }, height: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const yaw = Math.atan2(-uz, ux);
  const tints = [0xa39270, 0x978763, 0xae9d7a, 0x8f805f].map((c) => mat(c, { roughness: 0.95 }));
  const bag = new SphereGeometry(0.5, 6, 3);
  const courses = Math.round(height / 0.155);
  for (let k = 0; k < courses; k++) {
    const inset = k * 0.022, off = (k % 2) * 0.3;
    for (const row of [-1, 1]) {
      const n = row * (0.19 - inset);
      for (let d = 0.3 - off; d < len - 0.15; d += 0.6) {
        const dd = Math.max(0.3, Math.min(len - 0.3, d));
        const x = ax + ux * dd - uz * n, z = az + uz * dd + ux * n;
        const g = b.ground(x, z) - 0.03;
        const geo = bag.clone().scale(0.6, 0.19, 0.36);
        b.add(geo, tints[b.rng.int(0, tints.length - 1)], x, g + 0.075 + k * 0.155, z, yaw + b.rng.range(-0.08, 0.08), b.rng.range(-0.04, 0.04), b.rng.range(-0.05, 0.05));
      }
    }
  }
  const segs = Math.max(1, Math.ceil(len / 1.2));
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const g = b.ground(x, z);
    b.col.addBox(x, g + height / 2 - 0.05, z, len / segs / 2 + 0.03, height / 2, 0.38, yaw, 'sandbag', true, true);
  }
  let nx = -uz, nz = ux;
  if ((threat.x - (ax + bx) / 2) * nx + (threat.z - (az + bz) / 2) * nz < 0) { nx = -nx; nz = -nz; }
  for (let d = 0.8; d < len; d += 2.2) {
    const x = ax + ux * d - nx * 0.75, z = az + uz * d - nz * 0.75;
    b.cover.push({ x, y: b.ground(x, z), z, nx, nz, claimedBy: -1 });
  }
}

/** A heap of granite paving setts prised out of the roadway, piled in front of a barricade. */
function settsHeap(b: Builder, x: number, z: number, yaw: number, size: number): void {
  const g = b.ground(x, z);
  const granite = mat(0x46433e, { roughness: 1 });
  const h = 0.35 + size * 0.25;
  b.add(new CylinderGeometry(0.25 * size, 0.95 * size, h, 8).scale(1.4, 1, 1), granite, x, g + h / 2 - 0.08, z, yaw);
  // loose setts on and round the heap
  for (let i = 0; i < 7; i++) {
    const a = b.rng.range(0, Math.PI * 2), r = b.rng.range(0.2, 1.3) * size;
    const px = x + Math.cos(a) * r * 1.3, pz = z + Math.sin(a) * r;
    const py = b.ground(px, pz) + Math.max(0, h * (1 - r / (1.1 * size))) - 0.02;
    b.add(new BoxGeometry(0.2, 0.15, 0.13), mat(b.rng.next() < 0.5 ? 0x625e57 : 0x4b4843, { roughness: 0.9 }), px, py + 0.06, pz, b.rng.range(0, 3), b.rng.range(-0.4, 0.4), b.rng.range(-0.4, 0.4));
  }
  b.col.addBox(x, g + h / 2 - 0.05, z, 0.95 * size, h / 2, 0.7 * size, yaw, 'concrete', true, false);
}

/**
 * Street barricade across a road (Warsaw, September 1939): the local frame has l across the street and f
 * pointing at the enemy. Built by the residents and the army from what the street gave: an overturned tram
 * on the avenue, sandbags, paving setts prised from the roadway, tram rails driven in at an angle and rail
 * hedgehogs in front. A gap for the defenders' own traffic is left at one end (gapAt +1 or -1), as on
 * the real barricades, so the street stays passable on foot and for a lorry.
 */
function barricade(b: Builder, x: number, z: number, yaw: number, width: number, threat: { x: number; z: number }, tram: boolean, gapAt = 1): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (l: number, f: number): [number, number] => [x + l * c + f * s, z - l * s + f * c];
  const half = width / 2;
  const gap = tram ? 4.8 : 3.4; // wide enough for infantry; on the avenue also for a lorry
  // l runs from the closed end (-gapAt*half) to the gap edge
  const L = (t: number): number => gapAt * (-half + t); // t = distance from the closed end
  const closed = width - gap;
  let t = 0;
  if (tram) {
    tramOnSide(b, at, yaw, L(5.5));
    t = 11.2;
  }
  // sandbag wall for the rest of the closed part, setts heaped in front of it
  if (closed - t > 0.8) {
    const [ax, az] = at(L(t), 0.4), [bx, bz] = at(L(closed), 0.4);
    sandbagWall(b, ax, az, bx, bz, threat, tram ? 1.25 : 1.4);
  }
  const heaps = Math.max(2, Math.floor(closed / 4));
  for (let i = 0; i < heaps; i++) {
    const [px, pz] = at(L(1.5 + ((i + b.rng.range(0.2, 0.8)) * (closed - 3)) / heaps), b.rng.range(2.6, 3.4));
    settsHeap(b, px, pz, yaw + b.rng.range(-0.3, 0.3), b.rng.range(0.8, 1.2));
  }
  // rails driven in a few metres out, and rail hedgehogs further out, all clear of the gap's approach
  railStakes(b, at, yaw, Math.min(L(0.6), L(closed - 0.6)), Math.max(L(0.6), L(closed - 0.6)), 4.8);
  const nh = tram ? 4 : 2;
  for (let i = 0; i < nh; i++) hedgehog(b, ...at(L(1.2 + (i * (closed - 2.4)) / Math.max(1, nh - 1)), 9 + (i % 2) * 1.5), yaw + i * 0.5);
}


/**
 * Where a heavy machine gun stands at a barricade: just behind it, in the gap at its closed side (the gun
 * fires through the gap, along the street, the barricade either side of it is the crew's cover), and the
 * bearing of the street outward. Same frame as barricade().
 */
function barricadeGun(x: number, z: number, yaw: number, width: number, tram: boolean, gapAt: number): { x: number; z: number; bearing: number } {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const gap = tram ? 4.8 : 3.4;
  const l = gapAt * (width / 2 - gap + 1.1), f = -2.2;
  return { x: x + l * c + f * s, z: z - l * s + f * c, bearing: ((Math.atan2(s, -c) * 180) / Math.PI + 360) % 360 };
}

/** Avenue barricades: centre x, z, width (wall to wall over the pavements), the end with the gap. */
const BARRICADES: [number, number, number, number][] = [
  [WARSAW.barricade.x, WARSAW.barricade.z, 25, 1], // first line, on the avenue
  [WARSAW.square.x - WARSAW.square.r - 12, WARSAW.square.z + 6, 22, -1], // before the square
];

/** Yaw of a barricade on the avenue at x: its f axis along the avenue toward the west. */
function avenueFacing(x: number): number {
  const av = WARSAW.avenue;
  for (let i = 0; i + 1 < av.length; i++) {
    const p = av[i], q = av[i + 1];
    if (x >= p.x && x <= q.x) return Math.atan2(p.x - q.x, p.z - q.z);
  }
  return -Math.PI / 2;
}

/** Places a kit building or, if it is not loaded, the procedural stand-in. */
function kit(b: Builder, id: string, x: number, z: number, yaw: number, fallback: () => void): void {
  // Tenements stand by the hundred: the authored model near the camera, the procedural one as its distant
  // stand-in (lod.ts). Other kit buildings are few and always drawn in full.
  if (id.startsWith('pl_kamienica') ? !b.buildingLOD(id, x, z, yaw, fallback) : !b.building(id, x, z, yaw)) fallback();
}

/**
 * Share of tenements wrecked by shelling and bombing at (x, z). From 8 September 1939 the German artillery
 * and the Luftwaffe hit the western districts (Wola, Ochota) hardest, round the streets the 4th Panzer
 * Division attacked along; the damage thins out toward the city centre in the east. A slow pseudo-noise
 * makes it come in clusters (a salvo or a stick of bombs wrecks neighbours together), not evenly.
 */
function damageShare(x: number, z: number): number {
  const A = WARSAW;
  let p = x < -400 ? 0.5 : x < -270 ? 0.4 : x < -140 ? 0.26 : x < 0 ? 0.15 : x < 260 ? 0.08 : 0.03;
  if (Math.hypot(x - A.barricade.x, z - A.barricade.z) < 130) p += 0.15; // the fight at the avenue barricade
  const n = 0.5 + 0.5 * Math.sin(x / 61 + 1.3) * Math.cos(z / 47 - 0.7);
  return Math.min(0.8, p * (0.45 + 1.1 * n));
}

/** Yaw that turns a kit building's front (local +Z) toward the direction (dx, dz). */
const facing = (dx: number, dz: number): number => Math.atan2(dx, dz);

/** Warsaw courtyard (podworko) life: a shrine, a pump, a shed, a tree, carpet-beating rail, bins. */
function courtyard(b: Builder, x0: number, x1: number, z0: number, z1: number): void {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (x1 - x0 < 30 || z1 - z0 < 30) return;
  const g = (x: number, z: number): number => b.ground(x, z);
  // courtyard shrine (kapliczka podworkowa): a small glazed cabinet on a post, with a cross
  const sx = cx + b.rng.range(-8, 8), sz = cz + b.rng.range(-8, 8);
  b.box(sx, g(sx, sz), sz, 0.3, 1.6, 0.3, 0, 0x6b5a44, 'wood');
  b.box(sx, g(sx, sz) + 1.6, sz, 0.7, 0.9, 0.4, 0, 0xd8d0be, 'wood');
  b.box(sx, g(sx, sz) + 2.5, sz, 0.06, 0.6, 0.06, 0, 0x2a2a2a, null);
  // hand pump, shed, carpet-beating rail, bins, a chestnut tree
  b.box(cx - 10, g(cx - 10, cz + 6), cz + 6, 0.25, 1.1, 0.25, 0, 0x2c4a3a, 'steel');
  b.box(cx + 9, g(cx + 9, cz - 9), cz - 9, 5, 2.4, 3.5, 0.1, 0x6b5a44, 'wood');
  b.box(cx + 9, g(cx + 9, cz - 9) + 2.4, cz - 9, 5.4, 0.15, 3.9, 0.1, 0x3a3a38, null);
  for (const dx of [-1.6, 1.6]) b.box(cx + dx, g(cx + dx, cz + 12), cz + 12, 0.08, 1.4, 0.08, 0, 0x2a2a2a, null);
  b.box(cx, g(cx, cz + 12) + 1.35, cz + 12, 3.2, 0.06, 0.06, 0, 0x2a2a2a, null);
  for (let i = 0; i < 3; i++) b.box(cx - 14 + i * 1.1, g(cx - 14, cz - 12), cz - 12, 0.9, 1.0, 0.9, 0, 0x5a5650, 'steel');
  b.tree(cx + b.rng.range(-6, 6), cz + b.rng.range(-6, 6), b.rng.range(9, 13), 'leaf');
}

/**
 * Street life and the marks of the fighting: tram tracks and overhead wires on the avenue, cast-iron
 * lamps, advertising columns, a kiosk, chestnut trees; rubble from the shelled western blocks, craters
 * on the avenue, abandoned carts, and the burnt-out German tank stopped in front of the barricade
 * (the 4th Panzer Division lost tanks at the Ochota and Wola barricades on 8-9 September 1939).
 */
function dressStreets(b: Builder, west: { x: number; z: number }): void {
  const A = WARSAW;
  const iron = mat(0x2c2c2a, { metalness: 0.5, roughness: 0.55 });
  const railM = mat(PALETTE.rail, { metalness: 0.7, roughness: 0.4 });
  const seg = (ax: number, az: number, bx: number, bz: number, y: number, w: number, h: number, m: typeof iron): void => {
    const len = Math.hypot(bx - ax, bz - az);
    b.add(new BoxGeometry(len, h, w), m, (ax + bx) / 2, y, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax));
  };
  // Tram tracks (two lines) and the overhead wires on their poles along the avenue
  for (let i = 0; i + 1 < A.avenue.length; i++) {
    const p = A.avenue[i], q = A.avenue[i + 1];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const ux = (q.x - p.x) / len, uz = (q.z - p.z) / len;
    const nx = -uz, nz = ux;
    for (const track of [-2.4, 2.4]) {
      for (const rail of [-0.72, 0.72]) {
        const o = track + rail;
        const steps = Math.ceil(len / 6);
        for (let k = 0; k < steps; k++) {
          const t0 = (k / steps) * len, t1 = ((k + 1) / steps) * len;
          const ax = p.x + ux * t0 + nx * o, az = p.z + uz * t0 + nz * o, bx = p.x + ux * t1 + nx * o, bz = p.z + uz * t1 + nz * o;
          seg(ax, az, bx, bz, b.ground((ax + bx) / 2, (az + bz) / 2) + 0.03, 0.09, 0.06, railM);
        }
      }
    }
    for (let d = 10; d < len; d += 32) {
      const cx = p.x + ux * d, cz = p.z + uz * d;
      if (cx < A.edgeX) continue;
      const pts: [number, number][] = [];
      for (const side of [-1, 1]) {
        const x = cx + nx * side * 8.6, z = cz + nz * side * 8.6;
        b.cylinder(x, b.ground(x, z), z, 0.1, 0.14, 7.2, 0x2c2c2a, 'steel', 8);
        pts.push([x, z]);
      }
      const g = b.ground(cx, cz);
      seg(pts[0][0], pts[0][1], pts[1][0], pts[1][1], g + 6.9, 0.03, 0.03, iron); // span wire
      for (const track of [-2.4, 2.4]) {
        const x0 = cx + nx * track, z0 = cz + nz * track;
        seg(x0, z0, x0 + ux * 32, z0 + uz * 32, g + 5.8, 0.02, 0.02, iron); // contact wire
      }
    }
    // chestnut trees on the pavements
    for (let d = 8; d < len - 8; d += 17) {
      for (const side of [-1, 1]) {
        const x = p.x + ux * d + nx * side * 12.5, z = p.z + uz * d + nz * side * 12.5;
        if (x < A.edgeX + 5 || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r) continue;
        if (A.streetsX.some((s2) => Math.abs(s2 - x) < 10)) continue;
        if (BARRICADES.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 16)) continue;
        b.tree(x, z, b.rng.range(9, 13), 'leaf');
      }
    }
  }
  // Cast-iron lamps along the cross streets, advertising columns and a kiosk at corners
  for (const sx of A.streetsX) {
    for (let z = -540; z < 430; z += 36) {
      const x = sx + (Math.floor(z / 36) % 2 === 0 ? 4.8 : -4.8);
      if (Math.abs(z - A.railZ) < 30) continue;
      const g = b.ground(x, z);
      b.cylinder(x, g, z, 0.06, 0.12, 4.4, 0x2c2c2a, 'steel', 8);
      b.add(new BoxGeometry(0.4, 0.5, 0.4), mat(0xd8d2b8, { emissive: 0x000000, roughness: 0.3 }), x, g + 4.6, z);
    }
  }
  for (let i = 0; i < A.streetsX.length; i += 2) {
    for (const zz of A.streetsZ) {
      const x = A.streetsX[i] + 7, z = zz + 7;
      const g = b.ground(x, z);
      b.cylinder(x, g, z, 0.55, 0.58, 3.0, 0x8d877a, 'brick', 14); // advertising column with posters
      b.cylinder(x, g + 3.0, z, 0.7, 0.62, 0.35, 0x3a4a3e, null, 14);
    }
  }
  {
    const x = A.square.x + A.square.r + 6, z = A.square.z - 14;
    b.box(x, b.ground(x, z), z, 2.2, 2.4, 1.8, 0.2, 0x4a5a46, 'wood'); // kiosk
    b.box(x, b.ground(x, z) + 2.4, z, 2.6, 0.2, 2.2, 0.2, 0x3a3a38, null);
  }
  // Rubble from the shelled blocks of the western district spilling into the streets
  for (let i = 0; i < 70; i++) {
    const sx = A.streetsX[b.rng.int(0, 2)], z = b.rng.range(-520, 420);
    const x = sx + (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(5, 8.5);
    if (Math.abs(z - A.railZ) < 30) continue;
    const g = b.ground(x, z);
    b.box(x, g - 0.1, z, b.rng.range(0.6, 1.6), b.rng.range(0.3, 0.9), b.rng.range(0.6, 1.4), b.rng.range(0, 3), b.rng.next() < 0.6 ? PALETTE.brick : 0x8a8478, 'brick');
  }
  // Craters on the avenue west of the square, a ring of thrown-up setts round each
  for (const [cx, cz] of [[-420, 108], [-260, 80], [-180, 70], [-40, 40]]) {
    const g = b.ground(cx, cz);
    b.add(new CylinderGeometry(2.6, 2.2, 0.04, 14), mat(0x2a2622), cx, g + 0.03, cz);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      b.box(cx + Math.cos(a) * 2.9, g, cz + Math.sin(a) * 2.9, 0.7, 0.35, 0.6, a, 0x6e6a62, 'concrete');
    }
  }
  // Abandoned carts in the side streets
  cart(b, A.streetsX[2] + 3, -110, 0.3, true);
  cart(b, A.streetsX[3] - 3, 300, 2.9, true, true);
  cart(b, A.streetsX[1] + 4, -260, 1.4, false, true);
  // A knocked-out German tank in front of the avenue barricade: burnt, hatches open, track off
  {
    const x = A.barricade.x - 42, z = A.barricade.z + 6, yaw = -Math.PI / 2 - 0.12;
    const g = b.ground(x, z);
    const burnt = 0x26241f, rust = 0x4a3426;
    b.box(x, g + 0.35, z, 2.2, 1.0, 4.8, yaw, burnt, 'steel');
    for (const side of [-1, 1]) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      b.box(x + side * 1.2 * c, g, z - side * 1.2 * s, 0.45, 0.8, side < 0 ? 4.6 : 3.2, yaw + (side < 0 ? 0 : 0.08), rust, 'steel');
    }
    b.box(x, g + 1.35, z, 1.4, 0.6, 1.8, yaw + 0.5, burnt, 'steel'); // turret jammed off-line
    b.add(new CylinderGeometry(0.05, 0.06, 1.8, 8), mat(0x1e1d1a), x - 1.1, g + 1.6, z + 0.4, yaw + 0.5, Math.PI / 2, 0);
    b.add(new CylinderGeometry(0.6, 1.4, 0.05, 12), mat(0x1a1816), x, g + 0.02, z); // scorch
    b.cover.push({ x: x + 2.5, y: g, z, nx: -1, nz: 0, claimedBy: -1 }, { x: x + 2.4, y: g, z: z + 1.6, nx: -1, nz: 0, claimedBy: -1 });
    void west;
  }
}

export function buildWarsaw(w: World): MapLayout {
  const A = WARSAW;
  const b = new Builder(w.scene, w.col, 1939);
  const west = { x: -1000, z: 100 };
  const sx = A.streetsX, sz = [-560, ...A.streetsZ, 440];
  const onAvenue = (x: number, z: number, pad: number): boolean => {
    for (let i = 0; i + 1 < A.avenue.length; i++) {
      const p = A.avenue[i], q = A.avenue[i + 1];
      const vx = q.x - p.x, vz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (z - p.z) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(p.x + vx * t - x, p.z + vz * t - z) < 9 + pad) return true;
    }
    return false;
  };
  const reserved = (x: number, z: number, pad: number): boolean =>
    onAvenue(x, z, pad) || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r + pad
    || (x > A.park.minX - pad && x < A.park.maxX + pad && z > A.park.minZ - pad && z < A.park.maxZ + pad)
    || Math.hypot(x - A.depot.x, z - A.depot.z) < 45 + pad || Math.hypot(x - A.church.x, z - A.church.z) < 24 + pad
    || Math.abs(z - A.railZ) < 26 + pad;
  // Perimeter blocks of tenements
  for (let i = 0; i + 1 < sx.length; i++) {
    for (let j = 0; j + 1 < sz.length; j++) {
      const x0 = sx[i] + 9, x1 = sx[i + 1] - 9, z0 = sz[j] + 9, z1 = sz[j + 1] - 9;
      const place = (x: number, z: number, yaw: number, len: number): void => {
        if (reserved(x, z, 6)) return;
        const floors = b.rng.int(3, 5);
        const color = TENEMENT_COLORS[b.rng.int(0, TENEMENT_COLORS.length - 1)];
        // front toward the street: away from the block's middle
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const toStreet = Math.abs(yaw) < 0.01 || Math.abs(Math.abs(yaw) - Math.PI) < 0.01 ? [0, Math.sign(z - mz)] : [Math.sign(x - mx), 0];
        const front = facing(toStreet[0], toStreet[1]);
        // Shelling and bombing have wrecked part of the blocks, most of all in the west (damageShare).
        if (b.rng.next() < damageShare(x, z)) kit(b, 'pl_kamienica_damaged', x, z, front, () => b.tenement(x, z, yaw, len, 12, floors, scorched(color), BURNT_ROOF));
        else kit(b, 'pl_kamienica', x, z, front, () => b.tenement(x, z, yaw, len, 12, floors, color, b.rng.next() < 0.5 ? 0x5a4a40 : 0x6e3b2c));
        // Doorway cover on the street side
        const nx = -Math.sin(yaw), nz = -Math.cos(yaw);
        b.cover.push({ x: x + Math.cos(yaw) * (len / 2 + 0.8) + nx * 6.8, y: b.ground(x, z), z: z - Math.sin(yaw) * (len / 2 + 0.8) + nz * 6.8, nx: -1, nz: 0, claimedBy: -1 });
      };
      // North and south rows face the side streets, west and east rows face the cross streets.
      for (let x = x0 + 10; x < x1 - 10; x += 24) {
        if (b.rng.next() < 0.85) place(x, z0 + 6, 0, 22);
        if (b.rng.next() < 0.85) place(x, z1 - 6, Math.PI, 22);
      }
      for (let z = z0 + 22; z < z1 - 22; z += 24) {
        if (b.rng.next() < 0.8) place(x0 + 6, z, Math.PI / 2, 22);
        if (b.rng.next() < 0.8) place(x1 - 6, z, -Math.PI / 2, 22);
      }
      if (!reserved((x0 + x1) / 2, (z0 + z1) / 2, 0)) courtyard(b, x0 + 18, x1 - 18, z0 + 18, z1 - 18);
    }
  }
  // Buildings lining the avenue (set back from it)
  for (let i = 0; i + 1 < A.avenue.length; i++) {
    const p = A.avenue[i], q = A.avenue[i + 1];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const ux = (q.x - p.x) / len, uz = (q.z - p.z) / len;
    const yaw = Math.atan2(-uz, ux);
    for (let d = 14; d < len - 14; d += 26) {
      for (const side of [-1, 1]) {
        const x = p.x + ux * d - uz * side * 20, z = p.z + uz * d + ux * side * 20;
        if (x < A.edgeX + 10 || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r + 14) continue;
        if (A.streetsX.some((s2) => Math.abs(s2 - x) < 16)) continue;
        // not inside the walled barracks compound the avenue runs through (the Polish main base)
        if (x > A.polishBase.x - 48 && z > A.polishBase.z - 95 && z < A.polishBase.z + 100) continue;
        const fl = b.rng.int(4, 5), col = TENEMENT_COLORS[b.rng.int(0, 6)];
        // front toward the avenue (the avenue point is at side * -20 across)
        const fy = yaw + (side > 0 ? Math.PI : 0);
        if (b.rng.next() < damageShare(x, z)) kit(b, 'pl_kamienica_damaged', x, z, facing(uz * side, -ux * side), () => b.tenement(x, z, fy, 22, 12, fl, scorched(col), BURNT_ROOF));
        else kit(b, 'pl_kamienica', x, z, facing(uz * side, -ux * side), () => b.tenement(x, z, fy, 22, 12, fl, col, 0x5a4a40));
      }
    }
  }
  dressStreets(b, west);
  // The square with its church and a ring of low walls
  // (the kit church, its portal and tower toward the square in the south; the procedural one if not loaded)
  kit(b, 'pl_church', A.church.x, A.church.z, 0.1, () => b.church(A.church.x, A.church.z, 0.1 + Math.PI));
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) sandbagWall(b, A.square.x + Math.cos(a) * 30, A.square.z + Math.sin(a) * 30, A.square.x + Math.cos(a + 0.3) * 30, A.square.z + Math.sin(a + 0.3) * 30, west, 0.9);
  // Tram depot: a long shed with trams inside
  const D = A.depot;
  b.hangar(D.x, D.z, Math.PI / 2, 26, 60, 9, 0x7c6a58);
  for (let i = 0; i < 2; i++) b.box(D.x - 6 + i * 12, b.ground(D.x, D.z), D.z + 8, 2.4, 2.9, 11, 0, 0x8e2a22, 'steel');
  crates(b, D.x - 30, D.z + 30, 6);
  // Park
  for (let x = A.park.minX + 6; x < A.park.maxX; x += 12) for (let z = A.park.minZ + 6; z < A.park.maxZ; z += 12) if (b.rng.next() < 0.7) b.tree(x + b.rng.range(-4, 4), z + b.rng.range(-4, 4), b.rng.range(10, 18), b.rng.next() < 0.6 ? 1 : 2);
  // Railway embankment
  railway(b, [{ x: -700, z: A.railZ }, { x: 700, z: A.railZ }]);
  // Wooden suburban houses at the city's edge (Wola and Koło still had them in 1939), facing the town; the
  // ones nearest the German assembly area were shot up in the fighting.
  const SUBURB: [number, number, boolean][] = [[-642, -420, true], [-646, -262, false], [-632, 20, true], [-662, 335, false], [-640, 404, true]];
  for (const [x, z, hit] of SUBURB) {
    const id = hit ? 'pl_cottage_wood_damaged' : 'pl_cottage_wood';
    kit(b, id, x, z, facing(1, 0), () => b.house(x, z, Math.PI / 2, 10, 8, 3.2, PALETTE.wood, PALETTE.roofTile, 'wood'));
  }
  // Allotment gardens: sheds, fences and fruit trees where the attackers form up
  for (let i = 0; i < 26; i++) {
    const x = b.rng.range(-690, A.edgeX - 15), z = b.rng.range(-520, 520);
    if (Math.abs(z - A.railZ) < 30) continue;
    if (SUBURB.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 14)) continue;
    if (b.rng.next() < 0.45) b.house(x, z, b.rng.range(0, 3), b.rng.range(3, 5), b.rng.range(3, 4), 2.3, PALETTE.wood, PALETTE.roofTile, 'wood');
    else b.tree(x, z, b.rng.range(5, 9), 1);
  }
  for (let z = -500; z < 500; z += 60) b.fence(A.edgeX - 30, z, A.edgeX - 30, z + 40);
  // Barricades: on the avenue (first line), at the side streets of the western edge, before the square
  // (each turned so that its f axis points west along the street, at the attack)
  for (const [bx, bz, width, gapAt] of BARRICADES) barricade(b, bx, bz, avenueFacing(bx), width, west, true, gapAt);
  for (const z of A.streetsZ) barricade(b, A.streetsX[1] + 2, z, facing(-1, 0), 15, west, false, z < 0 ? 1 : -1);
  for (const z of [-60, 0, 60, 160]) hedgehog(b, A.edgeX + 10, z, z * 0.05);
  // Heavy machine guns: the Polish ckm at the gaps of the avenue barricade and of the side-street barricade
  // (the streets are the fields of fire in a city; the tanks and the infantry behind them must come along
  // them), a German MG 34 at the city edge laid along the avenue and one down the side street to the north
  const guns: EmplacementDef[] = [];
  {
    // the Browning beside the north end of the avenue barricade, at the corner of the block: it fires past the
    // barricade's end along the avenue and the pavement the attackers creep up under the house fronts
    const [bx, bz, width, gapAt] = BARRICADES[0];
    const p = barricadeGun(bx, bz, avenueFacing(bx), width, true, gapAt);
    guns.push(gunNest(b, 'ckm_wz30', bx + 15, bz + 30, p.bearing - 6, 'Corner by the avenue barricade: past its end, down the avenue'));
    // the Maxim at the corner behind the barricade across the side street (the attack's way round the avenue
    // barricade), facing the German MG 34 at the city edge down the same street
    const sz = A.streetsZ[2];
    guns.push(gunNest(b, 'ckm_wz08', A.streetsX[1] + 14, sz - 15, 280, 'Corner behind the side-street barricade: down the street to the city edge'));
  }
  guns.push(gunNest(b, 'mg34_lafette', -612, 116, 88, 'German MG 34 at the city edge: along the avenue onto the barricade'));
  guns.push(gunNest(b, 'mg34_lafette', -592, A.streetsZ[2] + 2, 90, 'German MG 34: down the side street onto its barricade'));
  // 40 mm Bofors of the city's air defence: one in the square, one on the garrison's parade ground
  guns.push(gunNest(b, 'bofors_wz36', A.square.x + 6, A.square.z - 4, 270, 'The square: air defence of the district'));
  guns.push(gunNest(b, 'bofors_wz36', A.polishBase.x + 30, A.polishBase.z - 30, 270, 'Garrison parade ground: air defence'));
  // 2 cm Flak 30 with the German assembly area in the allotments
  guns.push(gunNest(b, 'flak30', A.germanBase.x - 10, A.germanBase.z - 90, 90, 'Allotments: air defence of the assembly area'));
  // Defensive sandbag nests in the first block
  sandbagWall(b, A.streetsX[1] - 6, 40, A.streetsX[1] - 6, 70, west, 1.05);
  sandbagWall(b, A.streetsX[1] - 6, 130, A.streetsX[1] - 6, 160, west, 1.05);
  // ---- Polish main base: an army garrison (koszary) east of the district ----
  // Two barracks blocks round a parade ground, a brick perimeter wall with the gate to the west (toward the
  // fighting), a guardhouse and sandbagged gate posts, a motor pool along the north wall, stores.
  const P = A.polishBase;
  const fbBarracks = (x: number, z: number, yaw: number) => () => b.house(x, z, yaw, 40, 12, 8, PALETTE.brick, PALETTE.roofTile, 'brick');
  kit(b, 'pl_barracks', P.x + 20, P.z - 52, facing(0, 1), fbBarracks(P.x + 20, P.z - 52, 0));
  kit(b, 'pl_barracks', P.x + 20, P.z + 58, facing(0, -1), fbBarracks(P.x + 20, P.z + 58, Math.PI));
  const wallC = 0x8a4a36;
  b.wall(P.x - 28, P.z - 85, P.x + 75, P.z - 85, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x - 28, P.z + 90, P.x + 75, P.z + 90, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x + 75, P.z - 85, P.x + 75, P.z + 90, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x - 28, P.z - 85, P.x - 28, P.z + 90, 2.4, 0.45, wallC, 'brick', [[79, 97]]); // gate in the west wall, where the avenue enters, between the sandbag posts
  kit(b, 'pl_wartownia', P.x - 14, P.z - 12, facing(-1, 0), () => b.house(P.x - 14, P.z - 12, Math.PI / 2, 9, 7, 3.4, PALETTE.brick, PALETTE.roofTile, 'brick')); // guardhouse at the gate
  sandbagWall(b, P.x - 34, P.z - 6, P.x - 34, P.z - 18, west, 1.2);
  sandbagWall(b, P.x - 34, P.z + 12, P.x - 34, P.z + 22, west, 1.2);
  crates(b, P.x + 50, P.z - 20, 10);
  crates(b, P.x + 50, P.z + 20, 10);
  flagPole(b, P.x + 4, P.z + 2);
  // ---- German assembly area in the allotments: supply dump, aid post, a command post in a shed ----
  crates(b, A.germanBase.x + 12, A.germanBase.z - 8, 10);
  sandbagWall(b, A.germanBase.x + 40, A.germanBase.z - 20, A.germanBase.x + 40, A.germanBase.z + 20, { x: 1000, z: 0 }, 1.0);
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(A.polishBase.x, 33, A.polishBase.z));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    emplacements: guns,
    spawns: {
      [Faction.Poland]: [A.polishBase, { x: A.polishBase.x - 20, z: A.polishBase.z + 30 }],
      [Faction.Germany]: [A.germanBase, { x: A.germanBase.x + 20, z: A.germanBase.z - 40 }],
    },
  };
}
