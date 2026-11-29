"""Panzerkampfwagen I Ausf. B (Sd.Kfz. 101), as in Poland, September 1939: German light tank.

Welded hull with the superstructure built out over the tracks: sloped front plate with the driver's visor on
the left (the driver sat front left), angled front corner plates with vision flaps, a side vision flap each side,
the turret offset to the right of the centre line, the engine deck behind it with two access hatches and a
cooling-air intake, the rear plate sloping down to the lower rear plate that carries the transverse silencer of
the Maybach NL 38 TR (the Ausf. B's longer engine bay is why the hull is 40 cm longer than the Ausf. A's).
Transmission in the nose, front drive sprockets, an access hatch on the glacis.
Running gear per side: five rubber-tyred twin road wheels, the first on a crank with a coil spring and damper,
the rear four in two pairs, each pair on a semi-elliptic leaf spring hung under the long external girder;
the trailing idler raised clear of the ground; four return rollers; 280 mm track with a centre guide horn.
Turret: faceted, sloped walls, a box mantlet in a raised housing with two 7.92 mm MG 13 and the sight between
them, vision ports in the front cheeks, a large roof hatch hinged at the rear.
Finish: Panzergrau; plain white Balkenkreuze (1939 pattern) on the turret sides and rear and on the
superstructure sides.

Run: blender -b --factory-startup --python tools/blender/tanks/pz1b.py [-- --preview <dir> [--views a,b]]
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector as V  # noqa: E402

import tank_lib as T  # noqa: E402
import wlib as W  # noqa: E402
from tank_lib import Frame, box, cyl, lathe, loft_rings, prism, rect, rod  # noqa: E402

SPEC = dict(length=4.42, width=2.06, height=1.72, turret=(1.2, 1.3, 0.6), turretForward=0.25, barrelLength=0.8)

BELLY = 0.30    # hull bottom (ground clearance 0.295 m)
FLOOR = 0.755   # track-guard level = underside of the superstructure built out over the tracks
ROOF = 1.14     # top of the roof plates
CORE = ROOF - 0.018
HX = 0.60       # half width of the lower hull between the tracks
SX = 0.83       # half width of the superstructure
TX = 0.835      # track centre line (1.67 m gauge)
FX = 1.03       # outer edge of the track guards
TUR = V((0.20, SPEC['turretForward'], ROOF))  # turret ring centre, offset to the right
TSWEEP = 0.75   # radius swept by the turret (nothing on the roof inside it may stand proud)

# Superstructure plan at the guard level (counter-clockwise from above): sides, angled front corners, front
SB = [(SX, -2.02), (SX, 1.12), (0.55, 1.40), (-0.55, 1.40), (-SX, 1.12), (-SX, -2.02)]
SLOPE = math.tan(math.radians(20)) * (CORE - FLOOR)  # front plates lean back 20 degrees

# Lower hull side profile (y, z): belly, rounded nose round the transmission, glacis up to the front plate
LOW = [(-1.98, BELLY), (1.78, BELLY), (2.0, 0.355), (2.13, 0.44), (2.18, 0.51), (2.17, 0.56), (1.40, FLOOR),
       (-2.03, FLOOR), (-2.05, 0.42)]

# Running gear
TT = 0.014              # track shoe thickness
GR = 0.010              # grouser
WR = 0.26               # road wheel radius (530 mm wheels)
ZW = GR + TT + WR       # axle height
WHEEL_Y = (1.20, 0.60, 0.0, -0.60, -1.20)
SPR = (1.88, 0.448, 0.09 / (2 * math.sin(math.pi / 18)), 18)
IDL = (-1.90, 0.46, 0.235)
ROLLER_Y = (1.10, 0.36, -0.40, -1.16)
RR = 0.07
WOUT = TX + 0.03 + 0.07 + 0.024  # outer face of the road-wheel hub caps
XG = TX + 0.145         # plane of the external girder and the leaf springs (outside the wheels)


# ------------------------------------------------------------------------------------------------
# Helpers that tank_lib does not have
# ------------------------------------------------------------------------------------------------
def newell(pts):
    n = V((0.0, 0.0, 0.0))
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n.normalized()


def poly_plate(name, pts, t, off=0.0, bev=0.0, out=None):
    """Plate on a planar 3D polygon: outer face `off` proud along the normal, thickness t inward. The normal is
    the polygon's (counter-clockwise seen from outside) or flipped to agree with `out`."""
    pts = [V(p) for p in pts]
    n = newell(pts)
    if out is not None and n.dot(V(out)) < 0:
        pts.reverse()
        n = -n
    bm = bmesh.new()
    a = [bm.verts.new(p + n * off) for p in pts]
    b = [bm.verts.new(p + n * (off - t)) for p in pts]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    k = len(pts)
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((a[j], a[i], b[i], b[j]))
    return T.bevel(T._obj(name, bm), bev)


def offset_edges(pts, ds):
    """Counter-clockwise polygon with edge i (point i -> i + 1) moved outward by ds[i], corners re-intersected."""
    n = len(pts)
    lines = []
    for i in range(n):
        a, b = V(pts[i]), V(pts[(i + 1) % n])
        e = (b - a).normalized()
        lines.append((a + V((e.y, -e.x)) * ds[i], e))
    res = []
    for i in range(n):
        (p1, e1), (p2, e2) = lines[i - 1], lines[i]
        den = e1.x * e2.y - e1.y * e2.x
        if abs(den) < 1e-9:
            res.append(p2)
            continue
        t = ((p2.x - p1.x) * e2.y - (p2.y - p1.y) * e2.x) / den
        res.append(p1 + e1 * t)
    return [(p.x, p.y) for p in res]


def face_frame(b0, b1, t0, off=0.0):
    """Frame on a quad face given its bottom edge b0 -> b1 (counter-clockwise ring order) and the top point above
    b0: u along the bottom edge, v up the face, n outward; origin at b0 lifted `off`. Returns (frame, width)."""
    b0, b1, t0 = V(b0), V(b1), V(t0)
    f = Frame(b0, b1 - b0, t0 - b0)
    f.o = f.o + f.n * off
    return f, (b1 - b0).length


def cross_outline(span, arm):
    """Plain Balkenkreuz (equal arms) centred at the origin."""
    s, a = span / 2, arm / 2
    return [(a, -s), (a, -a), (s, -a), (s, a), (a, a), (a, s), (-a, s), (-a, a), (-s, a), (-s, -a), (-a, -a), (-a, -s)]


def balkenkreuz(k, f, a, b, span, group='hull', lift=0.004):
    pts = [(a + x, b + y) for x, y in cross_outline(span, span * 0.3)]
    k.add(f.plate('cross', pts, 0.002, h=lift), 'decal_cross', group=group, lod=2)


def visor(k, f, a, b, w, h, group='hull', slit=True, lift=0.0):
    """German armoured vision flap: a raised frame on the plate, the flap hinged along its top with two knuckles,
    a vision slit (or the closed flap's sighting notch) and a small handle."""
    R = k.rivets_for(group)
    k.add(f.plate('visor_frame', rect(w + 0.07, h + 0.06, a, b, chamfer=0.015), 0.03, h=lift + 0.025, bev=0.005), 'paint', group=group)
    k.add(f.plate('visor_flap', rect(w, h, a, b - 0.004, chamfer=0.01), 0.025, h=lift + 0.045, bev=0.004), 'paint', group=group)
    if slit:
        k.add(f.plate('visor_slit', rect(w * 0.62, 0.011, a, b - 0.01), 0.004, h=lift + 0.0455), 'dark', group=group)
    for da in (-w * 0.3, w * 0.3):
        k.add(rod('visor_hinge', f.p(a + da - 0.035, b + h / 2 + 0.02, lift + 0.036), f.p(a + da + 0.035, b + h / 2 + 0.02, lift + 0.036), 0.013, segs=6),
              'paint', group=group)
    k.add(rod('visor_handle', f.p(a - 0.03, b - h / 2 + 0.012, lift + 0.05), f.p(a + 0.03, b - h / 2 + 0.012, lift + 0.05), 0.006, segs=5), 'steel', group=group)
    R.outline(f, rect(w + 0.07, h + 0.06, a, b), spacing=0.09, inset=0.014, h=lift + 0.025, r=0.008)


def leaf_spring_up(name, centre, length, leaves=5, leaf_t=0.012, width=0.05, camber=-0.07, segs=6):
    """Semi-elliptic spring for a bogie: the main (longest) leaf at the bottom with its ends drooping onto the
    axles, shorter leaves stacked on top toward the centre clamp."""
    c = V(centre)
    bm = bmesh.new()
    for kk in range(leaves):
        L = length * (1 - 0.17 * kk)
        rings = []
        for i in range(segs + 1):
            u = -1 + 2 * i / segs
            y = u * L / 2
            z = camber * (2 * y / length) ** 2 + kk * leaf_t
            rings.append([bm.verts.new(c + V((dx, y, z + dz))) for dx, dz in
                          ((-width / 2, 0), (width / 2, 0), (width / 2, leaf_t * 0.98), (-width / 2, leaf_t * 0.98))])
        for r0, r1 in zip(rings, rings[1:]):
            for q in range(4):
                j = (q + 1) % 4
                bm.faces.new((r0[q], r0[j], r1[j], r1[q]))
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    return T._obj(name, bm)


def coil_spring(name, p0, p1, r, wire, turns, segs=8, tube=4):
    """Helical coil spring from p0 to p1."""
    p0, p1 = V(p0), V(p1)
    ax = p1 - p0
    L = ax.length
    z = ax.normalized()
    x = z.orthogonal().normalized()
    y = z.cross(x)
    n = int(turns * segs)
    bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        a = math.tau * turns * i / n
        c = p0 + z * (L * i / n) + (x * math.cos(a) + y * math.sin(a)) * r
        tng = (z * (L / (math.tau * turns)) + (-x * math.sin(a) + y * math.cos(a)) * r).normalized()
        nx = (x * math.cos(a) + y * math.sin(a))
        ny = tng.cross(nx)
        rings.append([bm.verts.new(c + (nx * math.cos(math.tau * q / tube) + ny * math.sin(math.tau * q / tube)) * wire) for q in range(tube)])
    for r0, r1 in zip(rings, rings[1:]):
        for q in range(tube):
            j = (q + 1) % tube
            bm.faces.new((r0[q], r0[j], r1[j], r1[q]))
    return T._obj(name, bm)


def grille_cap(k, centre, size, normal, along, depth=0.04):
    """Cover strip over the stiffening bar across a wide louvre grille: the kit's bar sits a few millimetres below
    the slat tops, so the slat ends crossing it read as a sawtooth; real grilles have a bolted strip here."""
    c, nz, ay = V(centre), V(normal).normalized(), V(along).normalized()
    ax = ay.cross(nz)
    k.add(T.plate('grille_cap', rect(0.05, size[1] + 0.02), c + nz * (depth + 0.004), ax, ay, 0.014, bev=0.002), 'paint')


def in_sweep(p):
    return math.hypot(p[0] - TUR.x, p[1] - TUR.y) < TSWEEP


# ------------------------------------------------------------------------------------------------
def superstructure_rings():
    top = offset_edges(SB, [0.0, -SLOPE, -SLOPE, -SLOPE, 0.0, -0.40])
    return top


def hull(k):
    R = k.rivets
    ST = superstructure_rings()
    bot3 = [V((x, y, FLOOR)) for x, y in SB]
    top3 = [V((x, y, CORE)) for x, y in ST]
    # Lower hull between the tracks and the superstructure core (covered by the armour plates below)
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.01), 'paint')
    k.add(loft_rings('superstructure', [bot3, top3], bev=0.006), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    k.add(loft_rings('sup_l', [bot3, [V((x, y, ROOF)) for x, y in ST]]), 'paint', lod=1)
    # armour hit boxes: the lower hull between the tracks and the superstructure built out over them
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_box('hull', (-SX - 0.02, min(y for _, y in SB), FLOOR), (SX + 0.02, max(y for _, y in SB), ROOF))

    # Armour plates: sides, front corners, front, rear slope; the side plates overlap the corner plates
    faces = {}
    for i in range(6):
        j = (i + 1) % 6
        pts = [bot3[i], bot3[j], top3[j], top3[i]]
        faces[i] = pts
        t = 0.014
        k.add(poly_plate('sup_plate', pts, t, off=0.003, bev=0.003), 'paint')
    # weld beads along the vertical joints of the front plates and where the superstructure meets the hull
    for i in (1, 2, 3, 4):
        a, b = bot3[i], top3[i]
        nrm = (V((SB[i][0], 0, 0)).normalized() * 0.5 + V((0, 1, 0)) * 0.5).normalized()
        k.add(rod('weld', a + nrm * 0.004, b + nrm * 0.004, 0.007, segs=4), 'paint')
    for i in (1, 2, 3):
        a, b = bot3[i], bot3[i + 1]
        k.add(rod('weld', a + V((0, 0.006, 0.004)), b + V((0, 0.006, 0.004)), 0.007, segs=4), 'paint')
    # Roof: one plate over the fighting compartment and engine deck, slightly overhanging the sides; bolts
    roof = T.offset_poly(ST, 0.006)
    rf = Frame((0, 0, CORE), (1, 0, 0), (0, 1, 0))
    k.add(rf.plate('roof', roof, 0.02, h=ROOF - CORE, bev=0.004), 'paint')
    q = T.offset_poly(roof, -0.032)
    for i in range(len(q)):
        a, b = V(q[i]), V(q[(i + 1) % len(q)])
        L = (b - a).length
        cnt = max(1, int(round(L / 0.19)))
        for c in range(cnt):
            p = a.lerp(b, c / cnt)
            if not in_sweep(p):
                R.add((p.x, p.y, ROOF), (0, 0, 1))
    # seam between the fighting-compartment roof and the engine deck plate, bolted
    yseam = -0.50
    for c in range(12):
        x = -SX + 0.06 + c * (2 * SX - 0.12) / 11
        if not in_sweep((x, yseam)):
            R.add((x, yseam, ROOF), (0, 0, 1))
    k.add(box('roof_seam', (2 * SX - 0.02, 0.012, 0.004), (0, yseam, ROOF + 0.001)), 'paint')

    # Front plate: the driver's visor on the left, the plate edges bolted to the roof
    f, wf = face_frame(bot3[2], bot3[3], top3[2], off=0.003)   # u = -X
    fl = (top3[2] - bot3[2]).length
    visor(k, f, wf / 2 + 0.30, fl * 0.55, 0.28, 0.12)           # driver (left: u is -X, so +u is left)
    # Angled front corner plates: vision flaps for the driver (left) and commander's side (right)
    for i in (1, 3):
        f, w = face_frame(bot3[i], bot3[i + 1], top3[i], off=0.003)
        visor(k, f, w / 2, (top3[i] - bot3[i]).length * 0.55, 0.18, 0.09)
    # Superstructure sides: a vision flap at the front of each side
    for i, s in ((0, 1), (4, -1)):
        f, w = face_frame(bot3[i], bot3[i + 1], top3[i], off=0.003)
        yv = 0.92
        a = (yv - bot3[i].y) * (1 if s > 0 else -1)
        visor(k, f, a, (CORE - FLOOR) * 0.56, 0.2, 0.09)
        # national insignia on the engine compartment side
        yc = -1.0
        a = (yc - bot3[i].y) * (1 if s > 0 else -1)
        balkenkreuz(k, f, a, (CORE - FLOOR) * 0.5, 0.31, lift=0.003)
    # rear slope: cooling air outlet louvres
    f, w = face_frame(bot3[5], bot3[0], top3[5], off=0.003)
    rl = (top3[5] - bot3[5]).length
    T.louvre_grille(k, f.p(w / 2, rl * 0.52), (1.2, rl * 0.55), 5, normal=f.n, along=f.v, tilt=-35)
    grille_cap(k, f.p(w / 2, rl * 0.52), (1.2, rl * 0.55), f.n, f.v)

    # Glacis: transmission access hatch hinged at the front, brake inspection covers, lifting eyes
    gf, gl = T.edge_frame(LOW[5], LOW[6], 0.0)
    k.add(gf.plate('glacis', [(-HX - 0.008, -0.01), (HX + 0.008, -0.01), (HX + 0.008, gl), (-HX - 0.008, gl)], 0.016, h=0.006, bev=0.003), 'paint')
    T.hatch(k, gf, 0, gl * 0.55, 0.66, 0.36, hinge_side='bottom', lift=0.006, chamfer=0.03)
    for x in (-0.42, 0.42):
        k.add(cyl('brake_cover', 0.075, 0.025, (0, 0, 0), axis='Z', segs=14, bev=0.004), 'paint', xform=(gf.p(x, gl * 0.5, 0.012), gf.v, gf.n))
    for x in (-0.47, 0.47):
        T.lifting_eye(k, gf.p(x, gl * 0.12, 0.006), gf.n)
    # weld along the nose seams, tow hooks on the nose
    for i in (2, 5):
        y, z = LOW[i]
        k.add(rod('weld', (-HX + 0.02, y, z), (HX - 0.02, y, z), 0.007, segs=4), 'paint')
    for x in (-0.42, 0.42):
        T.tow_hook(k, (x, 2.17, 0.43), facing=(0, 1, 0))
    # Final drive housings (sprocket hubs) with their bolt rings
    for s in (-1, 1):
        x_in = TX - 0.03 - 0.03
        k.add(cyl('final_drive', 0.125, x_in - HX + 0.01, (s * (HX + (x_in - HX) / 2), SPR[0], SPR[1]), axis='X', segs=16, bev=0.006), 'paint')
        for qd in range(8):
            a = math.tau * qd / 8
            R.add((s * (HX + 0.01), SPR[0] + 0.1 * math.cos(a), SPR[1] + 0.1 * math.sin(a)), (s, 0, 0))
        k.add(cyl('final_drive_l', 0.125, x_in - HX, (s * (HX + (x_in - HX) / 2), SPR[0], SPR[1]), axis='X', segs=8), 'paint', lod=1)

    # Engine deck: two access hatches, the cooling-air intake ahead of them, lifting eyes
    df = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    for x in (-0.38, 0.38):
        T.hatch(k, df, x, -1.18, 0.6, 0.55, hinge_side='bottom', lift=0.0, chamfer=0.03)
    T.louvre_grille(k, (0, -0.72, ROOF), (1.3, 0.2), 4, normal=(0, 0, 1), along=(0, 1, 0), tilt=40)
    grille_cap(k, (0, -0.72, ROOF), (1.3, 0.2), (0, 0, 1), (0, 1, 0))
    for x, y in ((-0.74, -1.52), (0.74, -1.52), (-0.74, 1.05), (0.74, 1.05)):
        if not in_sweep((x, y)):
            T.lifting_eye(k, (x, y, ROOF))
    # filler caps
    for x in (-0.76, 0.76):
        k.add(cyl('filler', 0.04, 0.025, (x, -0.72, ROOF + 0.01), axis='Z', segs=12, bev=0.004), 'paint')

    # Lower rear plate: transverse silencer, tow hooks, tail light
    rp = Frame((0, -2.035, 0.6), (-1, 0, 0), (0, 0, 1))
    T.muffler(k, (0, -2.13, 0.655), 0.92, 0.085, axis=(1, 0, 0), shield=False,
              pipes=[[(-0.3, -2.03, 0.5), (-0.3, -2.08, 0.56), (-0.3, -2.11, 0.6)],
                     [(0.46, -2.13, 0.655), (0.53, -2.135, 0.63), (0.56, -2.14, 0.58)]])
    for x in (-0.45, 0.45):
        T.tow_hook(k, (x, -2.06, 0.42), facing=(0, -1, 0))
    _ = rp


# ------------------------------------------------------------------------------------------------
def running_gear_fixed(k):
    """Suspension parts fixed to the hull: the front crank with its coil spring and damper, the two leaf-spring
    pairs under the external girder, axle stubs, return-roller brackets and the idler crank."""
    for s in (-1, 1):
        xo = s * XG
        # axle stubs from the hull side to the inner wheel discs (seen between the wheels)
        for y in WHEEL_Y:
            k.add(cyl('axle', 0.035, TX - 0.1 - HX + 0.01, (s * (HX + (TX - 0.1 - HX) / 2), y, ZW), axis='X', segs=8), 'steel')
            k.add(cyl('hub_boss', 0.058, 0.04, (s * (WOUT + 0.012), y, ZW), axis='X', segs=10), 'paint')
            k.add(cyl('hub_nut', 0.03, 0.02, (s * (WOUT + 0.04), y, ZW), axis='X', segs=6), 'steel')
        # Front wheel: trailing crank (between the hull side and the wheel) from a pivot ahead of the wheel; its
        # front end carries the coil spring with the telescopic damper inside, standing in the gap between the
        # first wheel and the sprocket up to a bracket under the top run of the track
        xc = s * (HX + 0.065)
        hub = V((xc, WHEEL_Y[0], ZW))
        piv = V((xc, 1.53, 0.33))
        d = piv - hub
        k.add(box('crank', (0.04, d.length + 0.06, 0.065), (0, 0, 0), bev=0.008), 'paint',
              xform=((hub + piv) / 2, d, V((1, 0, 0)).cross(d) * s))
        k.add(cyl('crank_pivot', 0.055, 0.07, piv, axis='X', segs=10), 'paint')
        k.add(box('crank_bracket', (0.06, 0.12, 0.12), (s * (HX + 0.03), 1.53, 0.35), bev=0.01), 'paint')
        xs = s * (TX - 0.04)
        seat_lo = V((xs, 1.53, 0.38))
        seat_hi = V((xs, 1.53, 0.585))
        k.add(box('spring_lever', (abs(xs - xc) + 0.06, 0.07, 0.04), ((xs + xc) / 2, 1.53, 0.36), bev=0.006), 'paint')
        k.add(coil_spring('coil', seat_lo + V((0, 0, 0.012)), seat_hi - V((0, 0, 0.012)), 0.04, 0.009, 5.5, segs=7, tube=3), 'steel')
        k.add(rod('damper', seat_lo, seat_hi, 0.018, segs=8), 'dark')
        for p in (seat_lo, seat_hi):
            k.add(cyl('spring_seat', 0.052, 0.016, p, axis='Z', segs=12), 'paint')
        k.add(box('spring_bracket', (abs(xs) + 0.05 - HX, 0.07, 0.045), (s * (HX + (abs(xs) + 0.05 - HX) / 2), 1.53, 0.61), bev=0.006), 'paint')
        # Rear four wheels: two pairs, each on a semi-elliptic spring hung under the external girder
        for ya, yb in ((WHEEL_Y[1], WHEEL_Y[2]), (WHEEL_Y[3], WHEEL_Y[4])):
            yc = (ya + yb) / 2
            L = abs(ya - yb)
            zc = 0.425
            k.add(leaf_spring_up('leaf_spring', (xo, yc, zc), L + 0.04, leaves=5, leaf_t=0.011, width=0.05, camber=-(zc - ZW - 0.07), segs=4), 'paint')
            k.add(box('spring_clamp', (0.07, 0.11, 0.07), (xo, yc, zc + 0.045), bev=0.006), 'paint')
            for dy in (-0.035, 0.035):
                k.add(rod('ubolt', (xo - 0.032, yc + dy, zc - 0.005), (xo - 0.032, yc + dy, zc + 0.08), 0.007, segs=5), 'steel')
                k.add(rod('ubolt', (xo + 0.032, yc + dy, zc - 0.005), (xo + 0.032, yc + dy, zc + 0.08), 0.007, segs=5), 'steel')
            for y in (ya, yb):  # shackles from the spring eyes down to the hub bosses
                ye = yc + (y - yc) * (L + 0.04) / L
                k.add(box('shackle', (0.04, 0.03, 0.095), (xo, (y + ye) / 2, ZW + 0.06)), 'steel')
                k.add(cyl('spring_eye', 0.018, 0.06, (xo, ye, ZW + 0.085), axis='X', segs=6), 'paint')
        # the external girder over the four rear wheels, braced to the hull between the wheels
        g0, g1 = 0.92, -1.50
        k.add(box('girder', (0.03, g0 - g1, 0.075), (xo, (g0 + g1) / 2, 0.505), bev=0.006), 'paint')
        k.add(box('girder_flange', (0.07, g0 - g1, 0.012), (xo, (g0 + g1) / 2, 0.548), bev=0.003), 'paint')
        for y in (g0 - 0.04, -0.30, g1 + 0.04):
            k.add(box('girder_brace', (XG - HX, 0.055, 0.06), (s * (HX + (XG - HX) / 2), y, 0.505)), 'paint')
            k.rivets.add((xo + s * 0.016, y, 0.505), (s, 0, 0))
        for c in range(9):
            y = g0 - 0.08 - c * (g0 - g1 - 0.16) / 8
            k.rivets.add((xo + s * 0.016, y, 0.528), (s, 0, 0), r=0.007)
        k.add(box('girder_l', (0.03, g0 - g1, 0.075), (xo, (g0 + g1) / 2, 0.505)), 'paint', lod=1)
        # return-roller brackets
        x_in = TX - 0.03 - 0.04
        for y in ROLLER_Y:
            z = roller_z(y)
            k.add(box('roller_arm', (x_in - HX + 0.01, 0.055, 0.06), (s * (HX + (x_in - HX) / 2), y, z)), 'paint')
            k.add(cyl('roller_axle', 0.02, 0.15, (s * TX, y, z), axis='X', segs=6), 'steel')
        # idler crank and track adjuster at the rear
        x_in = TX - 0.03 - 0.045
        k.add(cyl('idler_axle', 0.045, x_in - HX + 0.02, (s * (HX + (x_in - HX) / 2), IDL[0], IDL[1]), axis='X', segs=12), 'paint')
        k.add(box('idler_crank', (0.05, 0.36, 0.13), (s * (HX + 0.025), -1.80, 0.50), rot=(math.radians(-18), 0, 0), bev=0.01), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.06), -2.02, 0.62), (s * (HX + 0.06), -1.92, 0.51), 0.02, segs=8), 'steel')


def roller_z(y):
    top = SPR[1] + SPR[2]
    return top - TT / 2 - RR + 0.004 - 0.0 * y


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Track guards: flat over the tracks, sloping down at the front; tools, headlights, tail light."""
    top = [(-2.10, FLOOR), (1.86, FLOOR), (2.06, 0.72), (2.17, 0.605)]
    prof = top + [(y, z - 0.007) for y, z in reversed(top)]
    front_inner = [(1.02, FLOOR), (1.86, FLOOR), (2.06, 0.72), (2.17, 0.605)]
    pfi = front_inner + [(y, z - 0.007) for y, z in reversed(front_inner)]
    for s in (-1, 1):
        x0, x1 = (SX - 0.02, FX) if s > 0 else (-FX, -SX + 0.02)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        xi0, xi1 = (HX, SX - 0.02) if s > 0 else (-SX + 0.02, -HX)
        k.add(prism('guard_in', pfi, xi0, xi1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_in_l', pfi, xi0, xi1, 'X'), 'paint', lod=1)
        lip = top + [(y, z - 0.035) for y, z in reversed(top)]
        lx0, lx1 = (FX - 0.006, FX) if s > 0 else (-FX, -FX + 0.006)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        # stiffening ribs along the guard's outer edge (the lip), between the guard and the track's top run
        for y in (-1.75, -0.95, -0.15, 0.65, 1.45):
            k.add(box('guard_rib', (0.03, 0.02, 0.022), (s * (FX - 0.02), y, FLOOR - 0.018)), 'paint')
        # Bosch headlight on the front of each guard
        T.headlight(k, (s * 0.93, 1.6, FLOOR + 0.13), r=0.075, depth=0.12)
    gz = FLOOR
    # Left guard: fire extinguisher, shovel, crowbar
    k.add(cyl('extinguisher', 0.05, 0.42, (-0.93, 1.12, gz + 0.06), axis='Y', segs=12, bev=0.01), 'paint')
    k.add(cyl('ext_head', 0.03, 0.05, (-0.93, 1.355, gz + 0.06), axis='Y', segs=8), 'brass')
    for y in (1.0, 1.24):
        T.clamp(k, (-0.93, y, gz), (0, 1, 0), (0, 0, 1), 0.11)
    T.tool_shovel(k, (-0.933, -0.55, gz + 0.025), along=(0, 1, 0))
    # crowbar: lies flat, its claw bent sideways (in the plane of the guard), two clamps
    k.add(rod('crowbar', (-1.0, -1.75, gz + 0.016), (-1.0, -0.78, gz + 0.016), 0.014, segs=6), 'steel')
    k.add(rod('crowbar_claw', (-1.0, -0.78, gz + 0.016), (-0.965, -0.73, gz + 0.016), 0.012, segs=6), 'steel')
    for y in (-1.55, -0.98):
        T.clamp(k, (-1.0, y, gz), (0, 1, 0), (0, 0, 1), 0.035)
    # Right guard: axe, wire cutters, jack and its block at the rear
    T.tool_axe(k, (0.98, 0.35, gz + 0.02), along=(0, 1, 0), flip=True)
    k.add(rod('cutter_h1', (0.97, -0.55, gz + 0.02), (0.97, -0.05, gz + 0.02), 0.012, segs=6), 'steel')
    k.add(rod('cutter_h2', (0.93, -0.55, gz + 0.02), (0.93, -0.05, gz + 0.02), 0.012, segs=6), 'steel')
    k.add(box('cutter_jaw', (0.07, 0.12, 0.025), (0.95, 0.0, gz + 0.02), bev=0.004), 'steel')
    T.clamp(k, (0.95, -0.35, gz), (0, 1, 0), (0, 0, 1), 0.04)
    T.tool_jack(k, (0.94, -1.95, gz), along=(0, 1, 0))
    k.add(box('jack_block', (0.15, 0.22, 0.07), (0.94, -1.22, gz + 0.035), bev=0.006), 'paint')
    # tail light on the left rear guard
    k.add(box('tail_lamp', (0.07, 0.05, 0.08), (-0.93, -2.06, gz + 0.06), bev=0.008), 'paint')
    k.add(box('tail_lens', (0.05, 0.006, 0.03), (-0.93, -2.087, gz + 0.07)), 'glass')


# ------------------------------------------------------------------------------------------------
def turret_rings():
    """Horizontal sections of the turret (local to the ring centre): narrow front carrying the mantlet housing,
    angled cheeks, sides, three facets at the rear; the walls lean in."""
    base = [(0.30, 0.52), (-0.30, 0.52), (-0.57, 0.24), (-0.58, -0.30), (-0.40, -0.60), (-0.16, -0.67), (0.16, -0.67),
            (0.40, -0.60), (0.58, -0.30), (0.57, 0.24)]
    h = 0.515
    lean = [0.22, 0.30, 0.24, 0.30, 0.30, 0.30, 0.30, 0.30, 0.24, 0.30]  # inset per metre of height for each wall
    top = offset_edges(base, [-h * d for d in lean])
    return [[(x, y, 0.008) for x, y in base], [(x, y, 0.008 + h) for x, y in top]]


def turret(k):
    RT = k.rivets_turret
    rings = turret_rings()
    world = [[TUR + V(p) for p in r] for r in rings]
    k.add(loft_rings('turret_shell', world, bev=0.008), 'paint', group='turret')
    k.add(loft_rings('turret_shell_l', world), 'paint', group='turret', lod=1)
    ztop = rings[1][0][2]
    top = [(x, y) for x, y, _ in rings[1]]
    roof = T.offset_poly(top, 0.004)
    rf = Frame(TUR + V((0, 0, ztop)), (1, 0, 0), (0, 1, 0))
    k.add(rf.plate('turret_roof', roof, 0.02, h=0.016, bev=0.004), 'paint', group='turret')
    RT.outline(rf, roof, spacing=0.16, inset=0.03, h=0.016, r=0.009)
    # roof hatch, hinged at the rear, with a grab handle and a locking lever
    T.hatch(k, rf, 0.0, -0.24, 0.5, 0.44, hinge_side='bottom', lift=0.016, group='turret', chamfer=0.07)
    k.add(cyl('vent', 0.05, 0.022, rf.p(0.0, 0.25, 0.026), axis='Z', segs=12, bev=0.004), 'paint', group='turret')
    for x in (-0.34, 0.34):
        T.lifting_eye(k, rf.p(x, 0.18, 0.016), group='turret')

    def wall(i, along=0.5, hb=0.5):
        b0, b1 = V(rings[0][i]), V(rings[0][(i + 1) % 10])
        t0, t1 = V(rings[1][i]), V(rings[1][(i + 1) % 10])
        bm, tm = b0.lerp(b1, along), t0.lerp(t1, along)
        f = Frame(TUR + bm, b1 - b0, tm - bm)
        return f, (tm - bm).length
    # vision ports in the front cheeks (gunner/commander looking half left and half right)
    for i in (1, 9):
        f, hh = wall(i, 0.5)
        visor(k, f, 0.0, hh * 0.58, 0.15, 0.07, group='turret')
    # small vision slits in the rear cheeks
    for i in (3, 7):
        f, hh = wall(i, 0.5)
        T.vision_slit(k, f.p(0, hh * 0.6), f.u, f.v, 0.1, 0.018, frame=0.025, group='turret')
    # national insignia on the turret sides and rear
    for i in (2, 8):
        f, hh = wall(i, 0.5)
        balkenkreuz(k, f, 0.0, hh * 0.5, 0.3, group='turret', lift=0.003)
    f, hh = wall(5, 0.5)
    balkenkreuz(k, f, 0.0, hh * 0.52, 0.2, group='turret', lift=0.003)
    # mantlet housing: a raised box on the front plate, its face vertical, round which the mantlet drum turns
    G = k.gun_origin
    fy = G.y + 0.15
    hz0, hz1 = G.z - 0.17, G.z + 0.17
    prof = [(G.y - 0.06, hz0), (fy, hz0), (fy, hz1 - 0.02), (fy - 0.02, hz1), (G.y - 0.06, hz1)]
    k.add(prism('mantlet_housing', prof, G.x - 0.26, G.x + 0.26, 'X', bev=0.008), 'paint', group='turret', lod=2)
    for x in (-0.24, 0.24):
        for z in (hz0 + 0.035, hz1 - 0.04):
            RT.add((G.x + x, fy + 0.002, z), (0, 1, 0), r=0.01)


def gun(k):
    """Box mantlet on a drum round the trunnions with the two MG 13 (left and right) and the sight between."""
    G = k.gun_origin
    R = 0.18
    a_box = math.asin(0.125 / R)
    prof = []
    for i in range(5):
        a = -math.radians(70) + (-a_box + math.radians(70)) * i / 4
        prof.append((R * math.cos(a), R * math.sin(a)))
    prof += [(0.265, -0.125), (0.30, -0.09), (0.30, 0.09), (0.265, 0.125)]
    for i in range(5):
        a = a_box + (math.radians(70) - a_box) * i / 4
        prof.append((R * math.cos(a), R * math.sin(a)))
    prof = [(G.y + y, G.z + z) for y, z in prof]
    k.add(prism('mantlet', prof, G.x - 0.22, G.x + 0.22, 'X', bev=0.01), 'paint', group='mantlet')
    # sight aperture between the guns, and the bolt heads of the face plate
    face = Frame(G + V((0, 0.30, 0)), (-1, 0, 0), (0, 0, 1))
    k.add(face.plate('sight_ring', rect(0.06, 0.06, 0.0, 0.035, chamfer=0.02), 0.02, h=0.012, bev=0.003), 'paint', group='mantlet')
    k.add(face.plate('sight', rect(0.03, 0.03, 0.0, 0.035, chamfer=0.008), 0.004, h=0.0125), 'dark', group='mantlet')
    for x in (-0.18, 0.18):
        for z in (-0.06, 0.06):
            k.rivets_gun.add(face.p(x, z, 0.0), face.n, r=0.009)
    # MG 13 (7.92 mm): armoured barrel sleeve, the barrel, the cone flash hider
    prof_mg = [(0.28, 0.0), (0.28, 0.036), (0.40, 0.036), (0.42, 0.03), (0.46, 0.026), (0.47, 0.016), (0.70, 0.015),
               (0.71, 0.019), (0.745, 0.019), (0.75, 0.014), (0.79, 0.021), (0.80, 0.021), (0.80, 0.0)]
    for x in (-0.105, 0.105):
        m = G + V((x, 0, 0))
        k.add(lathe('mg_sleeve', prof_mg[:6] + [(0.47, 0.0)], axis='Y', segs=12, loc=m), 'paint', group='barrel')
        k.add(lathe('mg_barrel', [(0.46, 0.0)] + prof_mg[5:], axis='Y', segs=10, loc=m), 'steel', group='barrel')
        k.add(cyl('mg_bore', 0.008, 0.004, m + V((0, 0.8, 0)), axis='Y', segs=8), 'dark', group='barrel')
        k.add(lathe('mg_l', [(0.28, 0.034), (0.45, 0.03), (0.46, 0.016), (0.8, 0.016)], axis='Y', segs=6, loc=m, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (0.46, 0.14, 0.25), G + V((0, 0.23, 0))), 'paint', group='barrel', lod=1)
    k.muzzle = G + V((-0.105, 0.80, 0))
    k.mg_muzzle = G + V((0.105, 0.80, 0))


# ------------------------------------------------------------------------------------------------
def build():
    k = T.Kit('pz1b', SPEC, paint=0x4b4f4d)
    k.mats['decal_cross'] = W.plain_material('decal_cross', T.lin(0xdad8cf), rough=0.8)
    k.turret_origin = TUR.copy()
    k.gun_origin = TUR + V((0, 0.36, 0.27))
    wheels = [(y, ZW, WR) for y in WHEEL_Y]
    rollers = [(y, roller_z(y), RR) for y in ROLLER_Y]
    hull(k)
    running_gear_fixed(k)
    guards(k)
    turret(k)
    gun(k)
    k.running_gear(dict(track_x=TX, track_w=0.28, pitch=0.09, thick=TT, horn=(0.03, 0.05), grouser=GR,
                        wheels=wheels, wheel_w=0.07, wheel_gap=0.06, wheel_tyre=0.03, wheel_segs=24,
                        sprocket=SPR, sprocket_w=0.03, sprocket_gap=0.06, idler=IDL, idler_w=0.045, idler_gap=0.06,
                        rollers=rollers, roller_w=0.04, roller_gap=0.06, roller_tyre=0.015, sag=0.012))
    path = k.finish(lod1_ratio=1.0)
    report_turret()
    return path


def report_turret():
    """Size of the turret (body, housing and mantlet, without the MG barrels) against the spec."""
    lo, hi = V((1e9,) * 3), V((-1e9,) * 3)
    tur = bpy.data.objects.get('turret')
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or o.name.endswith('_lod1'):
            continue
        if o.name in ('turret_body', 'mantlet'):
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                lo = V([min(lo[i], w[i]) for i in range(3)])
                hi = V([max(hi[i], w[i]) for i in range(3)])
    s = SPEC['turret']
    size = hi - lo
    print(f'  turret {size.x:.3f} x {size.y:.3f} x {hi.z - tur.location.z:.3f} (spec {s}), x {lo.x:.3f}..{hi.x:.3f} y {lo.y:.3f}..{hi.y:.3f}')


# ------------------------------------------------------------------------------------------------
VIEWS = {
    'front': ((0, 14, 0.9), (0, 0, 0.9), 2.6),
    'back': ((0, -14, 0.9), (0, 0, 0.9), 2.6),
    'left': ((-14, 0, 0.9), (0, 0, 0.9), 4.9),
    'right': ((14, 0, 0.9), (0, 0, 0.9), 4.9),
    'top': ((0, 0, 16), (0, 0.001, 0), 4.9),
    'q_front': ((4.7, 5.6, 2.6), (0, 0.15, 0.75), None),
    'q_left': ((-4.9, 5.2, 2.3), (0, 0.15, 0.75), None),
    'q_rear': ((-4.8, -5.3, 2.8), (0, -0.2, 0.75), None),
    'gear': ((3.3, 0.1, 0.55), (0.9, -0.05, 0.38), None),
    'sprocket': ((2.5, 3.1, 0.85), (0.9, 1.6, 0.42), None),
    'turret': ((1.9, 2.7, 2.35), (0.2, 0.35, 1.42), None),
    'deck': ((-1.7, -3.5, 2.6), (0, -1.1, 1.1), None),
    'low_front': ((-2.3, 4.3, 0.5), (0, 0.6, 0.7), None),
}


def render(glb, outdir, views=None, res=(1200, 800), samples=32):
    """Like tank_lib.render_previews but with views framed for this small tank, in plain Panzergrau with the
    baked weathering multiplied in."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    scn = bpy.context.scene
    for o in list(scn.objects):
        if o.name.endswith('_lod1') or o.name == 'track_link':
            o.hide_render = True
    for o in scn.objects:
        if o.type == 'MESH':
            ca = o.data.color_attributes
            if len(ca):
                ca[0].name = ca[0].name
            else:
                a = ca.new(name='Color', type='FLOAT_COLOR', domain='POINT')
                for d in a.data:
                    d.color = (1, 1, 1, 1)
    pm = bpy.data.materials.new('paint_preview')
    pm.use_nodes = True
    nt = pm.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    att = nt.nodes.new('ShaderNodeAttribute')
    att.attribute_name = 'Color'
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    mul.inputs['A'].default_value = (*T.lin(0x4b4f4d), 1)
    nt.links.new(att.outputs['Color'], mul.inputs['B'])
    nt.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.75
    for o in scn.objects:
        if o.type == 'MESH':
            for i, sl in enumerate(o.material_slots):
                if sl.material and sl.material.name.startswith('paint'):
                    o.material_slots[i].material = pm
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    g = bpy.context.active_object
    gm = bpy.data.materials.new('ground')
    gm.use_nodes = True
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gb.inputs['Base Color'].default_value = (0.2, 0.18, 0.14, 1)
    gb.inputs['Roughness'].default_value = 0.95
    g.data.materials.append(gm)
    scn.render.engine = 'BLENDER_EEVEE'
    try:
        scn.eevee.taa_render_samples = samples
    except Exception:  # noqa: BLE001
        pass
    world = bpy.data.worlds.new('w')
    scn.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    scn.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(35))
    sun.data.energy = 3.6
    sun.data.angle = math.radians(3)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    os.makedirs(outdir, exist_ok=True)
    for name in (views or list(VIEWS)):
        loc, tgt, ortho = VIEWS[name]
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho
        cam.data.lens = 35 if name in ('gear', 'sprocket') else 50
        cam.location = loc
        d = V(tgt) - V(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        if name == 'top':
            cam.rotation_euler = (0, 0, math.pi / 2)
        scn.render.resolution_x, scn.render.resolution_y = res
        scn.render.filepath = os.path.join(outdir, f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scn.render.filepath)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        render(path, out, views=views)
