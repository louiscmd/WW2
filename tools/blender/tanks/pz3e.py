"""Panzerkampfwagen III Ausf. E (Sd.Kfz. 141), 1939: German medium tank.

Welded hull in two parts: the lower hull (tub) between the tracks with the stepped nose (lower nose plate, near
vertical upper nose plate with the towing eyes, shallow glacis with the two brake access hatches), and the
superstructure bolted on top of it, overhanging the tracks, with a 9 degree front plate carrying the driver's
Fahrersehklappe 30 (left, with the two KFF binocular ports above it) and the radio operator's Kugelblende 30
MG 34 ball mount (right), vision flaps on the sides for both, and the two-piece escape hatches in the
superstructure sides that the Ausf. E introduced. Flat roof: bolted front plate, turret ring plate and the
engine deck with its two big access hatches and the louvred cooling-air intakes; the rear plate carries the
outlet louvres, the transverse silencer and the five-candle smoke rack.

Turret: sloped 30 mm walls, two-piece side doors (the front leaves with vision flaps), vision flaps either side
of the internal mantlet, the early commander's cupola (six slits, split hatch) on the rear centre line over the
rounded rear bulge, signal port and ventilator on the roof. Internal mantlet with the 3.7 cm KwK 36 L/46.5 and
the two coaxial MG 34 on its right, the gunner's sight port on its left.

Running gear per side: six 520 mm twin road wheels on trailing torsion-bar arms (shock absorbers on the first and
last), three return rollers, 21-tooth front drive sprocket, rear idler, 380 mm track of 120 mm pitch with a centre
guide horn. Paint: dark grey; markings: the plain white crosses of the Polish campaign on the hull sides, the
turret sides and the rear.

Run: blender -b --factory-startup --python tools/blender/tanks/pz3e.py [-- --preview <dir> [--views a,b]]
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
from tank_lib import (Frame, box, cyl, edge_frame, edge_plate, lathe, plate, prism, rect, rod,  # noqa: E402
                      side_frame)

TAU = 2 * math.pi
SPEC = dict(length=5.38, width=2.91, height=2.44, turret=(1.9, 2.1, 0.8), turretForward=0.2, barrelLength=1.7)

BELLY = 0.385   # hull bottom (385 mm ground clearance)
F = 1.025       # superstructure floor over the tracks = track-guard level
ROOF = 1.62     # hull roof
HX = 0.93       # half width of the lower hull between the tracks
SX = 1.12       # half width of the superstructure
TX = 1.265      # track centre line (380 mm track, outer edge at 1.455)
FX = 1.455      # outer edge of the track guards
TUR = V((0, SPEC['turretForward'], ROOF))  # turret ring centre

# lower hull side profile (y, z): belly, lower nose plate, upper nose plate (21 deg), glacis, top, rear plates
LOW = [(-2.10, BELLY), (1.92, BELLY), (2.50, 0.60), (2.408, 0.84), (1.95, F), (-2.40, F), (-2.36, 0.62)]
# superstructure side profile: front plate (9 deg), flat roof and engine deck, sloped rear plate
SUP = [(1.95, F), (1.855, ROOF), (-2.12, ROOF), (-2.40, F)]

# road wheels: six stations, 0.625 m apart
WHEEL_R = 0.26
WHEEL_Y = [1.56 - 0.625 * i for i in range(6)]
TRACK_T = 0.03    # link plate (Kgs 6111/380/120: cast links, hinge bosses ~45 mm deep with the cleats)
GROUSER = 0.015
WHEEL_Z = GROUSER + TRACK_T + WHEEL_R


def lin(h):
    return T.lin(h)


# ------------------------------------------------------------------------------------------------
# Small helpers
# ------------------------------------------------------------------------------------------------
def mk(name, bm):
    """Mesh object from a bmesh without recomputing normals (for open shells and single-sided decals)."""
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def wall_frame(p0, p1, slope_deg, z0):
    """Frame on a turret wall over the base edge p0 -> p1 (plan polygon counter-clockwise from above): u along
    the edge, v up the wall (leaning inward by slope_deg), n outward. Origin at p0 on the base (turret-local
    plan coordinates, z0 absolute)."""
    p0, p1 = V((p0[0], p0[1], 0)), V((p1[0], p1[1], 0))
    e = (p1 - p0).normalized()
    nout = V((e.y, -e.x, 0))
    s = math.radians(slope_deg)
    v = -nout * math.sin(s) + V((0, 0, 1)) * math.cos(s)
    return Frame(V((TUR.x + p0.x, TUR.y + p0.y, z0)), e, v)


def cross(k, f, a, b, size, arm, lift, group='hull', lod=0):
    """White Balkenkreuz of 1939 (plain straight-armed cross) as five flat quads on Frame f."""
    s, w = size / 2, arm / 2
    quads = [[(-w, -w), (w, -w), (w, w), (-w, w)], [(w, -w), (s, -w), (s, w), (w, w)],
             [(-s, -w), (-w, -w), (-w, w), (-s, w)], [(-w, w), (w, w), (w, s), (-w, s)],
             [(-w, -s), (w, -s), (w, -w), (-w, -w)]]
    bm = bmesh.new()
    for q in quads:
        bm.faces.new([bm.verts.new(f.p(a + x, b + y, lift)) for x, y in q])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    k.add(mk('cross', bm), 'decal_cross', group=group, lod=lod)


def hatch(k, f, a, b, w, h, hinge_side='top', t=0.03, lift=0.0, group='hull', handle=True, chamfer=0.03):
    """Armoured hatch leaf on Frame f centred at (a, b): a chamfered plate standing `lift` proud, two hinge knuckles
    on the given side and a grab handle near the opposite edge (lean version of tank_lib.hatch, no bevels)."""
    top = lift + t * 0.5
    k.add(f.plate('hatch', rect(w, h, a, b, chamfer=chamfer), t, h=top), 'paint', group=group)
    hz = top + 0.004
    if hinge_side in ('top', 'bottom'):
        sg = 1 if hinge_side == 'top' else -1
        e = b + sg * (h / 2 + 0.008)
        for da in (-w * 0.3, w * 0.3):
            k.add(rod('hinge', f.p(a + da - 0.045, e, hz), f.p(a + da + 0.045, e, hz), 0.015, segs=6), 'paint', group=group)
        if handle:
            k.add(box('handle', (0.014, 0.13, 0.012), (0, 0, 0)), 'steel', group=group,
                  xform=(f.p(a, b - sg * (h / 2 - 0.07), top + 0.012), f.u, f.n))
    else:
        sg = 1 if hinge_side == 'right' else -1
        e = a + sg * (w / 2 + 0.008)
        for db in (-h * 0.3, h * 0.3):
            k.add(rod('hinge', f.p(e, b + db - 0.045, hz), f.p(e, b + db + 0.045, hz), 0.015, segs=6), 'paint', group=group)
        if handle:
            k.add(box('handle', (0.014, 0.13, 0.012), (0, 0, 0)), 'steel', group=group,
                  xform=(f.p(a - sg * (w / 2 - 0.06), b, top + 0.012), f.v, f.n))


def holed_disc(name, r0, r1, x_face, thick, n, hole_rc, hole_r, m=3, dish=0.0, phase=0.0):
    """Dished disc between radius r0 (hub) and r1 (rim) with n round lightening holes, axle along X. The outer
    face lies at x_face at the rim and x_face + dish at the hub; thickness toward -X."""
    bm = bmesh.new()

    def X(r):
        return x_face + dish * (r1 - r) / (r1 - r0)

    for k in range(n):
        c = phase + TAU * k / n
        h = math.pi / n
        pol = []
        for i in range(m):
            pol.append((r0, c - h + 2 * h * i / m))
        for i in range(m):
            pol.append((r0 + (r1 - r0) * i / m, c + h))
        for i in range(m):
            pol.append((r1, c + h - 2 * h * i / m))
        for i in range(m):
            pol.append((r1 - (r1 - r0) * i / m, c - h))
        hc = (hole_rc * math.cos(c), hole_rc * math.sin(c))
        bf, bb, hf, hb = [], [], [], []
        for r, a in pol:
            y, z = r * math.cos(a), r * math.sin(a)
            phi = math.atan2(z - hc[1], y - hc[0])
            hy, hz = hc[0] + hole_r * math.cos(phi), hc[1] + hole_r * math.sin(phi)
            hr = math.hypot(hy, hz)
            bf.append(bm.verts.new((X(r), y, z)))
            bb.append(bm.verts.new((X(r) - thick, y, z)))
            hf.append(bm.verts.new((X(hr), hy, hz)))
            hb.append(bm.verts.new((X(hr) - thick, hy, hz)))
        N = len(pol)
        # wound outward by construction (the sector outline runs clockwise seen from +X): outer face +X, back face
        # -X, hole walls toward the hole, rim walls toward the hub and the rim
        for i in range(N):
            j = (i + 1) % N
            bm.faces.new((hf[i], hf[j], bf[j], bf[i]))
            bm.faces.new((hb[j], hb[i], bb[i], bb[j]))
            bm.faces.new((hb[i], hb[j], hf[j], hf[i]))
        for i in list(range(0, m)) + list(range(2 * m, 3 * m)):  # inner and outer rim walls
            j = i + 1
            bm.faces.new((bb[j], bb[i], bf[i], bf[j]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return mk(name, bm)


# ------------------------------------------------------------------------------------------------
# Kit with Pz III road wheels (hub bolt ring) and finer return rollers
# ------------------------------------------------------------------------------------------------
class PzKit(T.Kit):
    def _twin(self, name, r, w, gap, tyre, segs, detail):
        """Twin wheel straddling the guide horns: the outer (+X) wheel has the dished disc and hub (road wheels:
        with its ring of eight hub bolts); the inner wheel, only seen through the gap, is a tyre and a flat disc."""
        if name.startswith('r'):
            segs = 10
        parts = []
        rub, disc = T.disc_wheel(name + 'o', r, w, gap / 2, segs=segs, tyre=tyre, hub=detail)
        a, b = -gap / 2 - w, -gap / 2
        rr = r - tyre
        rub2 = T.revolve(name + 'i_tyre', [(a, rr), (a + 0.008, r), (b - 0.008, r), (b, rr)], segs=segs, axis='X', closed=False)
        disc2 = T.revolve(name + 'i_disc', [(a + 0.002, 0), (a + 0.002, rr + 0.004), (b - 0.002, rr + 0.004), (b - 0.002, 0)],
                          segs=segs, axis='X', closed=False)  # solid, like the kit's plain inner wheel
        for o in (rub, rub2):
            W.assign(o, self.mats['rubber'])
            parts.append(o)
        for o in (disc, disc2):
            W.assign(o, self.mats['paint'])
            parts.append(o)
        if detail:
            bolts = T.Rivets(r=0.012, h=0.009, segs=6)
            b = gap / 2 + w
            for q in range(8):
                ang = TAU * (q + 0.5) / 8
                bolts.add((b + 0.003, 0.094 * math.cos(ang), 0.094 * math.sin(ang)), (1, 0, 0))
            ob = bolts.build(name + '_bolts')
            W.assign(ob, self.mats['paint'])
            parts.append(ob)
            # hub cap (grease cap) standing proud of the dished disc inside the bolt ring
            cap = T.revolve(name + '_cap', [(b + 0.006, 0.062), (b + 0.038, 0.062), (b + 0.045, 0.05), (b + 0.047, 0.0)],
                          segs=8, axis='X', closed=False)
            W.assign(cap, self.mats['paint'])
            parts.append(cap)
        return parts


# ------------------------------------------------------------------------------------------------
def hull(k):
    R = k.rivets
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.01), 'paint')
    k.add(prism('superstructure', SUP, -SX, SX, 'X', bev=0.008), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    k.add(prism('sup_l', SUP, -SX, SX, 'X'), 'paint', lod=1)

    # armour hit boxes following the authored hull (lower hull between the tracks, superstructure over its width)
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_profile('hull', SUP, -SX - 0.02, SX + 0.02, boxes=2)

    # Welded armour plates over the cores (they give the plate edges and seams)
    side_out = T.offset_poly(SUP, -0.01)
    low_out = T.offset_poly(LOW, -0.012)
    for s in (-1, 1):
        f = side_frame(s, SX)
        k.add(f.plate('side', [(s * y, z) for y, z in side_out], 0.016, h=0.006, bev=0.003), 'paint')
        fl = side_frame(s, HX)
        k.add(fl.plate('hull_side', [(s * y, z) for y, z in low_out], 0.016, h=0.006, bev=0.003), 'paint')
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    xs = SX + 0.008
    roofs = ((1.0, 1.862), (-0.64, 1.0), (-2.128, -0.64))
    for i, (y0, y1) in enumerate(roofs):
        pts = [(-xs, y0 + 0.003), (xs, y0 + 0.003), (xs, y1 - 0.003), (-xs, y1 - 0.003)]
        k.add(rf.plate('roof', pts, 0.022, h=0.01, bev=0.003), 'paint')
        if i != 1:  # the front roof plate and the engine deck are bolted down (removable for maintenance)
            R.outline(rf, pts, spacing=0.2, inset=0.03, h=0.01)
    ob, ff, fl_ = edge_plate('front', SUP[0], SUP[1], -SX - 0.008, SX + 0.008, t=0.03, off=0.007, ext=(0.0, 0.012))
    k.add(ob, 'paint')
    ob, gf, gl = edge_plate('glacis', LOW[3], LOW[4], -HX - 0.008, HX + 0.008, t=0.02, off=0.006, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    ob, nf, nl = edge_plate('nose', LOW[2], LOW[3], -HX - 0.008, HX + 0.008, t=0.03, off=0.007, ext=(0.01, 0.012))
    k.add(ob, 'paint')
    ob, lnf, lnl = edge_plate('lower_nose', LOW[1], LOW[2], -HX - 0.008, HX + 0.008, t=0.02, off=0.006, ext=(0.0, 0.01))
    k.add(ob, 'paint')
    ob, rpf, rpl = edge_plate('rear', SUP[2], SUP[3], -SX - 0.008, SX + 0.008, t=0.025, off=0.007, ext=(0.012, 0.0))
    k.add(ob, 'paint')
    ob, lrf, lrl = edge_plate('rear_low', LOW[5], LOW[6], -HX - 0.008, HX + 0.008, t=0.02, off=0.006)
    k.add(ob, 'paint')
    ob, brf, brl = edge_plate('rear_belly', LOW[6], LOW[0], -HX - 0.008, HX + 0.008, t=0.02, off=0.006)
    k.add(ob, 'paint')

    # --- superstructure front plate: Fahrersehklappe 30 (driver, left) with the KFF ports, Kugelblende 30 (right)
    a = 0.47  # frame u = -X: the tank's left is +a
    k.add(ff.plate('visor_housing', rect(0.36, 0.2, a, 0.33, chamfer=0.025), 0.06, h=0.05, bev=0.008), 'paint')
    k.add(ff.plate('visor_block', rect(0.27, 0.11, a, 0.33, chamfer=0.012), 0.03, h=0.075, bev=0.005), 'paint')
    k.add(ff.plate('visor_slit', rect(0.2, 0.014, a, 0.33), 0.01, h=0.0755), 'dark')
    for da in (-0.13, 0.13):
        R.add(ff.p(a + da * 1.18, 0.33, 0.05), ff.n)
    for da in (-0.065, 0.065):  # KFF 2 binocular periscope ports
        k.add(cyl('kff_ring', 0.034, 0.03, (0, 0, 0), axis='Y', segs=10), 'paint', xform=(ff.p(a + da, 0.5, 0.015), ff.n, ff.v))
        k.add(cyl('kff_plug', 0.022, 0.012, (0, 0, 0), axis='Y', segs=8), 'dark', xform=(ff.p(a + da, 0.5, 0.027), ff.n, ff.v))
    # Kugelblende 30: square armoured housing, the ball and the MG 34 barrel jacket
    a = -0.43
    k.add(ff.plate('ball_housing', rect(0.3, 0.3, a, 0.3, chamfer=0.05), 0.05, h=0.04, bev=0.008), 'paint')
    for da, db in ((-0.11, -0.11), (0.11, -0.11), (-0.11, 0.11), (0.11, 0.11)):
        R.add(ff.p(a + da, 0.3 + db, 0.04), ff.n, r=0.012)
    c = ff.p(a, 0.3, 0.04)
    ball = lathe('ball', [(-0.06, 0.0), (-0.06, 0.1), (0.0, 0.106), (0.04, 0.095), (0.075, 0.06), (0.085, 0.0)], axis='Y', segs=14)
    k.add(ball, 'paint', xform=(c, ff.n, ff.v))
    jacket = lathe('mg_jacket', [(0.07, 0.0), (0.07, 0.022), (0.31, 0.022), (0.32, 0.016), (0.36, 0.016), (0.36, 0.0)], axis='Y', segs=10)
    k.add(jacket, 'dark', xform=(c, V((0, 1, 0)), V((0, 0, 1))))
    for q in range(4):  # cooling slots on the barrel jacket
        k.add(box('jacket_slot', (0.03, 0.05, 0.012), c + V((0, 0.12 + q * 0.05, 0.02))), 'dark')

    # --- glacis: two brake access hatches hinged at the front; upper nose: towing eyes; lifting eyes
    for a in (-0.43, 0.43):
        hatch(k, gf, a, gl * 0.5, 0.7, 0.34, hinge_side='bottom', lift=0.012, chamfer=0.03)
    for s in (-1, 1):
        lug = [(2.30, 0.47), (2.56, 0.53), (2.62, 0.59), (2.60, 0.67), (2.52, 0.70), (2.40, 0.70)]
        x = s * (HX - 0.035)
        k.add(prism('tow_eye', lug, x - 0.025, x + 0.025, 'X', bev=0.006), 'paint')
        k.add(cyl('tow_eye_hole', 0.03, 0.056, (x, 2.55, 0.615), axis='X', segs=10), 'dark')
        k.add(prism('tow_eye_l', lug, x - 0.025, x + 0.025, 'X'), 'paint', lod=1)
    for x in (-0.75, 0.75):
        T.lifting_eye(k, ff.p(x, fl_ - 0.04, 0.03), ff.n)
    k.add(lathe('nose_plug', [(0, 0.05), (0.02, 0.05), (0.03, 0.035), (0.03, 0)], axis='Y', segs=10), 'paint',
          xform=(nf.p(0, nl * 0.5, 0.0), nf.n, nf.v))

    # --- superstructure sides: vision flaps (driver left, radio operator right), two-piece escape hatches
    for s in (-1, 1):
        f = side_frame(s, SX + 0.006)
        T.vision_slit(k, f.p(s * 1.56, 1.40), f.u, f.v, 0.2, 0.024, frame=0.032, n=f.n)
        R.add(f.p(s * 1.56 - 0.16, 1.40, 0.02), f.n)
        R.add(f.p(s * 1.56 + 0.16, 1.40, 0.02), f.n)
        front, rear = ('right', 'left') if s > 0 else ('left', 'right')
        hatch(k, f, s * 0.75, 1.30, 0.39, 0.42, hinge_side=front, lift=0.015, chamfer=0.02)
        hatch(k, f, s * 0.35, 1.30, 0.39, 0.42, hinge_side=rear, lift=0.015, chamfer=0.02)
        k.add(f.plate('hatch_frame', rect(0.81, 0.445, s * 0.55, 1.30, chamfer=0.025), 0.01, h=0.004), 'dark')  # 1-1.5 cm seam
        # white cross on the rear of the superstructure side
        cross(k, f, s * -1.28, 1.32, 0.4, 0.095, 0.004)
        fl1 = side_frame(s, SX)
        cross(k, fl1, s * -1.28, 1.32, 0.4, 0.095, 0.008, lod=1)

    # --- turret ring guard (low splash ring)
    k.add(lathe('ring', [(0, 0.79), (0.008, 0.79), (0.008, 0.765)], axis='Z', segs=28, loc=TUR + V((0, 0, 0.01))), 'paint')

    # --- engine deck: two access hatches, louvred cooling-air intakes either side, filler caps
    dz = ROOF + 0.01
    df = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    for s in (-1, 1):
        hatch(k, df, s * 0.33, -1.42, 0.6, 0.86, hinge_side='right' if s > 0 else 'left', lift=0.01, chamfer=0.03)
        T.louvre_grille(k, (s * 0.87, -1.42, dz), (0.3, 0.9), 9, normal=(0, 0, 1), along=(0, 1, 0), tilt=22)
        k.add(cyl('filler', 0.06, 0.03, (s * 0.62, -0.86, dz + 0.015), axis='Z', segs=10), 'paint')
    for x, y in ((-0.95, 1.75), (0.95, 1.75), (-0.98, -2.0), (0.98, -2.0)):
        T.lifting_eye(k, (x, y, dz))

    # --- rear: cooling-air outlet louvres, cross, smoke-candle rack, silencer, towing eyes, tail lamp
    T.louvre_grille(k, rpf.p(0, rpl * 0.42), (0.86, 0.3), 6, normal=rpf.n, along=rpf.v, tilt=-30)
    rear_f = Frame(rpf.p(0, rpl * 0.5, 0), (1, 0, 0), -rpf.v)  # u = +X, v = up the plate
    cross(k, rear_f, -0.74, 0.0, 0.34, 0.08, 0.008)
    cross(k, rear_f, -0.74, 0.0, 0.34, 0.08, 0.012, lod=1)
    # smoke-candle rack (Nebelkerzenabwurfvorrichtung): five candles in a bracket under an armoured lid
    P = rpf.p(-0.75, rpl * 0.55, 0.0)  # frame a = -x: right side
    out = V((0, -1, 0))
    k.add(box('smoke_shelf', (0.46, 0.13, 0.016), P + out * 0.055 + V((0, 0, -0.088))), 'paint')
    k.add(box('smoke_lid', (0.48, 0.21, 0.014), P + out * 0.05 + V((0, 0, 0.09))), 'paint')
    for sx in (-1, 1):
        k.add(box('smoke_side', (0.012, 0.15, 0.18), P + out * 0.06 + V((sx * 0.235, 0, 0))), 'paint')
    for i in range(5):
        k.add(cyl('smoke_candle', 0.034, 0.16, P + out * 0.075 + V((-0.18 + i * 0.09, 0, 0)), axis='Z', segs=8), 'dark')
    # transverse silencer on the lower rear plate with its two exhaust pipes and mounting straps
    sy, sz, sr = -2.56, 0.66, 0.15
    k.add(lathe('silencer', [(-0.64, 0), (-0.64, sr * 0.8), (-0.62, sr), (0.62, sr), (0.64, sr * 0.8), (0.64, 0)], axis='X', segs=18,
                loc=(0, sy, sz)), 'steel')
    for x in (-0.45, 0.45):
        k.add(T.arc_strip('silencer_strap', (x, sy, sz), sr + 0.006, math.radians(70), math.radians(290), 0.04, 0.006, axis='X', segs=8), 'paint')
        k.add(box('silencer_bracket', (0.05, 0.2, 0.04), (x, -2.43, sz + sr - 0.02)), 'paint')
        k.add(box('silencer_bracket', (0.05, 0.2, 0.04), (x, -2.43, sz - sr + 0.02)), 'paint')
    for x in (-0.3, 0.3):
        k.add(rod('exhaust', (x, -2.38, 0.86), (x, sy + 0.02, sz + sr - 0.03), 0.035, segs=10), 'steel')
    k.add(rod('tailpipe', (0.52, sy - 0.09, sz - 0.08), (0.6, sy - 0.16, sz - 0.13), 0.03, segs=10), 'steel')
    k.add(lathe('silencer_l', [(-0.64, sr), (0.64, sr)], axis='X', segs=8, loc=(0, sy, sz), closed=True), 'steel', lod=1)
    k.add(lathe('crank_port', [(0, 0.06), (0.025, 0.06), (0.035, 0.04), (0.035, 0)], axis='Y', segs=12), 'paint',
          xform=(lrf.p(0, lrl * 0.2, 0.0), lrf.n, lrf.v))
    for s in (-1, 1):
        lug = [(-2.22, 0.43), (-2.46, 0.47), (-2.52, 0.53), (-2.50, 0.62), (-2.40, 0.66), (-2.30, 0.64)]
        x = s * (HX - 0.035)
        k.add(prism('rear_eye', lug, x - 0.025, x + 0.025, 'X', bev=0.006), 'paint')
        k.add(cyl('rear_eye_hole', 0.03, 0.056, (x, -2.45, 0.545), axis='X', segs=10), 'dark')

    # --- final drive housings, idler cranks with track adjusters
    for s in (-1, 1):
        x0, x1 = HX, TX - 0.04 - 0.035
        k.add(cyl('final_drive', 0.15, x1 - x0, (s * (x0 + x1) / 2, 2.22, 0.56), axis='X', segs=14), 'paint')
        k.add(cyl('final_drive_flange', 0.19, 0.025, (s * (HX + 0.012), 2.22, 0.56), axis='X', segs=14), 'paint')
        for q in range(8):
            a = TAU * q / 8
            R.add((s * (HX + 0.025), 2.22 + 0.17 * math.cos(a), 0.56 + 0.17 * math.sin(a)), (s, 0, 0))
        k.add(lathe('final_drive_l', [(0, 0.15), (x1 - x0, 0.15)], axis='X', segs=8, loc=(s * x0 if s > 0 else -x1, 2.22, 0.56), closed=True), 'paint', lod=1)
        ix1 = TX - 0.04 - 0.055
        k.add(cyl('idler_axle', 0.06, ix1 - HX, (s * (HX + ix1) / 2, -2.28, 0.58), axis='X', segs=12), 'paint')
        k.add(box('idler_crank', (0.06, 0.3, 0.13), (s * (HX + 0.04), -2.18, 0.62), rot=(math.radians(-20), 0, 0)), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.05), -2.08, 0.74), (s * (HX + 0.05), -2.27, 0.65), 0.025), 'steel')
        k.add(box('adjuster_nut', (0.06, 0.05, 0.06), (s * (HX + 0.05), -2.06, 0.75)), 'steel')


# ------------------------------------------------------------------------------------------------
def suspension(k, rollers):
    """Trailing torsion-bar arms (pivot housings on the hull side), hydraulic shock absorbers and bump stops on
    stations 1 and 6, return-roller brackets. Kept low-poly: it is mostly hidden behind the twin wheels."""
    xa = 1.035
    for s in (-1, 1):
        for i, y in enumerate(WHEEL_Y):
            pivot = V((s * xa, y + 0.23, 0.455))
            hub = V((s * xa, y, WHEEL_Z))
            d = hub - pivot
            along = d.normalized()
            k.add(box('swing_arm', (0.07, d.length, 0.06), (0, 0, 0)), 'paint',
                  xform=((pivot + hub) / 2, along, V((1, 0, 0)).cross(along)))
            k.add(cyl('tb_housing', 0.075, xa + 0.035 - HX, (s * (HX + xa + 0.035) / 2, pivot.y, pivot.z), axis='X', segs=7), 'paint')
            k.add(cyl('stub_axle', 0.05, TX - 0.135 - xa + 0.035, (s * (xa - 0.035 + TX - 0.135) / 2, y, WHEEL_Z), axis='X', segs=6), 'paint')
            if i in (0, 5):  # hydraulic shock absorbers on the first and last arms
                lo = pivot.lerp(hub, 0.55) + V((0, 0, 0.03))
                up = V((s * xa, lo.y + (0.2 if i == 0 else -0.2), F - 0.07))
                mid = lo.lerp(up, 0.45)
                k.add(rod('damper_body', mid, up, 0.042, segs=8), 'paint')
                k.add(rod('damper_rod', lo, mid, 0.018, segs=6), 'steel')
                k.add(box('damper_mount', (0.09, 0.1, 0.05), up + V((0, 0, 0.045))), 'paint')
                k.add(box('bump_stop', (0.08, 0.08, 0.09), (s * xa, y + 0.02, F - 0.045)), 'paint')
        for (y, z, r) in rollers:
            x_in = TX - 0.04 - 0.055
            k.add(box('roller_arm', (x_in - HX, 0.07, 0.08), (s * (HX + (x_in - HX) / 2), y, z)), 'paint')
            k.add(cyl('roller_axle', 0.028, 0.2, (s * TX, y, z), axis='X', segs=6), 'steel')


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Track guards (front extensions over the sprockets, rear over the idlers), tools, lights."""
    gz = F + 0.006
    top = [(-2.52, 0.97), (-2.40, gz), (2.36, gz), (2.67, 0.80)]
    prof = top + [(y, z - 0.008) for y, z in reversed(top)]
    for s in (-1, 1):
        x0, x1 = (SX - 0.012, FX) if s > 0 else (-FX, -SX + 0.012)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        # in front of and behind the superstructure the guard reaches in to the hull side
        fr = [(1.94, gz), (2.36, gz), (2.67, 0.80), (2.67, 0.792), (2.36, gz - 0.008), (1.94, gz - 0.008)]
        rr = [(-2.52, 0.97), (-2.40, gz), (-2.38, gz), (-2.38, gz - 0.008), (-2.40, gz - 0.008), (-2.52, 0.962)]
        for p in (fr, rr):
            ix0, ix1 = (HX - 0.01, SX - 0.01) if s > 0 else (-SX + 0.01, -HX + 0.01)
            k.add(prism('guard_in', p, ix0, ix1, 'X'), 'paint')
        # inner closing plate between the glacis edge and the guard
        fill = [(1.95, F), (2.36, gz - 0.008), (2.408, 0.84 + 0.0)]
        k.add(prism('guard_web', fill, s * HX - 0.006, s * HX + 0.006, 'X'), 'paint')
        lip = top + [(y, z - 0.05) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.006) if s > 0 else (-FX - 0.006, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        for y in (-1.8, -0.6, 0.6, 1.8):
            k.add(box('guard_bracket', (0.3, 0.025, 0.05), (s * (SX + 0.15), y, gz - 0.035)), 'paint')
        # front mud flap hinged at the end of the guard
        k.add(box('mudflap', (FX - HX - 0.02, 0.012, 0.12), (s * (HX + FX) / 2, 2.67, 0.735), rot=(math.radians(-12), 0, 0)), 'paint')
        T.headlight(k, (s * 1.3, 2.12, gz + 0.145), r=0.08, depth=0.13)
    # Left guard: fire extinguisher, shovel, axe, jack
    k.add(cyl('extinguisher', 0.055, 0.5, (-1.3, 1.62, gz + 0.057), axis='Y', segs=12, bev=0.01), 'paint')
    k.add(cyl('extinguisher_head', 0.03, 0.08, (-1.3, 1.91, gz + 0.057), axis='Y', segs=8), 'brass')
    for y in (1.47, 1.77):
        T.clamp(k, (-1.3, y, gz + 0.005), (0, 1, 0), (0, 0, 1), 0.12)
    T.tool_shovel(k, (-1.32, 0.15, gz + 0.025), along=(0, 1, 0))
    T.tool_axe(k, (-1.28, -0.95, gz + 0.02), along=(0, 1, 0))
    T.tool_jack(k, (-1.25, -1.62, gz), along=(0, -1, 0))
    k.add(box('jack_block', (0.15, 0.26, 0.08), (-1.33, -2.22, gz + 0.04), bev=0.008), 'wood')
    T.clamp(k, (-1.33, -2.22, gz + 0.04), (0, 1, 0), (0, 0, 1), 0.05)
    # Right guard: crowbar, sledge, wire cutters' box (stowage box), tow cable
    T.tool_crowbar(k, (1.36, -0.55, gz + 0.02), along=(0, 1, 0), length=1.4)
    T.tool_sledge(k, (1.26, 0.95, gz + 0.02), along=(0, 1, 0))
    T.stowage_box(k, (1.29, -1.95, gz + 0.11), (0.26, 0.6, 0.21), straps=0)
    k.add(box('box_l', (0.26, 0.6, 0.21), (1.29, -1.95, gz + 0.11)), 'paint', lod=1)
    # Tail lamp on the left rear guard
    k.add(box('tail_lamp', (0.08, 0.06, 0.08), (-1.3, -2.45, gz + 0.06), bev=0.008), 'paint')
    k.add(box('tail_lens', (0.05, 0.006, 0.04), (-1.3, -2.482, gz + 0.065)), 'glass')
    k.add(rod('tail_stem', (-1.3, -2.45, 0.955), (-1.3, -2.45, gz + 0.02), 0.01, segs=6), 'paint')

    # Antenna: base on the right superstructure side behind the turret, the 2 m rod lowered into its trough
    ax, ay, az = SX + 0.07, -0.95, ROOF - 0.07
    k.add(box('ant_bracket', (0.08, 0.12, 0.1), (SX + 0.035, ay, az), bev=0.006), 'paint')
    k.add(cyl('ant_base', 0.05, 0.08, (ax, ay, az + 0.04), axis='Z', segs=12, bev=0.006), 'paint')
    k.add(cyl('ant_insul', 0.028, 0.07, (ax, ay, az + 0.115), axis='Z', segs=8), 'dark')
    k.add(rod('antenna', (ax, ay, az + 0.13), (ax, ay + 2.0, az + 0.06), 0.007, segs=5), 'steel')
    for y in (-0.6, 0.15, 0.85):
        k.add(box('trough_bracket', (0.08, 0.03, 0.03), (SX + 0.035, y, az + 0.02)), 'paint')
    trough = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.045), (0.05, 0.045), (0.05, 0.01), (0.01, 0.01), (0.01, 0.045), (0.0, 0.045)]
    k.add(prism('ant_trough', [(ax - 0.03 + x, az + 0.025 + z) for x, z in trough], -0.85, 1.1, 'Y'), 'paint')


# ------------------------------------------------------------------------------------------------
# Turret
# ------------------------------------------------------------------------------------------------
Z0 = TUR.z + 0.02  # bottom of the turret walls
H = 0.56           # wall height
YF, YC, YS, YR = 0.90, 0.58, -0.58, -0.96   # front plate, cheek/side corner, side/rear corner, rear plates
XF, XS, XR = 0.70, 0.935, 0.62
CUP = V((0.0, -0.83))  # cupola centre (plan, turret-local)
CUP_R = 0.29           # rear bulge radius
MANTLET_R = 0.25       # radius of the internal mantlet's face about the trunnions
SLOPE = {'front': 15, 'cheek': 22, 'side': 22, 'corner': 22, 'rear': 18}
# base edges (counter-clockwise from above), each a line with its slope; the arc closes between 'rear' plates
EDGES = [((XF, YF), (-XF, YF), 'front'), ((-XF, YF), (-XS, YC), 'cheek'), ((-XS, YC), (-XS, YS), 'side'),
         ((-XS, YS), (-XR, YR), 'corner'), ((-XR, YR), (0.0, YR), 'rear'), ((0.0, YR), (XR, YR), 'rear'),
         ((XR, YR), (XS, YS), 'corner'), ((XS, YS), (XS, YC), 'side'), ((XS, YC), (XF, YF), 'cheek')]


def _line(e, z):
    p0, p1, kind = e
    p0, p1 = V(p0), V(p1)
    d = (p1 - p0).normalized()
    nin = V((-d.y, d.x))
    off = z * math.tan(math.radians(SLOPE[kind]))
    return p0 + nin * off, d


def _isect(l1, l2):
    (p1, d1), (p2, d2) = l1, l2
    den = d1.x * d2.y - d1.y * d2.x
    t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den
    return p1 + d1 * t


def plan(z, arc_n=10):
    """Turret plan polygon at height z above the wall bottom: straight sloped walls and the vertical rear bulge."""
    L = [_line(e, z) for e in EDGES]
    pts = []
    for i in range(4):  # front-right corner .. left rear corner
        pts.append(_isect(L[i - 1], L[i]))
    pts.append(_isect(L[3], L[4]))
    yl = L[4][0].y  # rear plate line (horizontal)
    dx = math.sqrt(max(0.0, CUP_R ** 2 - (yl - CUP.y) ** 2))
    a0 = math.atan2(yl - CUP.y, -dx)  # left end, 90..270 deg; go round the back (-90 deg) to the mirrored right end
    if a0 > 0:
        a0 -= TAU
    a1 = -math.pi - a0
    for i in range(arc_n + 1):
        a = a0 + (a1 - a0) * i / arc_n
        pts.append(V((CUP.x + CUP_R * math.cos(a), CUP.y + CUP_R * math.sin(a))))
    pts.append(_isect(L[5], L[6]))
    pts.append(_isect(L[6], L[7]))
    pts.append(_isect(L[7], L[8]))
    return pts


def turret_shell(name, lod=False):
    """Walls (open at the front plate, which is built separately with the mantlet opening), bottom and top."""
    base, top = plan(0.0), plan(H)
    bm = bmesh.new()
    b = [bm.verts.new((TUR.x + p.x, TUR.y + p.y, Z0)) for p in base]
    t = [bm.verts.new((TUR.x + p.x, TUR.y + p.y, Z0 + H)) for p in top]
    n = len(b)
    bm.faces.new(list(reversed(b)))
    bm.faces.new(t)
    for i in range(n):
        j = (i + 1) % n
        if i == 0 and not lod:
            continue
        bm.faces.new((b[i], b[j], t[j], t[i]))
    # the wall quads at the joints with the cupola bulge are twisted: split every one along the same diagonal so the
    # shell and its inset liner are triangulated alike (left to the exporter, the liner poked through the shell there)
    walls = [f for f in bm.faces if len(f.verts) == 4]
    bmesh.ops.triangulate(bm, faces=walls, quad_method='FIXED')
    ob = mk(name, bm)
    return ob, base, top


def turret(k):
    RT = k.rivets_turret
    shell, base, top = turret_shell('turret_shell')
    # bevel the roof and floor edges only: at 50 degrees the bevel also caught the concave joint of the side walls
    # with the cupola bulge and folded faces inside out there
    k.add(T.bevel(shell, 0.01, angle=62), 'paint', group='turret')
    # the shell is open behind the front plate: a dark core 12 mm inside it closes the view into the turret through
    # the plate joints (they read as dark seams instead of see-through gaps). The core is a solid facing outward,
    # closed at the front round the mantlet opening, where it joins the dark tunnel behind the opening, so the only
    # faces that point inward are those of the tunnel itself (an inward-facing liner here was flagged as inverted).
    ff = wall_frame(base[0], base[1], SLOPE['front'], Z0)
    fl = H / math.cos(math.radians(SLOPE['front']))
    core, _, _ = turret_shell('turret_core')
    bm = bmesh.new()
    bm.from_mesh(core.data)
    zt = max(v.co.z for v in bm.verts)
    zb = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        d = V((v.co.x - TUR.x, v.co.y - TUR.y, 0))
        if d.length > 0.02:
            v.co -= d.normalized() * 0.012
        if v.co.z > zt - 1e-6:
            v.co.z -= 0.012
        elif v.co.z < zb + 1e-6:  # clear of the shell's bevelled floor edge too
            v.co.z += 0.012
    bm.verts.ensure_lookup_table()
    nb = len(base)
    outer = [bm.verts[0], bm.verts[1], bm.verts[nb + 1], bm.verts[nb]]  # front wall: base 0, base 1, top 1, top 0
    pn = (outer[1].co - outer[0].co).cross(outer[3].co - outer[0].co).normalized()
    pz0 = outer[0].co.copy()
    zg0 = 0.30 / math.cos(math.radians(SLOPE['front']))  # gun axis on the front plate (as below)
    o0c, o1c = XF - 0.66 / 2, XF + 0.66 / 2
    hole = []
    for a, b in ((o0c, zg0 - 0.165), (o1c, zg0 - 0.165), (o1c, zg0 + 0.19), (o0c, zg0 + 0.19)):
        p0 = ff.p(a, b, 0.0)
        h = (pz0 - p0).dot(pn) / ff.n.dot(pn)
        assert -0.035 < h < 0.0, f'core front {h:.4f} m from the plate face: not inside the 35 mm plate'
        # the hole's rim is the front edge of the dark tunnel behind the opening (35 mm in, at the back of the
        # plate), so the core and the tunnel join without a gap; the core's front slopes to it inside the plate
        hole.append(bm.verts.new(ff.p(a, b, -0.035)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((outer[i], outer[j], hole[j], hole[i]))
    bm.normal_update()
    bm.to_mesh(core.data)
    bm.free()
    k.add(core, 'dark', group='turret')
    sl, _, _ = turret_shell('turret_shell_l', lod=True)
    k.add(sl, 'paint', group='turret', lod=1)

    # front plate with the mantlet opening (four pieces) and the vision flaps either side

    def fa(P):  # plan point at height z -> frame (a, b)
        return (V((TUR.x + P.x, TUR.y + P.y, 0)) - V((ff.o.x, ff.o.y, 0))).dot(ff.u)
    a_r0, a_l0 = fa(base[0]), fa(base[1])
    a_r1, a_l1 = fa(top[0]), fa(top[1])

    def ar(bb):
        return a_r0 + (a_r1 - a_r0) * bb / fl

    def al(bb):
        return a_l0 + (a_l1 - a_l0) * bb / fl
    zg = 0.30                                   # gun axis above the wall bottom
    bg = zg / math.cos(math.radians(SLOPE['front']))
    ac = XF                                     # frame a of the centre line (u = -X from the front-right corner)
    # mantlet opening: only as low as the barrel collar needs at full depression (-10 deg), so the cylindrical mantlet,
    # which curves away behind the 15 deg plate, does not leave a deep dark slot under the gun
    ow = 0.66
    b0, b1 = bg - 0.165, bg + 0.19
    oh = b1 - b0
    o0, o1 = ac - ow / 2, ac + ow / 2
    # the plate laps 8 mm over the side walls and below the shell's floor edge, so the bevelled joints never open
    # a view into the (open-fronted) shell
    lap = 0.008

    def arx(bb):
        return ar(bb) - lap

    def alx(bb):
        return al(bb) + lap
    pieces = [[(arx(-lap), -lap), (alx(-lap), -lap), (alx(b0), b0), (arx(b0), b0)],
              [(arx(b1), b1), (alx(b1), b1), (alx(fl), fl), (arx(fl), fl)],
              [(o1, b0), (alx(b0), b0), (alx(b1), b1), (o1, b1)],
              [(arx(b0), b0), (o0, b0), (o0, b1), (arx(b1), b1)]]
    for p in pieces:
        k.add(ff.plate('turret_front', p, 0.035, h=0.0, bev=0.004), 'paint', group='turret')
    # dark tunnel behind the opening (seen past the mantlet)
    bm = bmesh.new()
    corners = ((o0, b0), (o1, b0), (o1, b1), (o0, b1))
    v0 = [bm.verts.new(ff.p(x, y, -0.035)) for x, y in corners]
    v1 = [bm.verts.new(ff.p(x, y, -0.2)) for x, y in corners]
    for i in (0, 2):  # top and bottom: dark (the turret interior over and under the mantlet)
        j = (i + 1) % 4
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bm.faces.new(v1)
    k.add(T.mark_cavity(mk('opening', bm)), 'dark', group='turret')
    # the opening's side walls are the mantlet's painted cheek plates: they show in the wedge where the drum curves
    # away behind the plate, which read as two dark slivers beside the mantlet when they were left dark
    bm = bmesh.new()
    v0 = [bm.verts.new(ff.p(x, y, -0.035)) for x, y in corners]
    v1 = [bm.verts.new(ff.p(x, y, -0.2)) for x, y in corners]
    for i in (1, 3):
        j = (i + 1) % 4
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    k.add(T.mark_cavity(mk('opening_cheeks', bm)), 'paint', group='turret')
    # rain guard over the opening
    k.add(ff.plate('rain_guard', rect(ow + 0.1, 0.045, ac, b1 + 0.03), 0.012, h=0.014, bev=0.003), 'paint', group='turret')
    for sgn in (-1, 1):
        T.vision_slit(k, ff.p(ac + sgn * 0.48, bg + 0.03), ff.u, ff.v, 0.09, 0.02, frame=0.03, group='turret')

    # roof plate
    rf = Frame(V((TUR.x, TUR.y, Z0 + H)), (1, 0, 0), (0, 1, 0))
    roof = T.offset_poly([(p.x, p.y) for p in top], 0.008)
    k.add(rf.plate('turret_roof', roof, 0.02, h=0.014, bev=0.004), 'paint', group='turret')

    # side doors (two leaves; vision flap in the front leaf), white crosses behind them
    for s in (-1, 1):
        ei = 7 if s > 0 else 2
        (p0, p1, kind) = EDGES[ei]
        f = wall_frame(p0, p1, SLOPE['side'], Z0)

        def ay(y):
            return (y - YS) if s > 0 else (YC - y)
        hb = 0.27 / math.cos(math.radians(SLOPE['side']))
        dw, dh = 0.285, 0.4
        yf, yr = 0.30, 0.0
        # front leaf: the vision flap takes the place of the grab handle
        hatch(k, f, ay(yf), hb, dw, dh, hinge_side='right' if s > 0 else 'left', lift=0.015, group='turret', chamfer=0.02,
              handle=False)
        hatch(k, f, ay(yr), hb, dw, dh, hinge_side='left' if s > 0 else 'right', lift=0.015, group='turret', chamfer=0.02)
        T.vision_slit(k, f.p(ay(yf), hb + 0.08, 0.03), f.u, f.v, 0.12, 0.02, frame=0.025, group='turret')
        k.add(f.plate('door_seam', rect(0.595, 0.415, ay(0.15), hb), 0.01, h=0.004), 'dark', group='turret')
        cross(k, f, ay(-0.34), hb, 0.27, 0.065, 0.004, group='turret')
        cross(k, f, ay(-0.34), hb, 0.27, 0.065, 0.006, group='turret', lod=1)
        # pistol port in the rear corner plate
        ci = 6 if s > 0 else 3
        (q0, q1, _) = EDGES[ci]
        cf = wall_frame(q0, q1, SLOPE['corner'], Z0)
        L = (V(q1) - V(q0)).length
        k.add(lathe('pistol_port', [(0, 0.055), (0.02, 0.055), (0.03, 0.04), (0.03, 0)], axis='Y', segs=12), 'paint', group='turret',
              xform=(cf.p(L / 2, 0.3, 0.0), cf.n, cf.v))

    # commander's cupola (early pattern): drum with six vision slits, split hatch
    cz = Z0 + H + 0.014
    cp = V((TUR.x + CUP.x, TUR.y + CUP.y, cz))
    drum = lathe('cupola', [(-0.02, 0.0), (-0.02, 0.29), (0.02, 0.29), (0.03, 0.262), (0.145, 0.262), (0.15, 0.276), (0.172, 0.276),
                            (0.176, 0.25), (0.176, 0.0)], axis='Z', segs=24, loc=cp)
    k.add(drum, 'paint', group='turret')
    for i in range(6):
        a = math.pi / 2 + TAU * i / 6
        d = V((math.cos(a), math.sin(a), 0))
        k.add(box('cupola_slit', (0.1, 0.03, 0.028), (0, 0, 0)), 'dark', group='turret', xform=(cp + d * 0.256 + V((0, 0, 0.088)), d, V((0, 0, 1))))
        k.add(box('slit_brow', (0.13, 0.02, 0.012), (0, 0, 0)), 'paint', group='turret',
              xform=(cp + d * 0.27 + V((0, 0, 0.115)), d, V((0, 0, 1))))
    for sx in (-1, 1):
        pts = [(sx * 0.006, -0.235)] + [(sx * 0.235 * math.sin(math.radians(t)), -0.235 * math.cos(math.radians(t))) for t in range(15, 180, 15)] + [(sx * 0.006, 0.235)]
        hf = Frame(cp + V((0, 0, 0.176)), (1, 0, 0), (0, 1, 0))
        k.add(hf.plate('cupola_hatch', pts, 0.022, h=0.022, bev=0.004), 'paint', group='turret')
        k.add(rod('cupola_hinge', cp + V((sx * 0.25, -0.07, 0.19)), cp + V((sx * 0.25, 0.07, 0.19)), 0.016, segs=6), 'paint', group='turret')
        k.add(box('cupola_handle', (0.012, 0.12, 0.012), cp + V((sx * 0.06, 0, 0.206))), 'steel', group='turret')
    k.add(cyl('cupola_l', 0.28, 0.2, cp + V((0, 0, 0.09)), axis='Z', segs=10), 'paint', group='turret', lod=1)

    # roof fittings: signal port (right front), ventilator (left front), lifting hooks
    k.add(lathe('signal_port', [(0, 0.085), (0.025, 0.085), (0.032, 0.07), (0.035, 0.0)], axis='Z', segs=16,
                loc=rf.p(0.34, 0.42, 0.014)), 'paint', group='turret')
    k.add(rod('signal_hinge', rf.p(0.42, 0.38, 0.045), rf.p(0.42, 0.46, 0.045), 0.012), 'paint', group='turret')
    vent = lathe('vent', [(0, 0.1), (0.02, 0.1), (0.035, 0.085), (0.06, 0.07), (0.07, 0.04), (0.072, 0)], axis='Z', segs=16,
                 loc=rf.p(-0.3, 0.45, 0.014))
    k.add(vent, 'paint', group='turret')
    for x, y in ((-0.5, 0.62), (0.5, 0.62), (-0.55, -0.45), (0.55, -0.45)):
        T.lifting_eye(k, rf.p(x, y, 0.014), group='turret')


def gun(k):
    """Internal mantlet (cylindrical, about the trunnions) with the 3.7 cm KwK 36 and two MG 34."""
    G = k.gun_origin
    RM = MANTLET_R
    k.add(T.segment_prism('mantlet_drum', G, RM, math.radians(-70), math.radians(70), 0.78, segs=14), 'paint', group='mantlet')
    for a in (-35, 35):
        ar = math.radians(a)
        for x in (-0.3, 0.3):
            k.rivets_gun.add(G + V((x, RM * math.cos(ar), RM * math.sin(ar))), (0, math.cos(ar), math.sin(ar)), r=0.013)
    # barrel: protective sleeve where it leaves the mantlet, tapered tube, plain muzzle, bore
    L = SPEC['barrelLength']
    prof = T.barrel_profile(L, 0.04, 0.033, sleeve=(0.24, 0.066), start=0.2, bore=0.0185, swell=0.004)
    k.add(lathe('barrel', prof, axis='Y', segs=18, loc=G), 'paint', group='barrel')
    k.add(lathe('collar', [(0.2, 0.0), (0.2, 0.078), (0.3, 0.078), (0.31, 0.07), (0.31, 0.0)], axis='Y', segs=18, loc=G), 'paint', group='mantlet')
    k.add(cyl('bore', 0.0185, 0.004, G + V((0, L - 0.085, 0)), axis='Y', segs=10), 'dark', group='barrel')
    k.add(lathe('barrel_l', [(0.2, 0.066), (0.44, 0.066), (0.45, 0.04), (L, 0.035)], axis='Y', segs=6, loc=G, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (0.7, 0.1, 0.36), G + V((0, RM - 0.04, 0))), 'paint', group='barrel', lod=1)
    # two coaxial MG 34 on the right, in armoured sleeves
    for x in (0.155, 0.255):
        m = G + V((x, 0, -0.01))
        k.add(lathe('mg_sleeve', [(0.2, 0), (0.2, 0.034), (0.31, 0.034), (0.325, 0.026), (0.325, 0)], axis='Y', segs=10, loc=m), 'paint', group='mantlet')
        k.add(lathe('mg_muzzle', [(0.32, 0.0), (0.32, 0.013), (0.355, 0.013), (0.355, 0.006), (0.345, 0.006), (0.345, 0)], axis='Y', segs=8, loc=m), 'dark', group='mantlet')
    k.mg_muzzle = G + V((0.155, 0.355, -0.01))
    # gunner's sight aperture on the left
    s = G + V((-0.16, 0, 0.035))
    k.add(lathe('sight', [(0.25, 0), (0.25, 0.034), (0.3, 0.034), (0.3, 0.02), (0.29, 0.02), (0.29, 0)], axis='Y', segs=12, loc=s), 'paint', group='mantlet')
    k.add(cyl('sight_glass', 0.02, 0.004, s + V((0, 0.292, 0)), axis='Y', segs=10), 'dark', group='mantlet')
    k.muzzle = G + V((0, L, 0))


# ------------------------------------------------------------------------------------------------
# Running gear: kit wheels/rollers/tracks, Pz III sprocket and idler replaced by holed dished discs
# ------------------------------------------------------------------------------------------------
def _mirror(objs, side):
    if side == 'L':
        for o in objs:
            o.scale.x = -1
            W.select_only(o)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return objs


def replace_sprocket_idler(k, sp, idl, sgap, sw, igap, iw):
    for side, sx in (('L', -1), ('R', 1)):
        for nm in (f'sprocket_{side}', f'idler_{side}'):
            ob = bpy.data.objects[nm]
            k.spinners.remove(ob)
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.meshes.remove(me)
        x = sx * TX
        # sprocket: two 21-tooth rings, spacer drum, dished outer disc with 8 holes, hub with bolts
        sp_y, sp_z, rp, n = sp
        parts = []
        for s in (-1, 1):
            ring = T.sprocket_ring(f'spr{side}{s}', rp, n, sw, sgap / 2 if s > 0 else -sgap / 2 - sw, tip=0.006, root=0.034, inner=0.075,
                                   caps=(True, True), bore=True)
            W.assign(ring, k.mats['paint'])
            parts.append(ring)
        drum = T.revolve('spr_drum', [(-sgap / 2, rp - 0.07), (sgap / 2, rp - 0.07), (sgap / 2, rp - 0.078), (-sgap / 2, rp - 0.078),
                                      (-sgap / 2, rp - 0.0702)],
                         segs=24, axis='X', closed=False)  # a tube with its bore (seen through the disc holes)
        W.assign(drum, k.mats['paint'])
        parts.append(drum)
        xo = sgap / 2 + sw * 0.6
        d = holed_disc('spr_disc', 0.13, rp - 0.068, xo, 0.012, 8, (0.13 + rp - 0.068) / 2, 0.048, m=2, dish=0.045)
        W.assign(d, k.mats['paint'])
        parts.append(d)
        xd = -sgap / 2 - sw * 0.5
        di = T.revolve('spr_disc_in', [(xd - 0.005, 0.13), (xd - 0.005, rp - 0.068), (xd + 0.005, rp - 0.068), (xd + 0.005, 0.13)],
                       segs=20, axis='X', closed=False)
        W.assign(di, k.mats['dark'])
        parts.append(di)
        xh = xo + 0.045
        hub = T.revolve('spr_hub', [(-sgap / 2 - sw, 0.0), (-sgap / 2 - sw, 0.13), (xh, 0.13), (xh + 0.012, 0.118), (xh + 0.05, 0.1),
                                  (xh + 0.065, 0.07), (xh + 0.075, 0.0)], segs=14, axis='X', closed=False)
        W.assign(hub, k.mats['paint'])
        parts.append(hub)
        bolts = T.Rivets(r=0.013, h=0.01, segs=6)
        for q in range(8):
            a = TAU * (q + 0.5) / 8
            bolts.add((xh + 0.012, 0.115 * math.cos(a), 0.115 * math.sin(a)), (1, 0, 0))
        bo = bolts.build('spr_bolts')
        W.assign(bo, k.mats['paint'])
        parts.append(bo)
        k.spinner(f'sprocket_{side}', _mirror(parts, side), (x, sp_y, sp_z), rp)
        # idler: two steel-rimmed dished discs with eight holes each, hub cap on the outer one
        iy, iz, ir = idl
        parts = []
        for s in (-1, 1):
            x0 = igap / 2 if s > 0 else -igap / 2 - iw
            rim = T.revolve('idl_rim', [(x0, ir - 0.04), (x0 + 0.008, ir), (x0 + iw - 0.008, ir), (x0 + iw, ir - 0.04),
                                        (x0 + iw - 0.006, ir - 0.046), (x0 + 0.006, ir - 0.046), (x0, ir - 0.0402)], segs=22, axis='X', closed=False)
            W.assign(rim, k.mats['paint'])
            parts.append(rim)
            if s > 0:
                dsk = holed_disc('idl_disc', 0.09, ir - 0.035, x0 + iw * 0.6, 0.012, 8, (0.09 + ir - 0.035) / 2, 0.05, m=2, dish=0.04)
            else:
                xd = x0 + iw * 0.5
                dsk = T.revolve('idl_disc_in', [(xd - 0.005, 0.09), (xd - 0.005, ir - 0.035), (xd + 0.005, ir - 0.035), (xd + 0.005, 0.09)],
                                segs=20, axis='X', closed=False)
            W.assign(dsk, k.mats['paint'] if s > 0 else k.mats['dark'])
            parts.append(dsk)
        xh = igap / 2 + iw * 0.6 + 0.04
        hub = T.revolve('idl_hub', [(-igap / 2 - iw, 0.0), (-igap / 2 - iw, 0.09), (xh, 0.09), (xh + 0.03, 0.075), (xh + 0.05, 0.045),
                                  (xh + 0.055, 0.0)], segs=12, axis='X', closed=False)
        W.assign(hub, k.mats['paint'])
        parts.append(hub)
        k.spinner(f'idler_{side}', _mirror(parts, side), (x, iy, iz), ir)


def build():
    k = PzKit('pz3e', SPEC, paint=0x4b4f4d)
    k.mats['decal_cross'] = W.plain_material('decal_cross', lin(0xdedcd2), rough=0.85)
    k.turret_origin = TUR.copy()
    zg = 0.30
    yg = YF - zg * math.tan(math.radians(SLOPE['front'])) - 0.014 - MANTLET_R
    k.gun_origin = V((0, TUR.y + yg, Z0 + zg))
    t = TRACK_T
    wheels = [(y, WHEEL_Z, WHEEL_R) for y in WHEEL_Y]
    sp = (2.22, 0.56, 0.12 / (2 * math.sin(math.pi / 21)), 21)
    idl = (-2.28, 0.58, 0.29)
    ztop_s, ztop_i = sp[1] + sp[2], idl[1] + idl[2] + t / 2
    rollers = []
    rr = 0.135
    for y in (1.25, 0.0, -1.25):
        zl = ztop_i + (ztop_s - ztop_i) * (y - idl[0]) / (sp[0] - idl[0])
        rollers.append((y, zl + 0.006 - t / 2 - rr, rr))
    hull(k)
    suspension(k, rollers)
    guards(k)
    turret(k)
    gun(k)
    g = dict(track_x=TX, track_w=0.38, pitch=0.12, thick=t, horn=(0.05, 0.075), grouser=GROUSER,
             wheels=wheels, wheel_w=0.095, wheel_gap=0.08, wheel_tyre=0.045, wheel_segs=16,
             sprocket=sp, sprocket_w=0.035, sprocket_gap=0.08, idler=idl, idler_w=0.055, idler_gap=0.08,
             rollers=rollers, roller_w=0.055, roller_gap=0.08, roller_tyre=0.028, sag=0.012)
    k.running_gear(g)
    replace_sprocket_idler(k, sp, idl, g['sprocket_gap'], g['sprocket_w'], g['idler_gap'], g['idler_w'])
    return k.finish(lod1_ratio=1.0)


# ------------------------------------------------------------------------------------------------
# Previews (German dark grey with brown patches instead of the kit's Polish camouflage)
# ------------------------------------------------------------------------------------------------
VIEWS = {
    'front': ((0, 16, 1.2), (0, 0, 1.2), 3.4, 50),
    'back': ((0, -16, 1.2), (0, 0, 1.2), 3.4, 50),
    'left': ((-16, 0, 1.2), (0, 0, 1.2), 6.0, 50),
    'right': ((16, 0, 1.2), (0, 0, 1.2), 6.0, 50),
    'top': ((0, 0.001, 18), (0, 0, 0), 8.4, 50),
    'q_front': ((6.6, 7.6, 3.7), (0, 0.2, 0.95), None, 50),
    'q_rear': ((-6.8, -7.4, 3.9), (0, -0.3, 0.95), None, 50),
    'gear': ((4.3, 0.5, 0.55), (1.2, 0.0, 0.45), None, 35),
    'sprocket': ((3.2, 4.1, 1.0), (1.2, 2.1, 0.55), None, 35),
    'turret': ((2.7, 3.8, 3.4), (0, 0.35, 2.0), None, 50),
    'mantlet': ((0.9, 3.6, 2.15), (0, 0.9, 1.95), None, 50),
    'deck': ((-2.3, -4.8, 3.9), (0, -1.4, 1.6), None, 50),
    'low_front': ((-3.2, 6.2, 0.7), (0, 0.6, 1.0), None, 50),
    'rear_low': ((2.0, -5.2, 1.1), (0, -2.4, 0.8), None, 50),
    'side_close': ((4.5, 0.6, 1.7), (1.1, 0.4, 1.3), None, 50),
}


def previews(path, out, views=None, lod1=False):
    orig = T.camo_material

    def german(colors=None, scale=0.55):
        return orig(colors=(0x4b4f4d, 0x4b4f4d, 0x4a3f33), scale=scale)
    T.camo_material = german
    T.render_previews(path, out, views=['front'])
    if lod1:  # show the distance meshes instead of the detailed ones
        for o in bpy.context.scene.objects:
            if o.type == 'MESH' and o.name not in ('Plane',):
                o.hide_render = not (o.name.endswith('_lod1') or o.name.startswith('Plane'))
    for m in bpy.data.materials:  # render_previews renames the colour attribute to 'Col' for its camouflage material
        if m.node_tree:
            for nd in m.node_tree.nodes:
                if nd.type == 'VERTEX_COLOR':
                    nd.layer_name = 'Col'
                elif nd.type == 'ATTRIBUTE' and nd.attribute_name != 'Col':
                    nd.attribute_name = 'Col'
    scn = bpy.context.scene
    cam = scn.camera
    for name in (views or list(VIEWS)):
        loc, tgt, ortho, lens = VIEWS[name]
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho
        cam.data.lens = lens
        cam.location = loc
        cam.rotation_euler = (V(tgt) - V(loc)).to_track_quat('-Z', 'Y').to_euler()
        scn.render.resolution_x, scn.render.resolution_y = (1200, 800)
        scn.render.filepath = os.path.join(out, f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scn.render.filepath)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        previews(path, out, views, lod1='--lod1' in argv)
