"""Panzerkampfwagen IV Ausf. C (Sd.Kfz. 161), 1939: German medium (support) tank with the short 7.5 cm gun.

Ausf. B/C hull: lower hull (tub) between the tracks with the stepped nose (lower nose plate, near-vertical upper
nose plate with the towing eyes, shallow glacis with the two brake access hatches) and the superstructure on top
of it with the STRAIGHT 30 mm front plate of the B/C (no hull MG: the driver's Fahrersehklappe 30 with the KFF 2
ports on the left, the radio operator's vision flap and pistol port on the right), vision flaps in the sides,
the driver's and radio operator's roof hatches, the engine deck with its two-piece engine hatch and the
radiator / fan hatches with armoured louvres either side; on the rear the big transverse silencer, the small
auxiliary-generator silencer and the smoke-candle rack.

Turret: offset 66.5 mm to the left of the centre line, sloped walls, two-piece side doors, vision flaps either
side of the internal mantlet (Ausf. A-C: the drum-shaped internal mantlet behind the front plate, with the coax
MG 34 port on its right and the gunner's sight port on its left), the Ausf. B/C commander's cupola (five vision
blocks) on the rear centre line over the rear bulge, signal port and ventilator on the roof. Gun: 7.5 cm KwK 37
L/24.

Running gear per side: eight 470 mm rubber-tyred twin road wheels in four leaf-spring bogies (two bell-crank
arms on a hull bracket, a quarter-elliptic spring pack over them), four return rollers, front drive sprocket,
rear idler, 380 mm track of 120 mm pitch. Paint: dark grey (the game applies the camouflage scheme); markings:
plain white crosses of the Polish campaign on the superstructure sides and the rear, turret number on the
turret sides.

Extra empties (crew eye points, ignored by the game unless it looks for them): cam_driver (top level, behind
the driver's visor), cam_gunner (child of `gun`, at the sight), cam_commander (child of `turret`, in the cupola).

Run: blender -b --factory-startup --python tools/blender/tanks/pz4c.py [-- --preview <dir> [--views a,b]]
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector as V  # noqa: E402

import pz3e as P3  # noqa: E402  (generic helpers: hatch, cross, holed_disc, PzKit wheels, sprocket/idler)
import tank_lib as T  # noqa: E402
import wlib as W  # noqa: E402
from tank_lib import Frame, box, cyl, edge_plate, lathe, prism, rect, rod, side_frame  # noqa: E402

TAU = 2 * math.pi
SPEC = dict(length=5.92, width=2.83, height=2.68, turret=(1.8, 1.98, 0.92), turretForward=0.65, barrelLength=1.8)

BELLY = 0.40    # hull bottom (400 mm ground clearance)
F = 1.15        # superstructure floor over the tracks = track-guard level
ROOF = 1.74     # hull roof
HX = 0.87       # half width of the lower hull between the tracks
SX = 1.04       # half width of the superstructure
TX = 1.225      # track centre line (2.45 m tread, 380 mm track, outer edge at 1.415)
FX = 1.415      # outer edge of the track guards (2.83 m overall width)
TUR = V((-0.0665, SPEC['turretForward'], ROOF))  # turret ring centre, offset to the left

# lower hull side profile (y, z): belly, lower nose plate, upper nose plate, glacis, top, rear plates
LOW = [(-2.42, BELLY), (2.28, BELLY), (2.80, 0.66), (2.84, 0.96), (2.36, F), (-2.74, F), (-2.76, 0.64)]
# superstructure side profile: straight front plate (Ausf. B/C, 9 deg), flat roof and engine deck, sloped rear plate
SUP = [(2.36, F), (2.31, ROOF), (-2.48, ROOF), (-2.74, F)]

WHEEL_R = 0.235                         # 470 mm road wheels
BOGIE_Y = [1.42, 0.41, -0.61, -1.62]    # four bogies per side
BOGIE_DY = 0.24                         # wheel offset from the bogie centre
WHEEL_Y = [y + d for y in BOGIE_Y for d in (BOGIE_DY, -BOGIE_DY)]
TRACK_T = 0.03
GROUSER = 0.015
WHEEL_Z = GROUSER + TRACK_T + WHEEL_R
SPROCKET = (2.45, 0.66, 0.12 / (2 * math.sin(math.pi / 20)), 20)
IDLER = (-2.46, 0.60, 0.27)

P3.TX = TX  # replace_sprocket_idler places the parts on the pz3e track line


def mk(name, bm):
    return P3.mk(name, bm)


def wall_frame(p0, p1, slope_deg, z0):
    p0, p1 = V((p0[0], p0[1], 0)), V((p1[0], p1[1], 0))
    e = (p1 - p0).normalized()
    nout = V((e.y, -e.x, 0))
    s = math.radians(slope_deg)
    v = -nout * math.sin(s) + V((0, 0, 1)) * math.cos(s)
    return Frame(V((TUR.x + p0.x, TUR.y + p0.y, z0)), e, v)


# seven-segment style digits as flat white quads (they ride on the turret, where textured decals would lose their UVs)
SEGS = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc',
        '8': 'abcdefg', '9': 'abcdfg'}


def number(k, f, a, b, text, h, lift, group='turret', lod=0):
    """Tactical number centred at (a, b) on Frame f (u to the right as seen from outside), digits h tall."""
    w, t = 0.55 * h, 0.16 * h
    gap = 0.3 * h
    total = len(text) * w + (len(text) - 1) * gap
    bm = bmesh.new()
    for i, ch in enumerate(text):
        x0 = a - total / 2 + i * (w + gap)
        y0 = b - h / 2
        segs = {'a': (x0, y0 + h - t, x0 + w, y0 + h), 'g': (x0, y0 + h / 2 - t / 2, x0 + w, y0 + h / 2 + t / 2),
                'd': (x0, y0, x0 + w, y0 + t), 'f': (x0, y0 + h / 2, x0 + t, y0 + h), 'b': (x0 + w - t, y0 + h / 2, x0 + w, y0 + h),
                'e': (x0, y0, x0 + t, y0 + h / 2), 'c': (x0 + w - t, y0, x0 + w, y0 + h / 2)}
        for s in SEGS[ch]:
            u0, v0, u1, v1 = segs[s]
            bm.faces.new([bm.verts.new(f.p(u, v, lift)) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))])
    k.add(mk('number', bm), 'decal_cross', group=group, lod=lod)


# ------------------------------------------------------------------------------------------------
def hull(k):
    R = k.rivets
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.01), 'paint')
    k.add(prism('superstructure', SUP, -SX, SX, 'X', bev=0.008), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    k.add(prism('sup_l', SUP, -SX, SX, 'X'), 'paint', lod=1)
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_profile('hull', SUP, -SX - 0.02, SX + 0.02, boxes=2)

    side_out = T.offset_poly(SUP, -0.01)
    low_out = T.offset_poly(LOW, -0.012)
    for s in (-1, 1):
        f = side_frame(s, SX)
        k.add(f.plate('side', [(s * y, z) for y, z in side_out], 0.016, h=0.006, bev=0.003), 'paint')
        fl = side_frame(s, HX)
        k.add(fl.plate('hull_side', [(s * y, z) for y, z in low_out], 0.016, h=0.006, bev=0.003), 'paint')
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    xs = SX + 0.008
    roofs = ((1.56, 2.318), (-0.76, 1.56), (-2.488, -0.76))
    for i, (y0, y1) in enumerate(roofs):
        pts = [(-xs, y0 + 0.003), (xs, y0 + 0.003), (xs, y1 - 0.003), (-xs, y1 - 0.003)]
        k.add(rf.plate('roof', pts, 0.022, h=0.01, bev=0.003), 'paint')
        if i != 1:
            R.outline(rf, pts, spacing=0.2, inset=0.03, h=0.01)
    ob, ff, fl_ = edge_plate('front', SUP[0], SUP[1], -SX - 0.008, SX + 0.008, t=0.03, off=0.007, ext=(0.0, 0.012))
    k.add(ob, 'paint')
    ob, gf, gl = edge_plate('glacis', LOW[3], LOW[4], -HX - 0.008, HX + 0.008, t=0.02, off=0.006, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    ob, nf, nl = edge_plate('nose', LOW[2], LOW[3], -HX - 0.008, HX + 0.008, t=0.03, off=0.007, ext=(0.01, 0.012))
    k.add(ob, 'paint')
    ob, _, _ = edge_plate('lower_nose', LOW[1], LOW[2], -HX - 0.008, HX + 0.008, t=0.02, off=0.006, ext=(0.0, 0.01))
    k.add(ob, 'paint')
    ob, rpf, rpl = edge_plate('rear', SUP[2], SUP[3], -SX - 0.008, SX + 0.008, t=0.025, off=0.007, ext=(0.012, 0.0))
    k.add(ob, 'paint')
    ob, lrf, lrl = edge_plate('rear_low', LOW[5], LOW[6], -HX - 0.008, HX + 0.008, t=0.02, off=0.006)
    k.add(ob, 'paint')
    ob, _, _ = edge_plate('rear_belly', LOW[6], LOW[0], -HX - 0.008, HX + 0.008, t=0.02, off=0.006)
    k.add(ob, 'paint')

    # --- straight front plate: Fahrersehklappe 30 + KFF 2 ports (driver, left), vision flap + pistol port (radio, right)
    a = 0.47  # frame u = -X: the tank's left is +a
    k.add(ff.plate('visor_housing', rect(0.36, 0.2, a, 0.33, chamfer=0.025), 0.06, h=0.05, bev=0.008), 'paint')
    k.add(ff.plate('visor_block', rect(0.27, 0.11, a, 0.33, chamfer=0.012), 0.03, h=0.075, bev=0.005), 'paint')
    k.add(ff.plate('visor_slit', rect(0.2, 0.014, a, 0.33), 0.01, h=0.0755), 'dark')
    for da in (-0.13, 0.13):
        R.add(ff.p(a + da * 1.18, 0.33, 0.05), ff.n)
    for da in (-0.065, 0.065):
        k.add(cyl('kff_ring', 0.034, 0.03, (0, 0, 0), axis='Y', segs=10), 'paint', xform=(ff.p(a + da, 0.5, 0.015), ff.n, ff.v))
        k.add(cyl('kff_plug', 0.022, 0.012, (0, 0, 0), axis='Y', segs=8), 'dark', xform=(ff.p(a + da, 0.5, 0.027), ff.n, ff.v))
    a = -0.45
    k.add(ff.plate('visor_housing', rect(0.3, 0.17, a, 0.36, chamfer=0.02), 0.05, h=0.04, bev=0.006), 'paint')
    k.add(ff.plate('visor_block', rect(0.22, 0.09, a, 0.36, chamfer=0.01), 0.025, h=0.06, bev=0.004), 'paint')
    k.add(ff.plate('visor_slit', rect(0.16, 0.012, a, 0.36), 0.01, h=0.0605), 'dark')
    k.add(lathe('pistol_port', [(0, 0.055), (0.02, 0.055), (0.03, 0.04), (0.03, 0)], axis='Y', segs=12), 'paint',
          xform=(ff.p(a, 0.16, 0.0), ff.n, ff.v))

    # --- glacis brake access hatches, towing eyes, lifting eyes, nose plug
    for a in (-0.42, 0.42):
        P3.hatch(k, gf, a, gl * 0.5, 0.66, 0.3, hinge_side='bottom', lift=0.012, chamfer=0.03)
    for s in (-1, 1):
        lug = [(2.50, 0.50), (2.80, 0.56), (2.88, 0.62), (2.87, 0.72), (2.78, 0.75), (2.62, 0.74)]
        x = s * (HX - 0.035)
        k.add(prism('tow_eye', lug, x - 0.025, x + 0.025, 'X', bev=0.006), 'paint')
        k.add(cyl('tow_eye_hole', 0.03, 0.056, (x, 2.80, 0.65), axis='X', segs=10), 'dark')
        k.add(prism('tow_eye_l', lug, x - 0.025, x + 0.025, 'X'), 'paint', lod=1)
    for x in (-0.8, 0.8):
        T.lifting_eye(k, ff.p(x, fl_ - 0.04, 0.03), ff.n)
    k.add(lathe('nose_plug', [(0, 0.05), (0.02, 0.05), (0.03, 0.035), (0.03, 0)], axis='Y', segs=10), 'paint',
          xform=(nf.p(0, nl * 0.5, 0.0), nf.n, nf.v))

    # --- superstructure sides: vision flaps for driver (left) and radio operator (right), white crosses
    for s in (-1, 1):
        f = side_frame(s, SX + 0.006)
        T.vision_slit(k, f.p(s * 2.02, 1.50), f.u, f.v, 0.2, 0.024, frame=0.032, n=f.n)
        R.add(f.p(s * 2.02 - 0.16, 1.50, 0.02), f.n)
        R.add(f.p(s * 2.02 + 0.16, 1.50, 0.02), f.n)
        P3.cross(k, f, s * -1.55, 1.45, 0.42, 0.1, 0.004)
        P3.cross(k, side_frame(s, SX), s * -1.55, 1.45, 0.42, 0.1, 0.008, lod=1)

    # --- driver's and radio operator's roof hatches, turret ring guard
    df = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    for x in (-0.5, 0.5):
        P3.hatch(k, df, x, 1.98, 0.5, 0.44, hinge_side='right' if x > 0 else 'left', lift=0.012, chamfer=0.05)
    k.add(lathe('ring', [(0, 0.88), (0.008, 0.88), (0.008, 0.855)], axis='Z', segs=28, loc=TUR + V((0, 0, 0.01))), 'paint')

    # --- engine deck: two-piece engine hatch, radiator/fan hatches with armoured louvres either side
    dz = ROOF + 0.01
    for s in (-1, 1):
        P3.hatch(k, df, s * 0.27, -1.6, 0.5, 1.0, hinge_side='right' if s > 0 else 'left', lift=0.01, chamfer=0.03)
        P3.hatch(k, df, s * 0.76, -1.15, 0.4, 0.5, hinge_side='top', lift=0.01, chamfer=0.03)
        T.louvre_grille(k, (s * 0.8, -1.95, dz), (0.34, 0.62), 7, normal=(0, 0, 1), along=(0, 1, 0), tilt=22)
        k.add(cyl('filler', 0.06, 0.03, (s * 0.72, -0.86, dz + 0.015), axis='Z', segs=10), 'paint')
    for x, y in ((-0.95, 2.2), (0.95, 2.2), (-0.98, -2.38), (0.98, -2.38)):
        T.lifting_eye(k, (x, y, dz))

    # --- rear: cross, smoke-candle rack, big transverse silencer, auxiliary silencer, towing eyes, crank port
    rear_f = Frame(rpf.p(0, rpl * 0.5, 0), (1, 0, 0), -rpf.v)
    P3.cross(k, rear_f, -0.6, 0.0, 0.34, 0.08, 0.008)
    P3.cross(k, rear_f, -0.6, 0.0, 0.34, 0.08, 0.012, lod=1)
    P = rpf.p(-0.62, rpl * 0.55, 0.0)
    out = V((0, -1, 0))
    k.add(box('smoke_shelf', (0.46, 0.13, 0.016), P + out * 0.055 + V((0, 0, -0.088))), 'paint')
    k.add(box('smoke_lid', (0.48, 0.21, 0.014), P + out * 0.05 + V((0, 0, 0.09))), 'paint')
    for sx in (-1, 1):
        k.add(box('smoke_side', (0.012, 0.15, 0.18), P + out * 0.06 + V((sx * 0.235, 0, 0))), 'paint')
    for i in range(5):
        k.add(cyl('smoke_candle', 0.034, 0.16, P + out * 0.075 + V((-0.18 + i * 0.09, 0, 0)), axis='Z', segs=8), 'dark')
    sy, sz, sr = -2.885, 0.82, 0.13
    k.add(lathe('silencer', [(-0.62, 0), (-0.62, sr * 0.8), (-0.6, sr), (0.6, sr), (0.62, sr * 0.8), (0.62, 0)], axis='X', segs=18,
                loc=(0.05, sy, sz)), 'steel')
    for x in (-0.4, 0.5):
        k.add(T.arc_strip('silencer_strap', (x, sy, sz), sr + 0.006, math.radians(70), math.radians(290), 0.04, 0.006, axis='X', segs=8), 'paint')
        k.add(box('silencer_bracket', (0.05, 0.12, 0.04), (x, -2.8, sz + sr - 0.02)), 'paint')
        k.add(box('silencer_bracket', (0.05, 0.12, 0.04), (x, -2.8, sz - sr + 0.02)), 'paint')
    for x in (-0.2, 0.3):
        k.add(rod('exhaust', (x, -2.75, 1.05), (x, sy + 0.02, sz + sr - 0.03), 0.035, segs=10), 'steel')
    k.add(rod('tailpipe', (0.6, sy, sz - 0.1), (0.64, sy - 0.02, sz - 0.2), 0.03, segs=10), 'steel')
    k.add(lathe('silencer_l', [(-0.62, sr), (0.62, sr)], axis='X', segs=8, loc=(0.05, sy, sz), closed=True), 'steel', lod=1)
    # auxiliary generator (DKW two-stroke) silencer on the left
    k.add(lathe('aux_silencer', [(-0.16, 0), (-0.16, 0.055), (0.16, 0.055), (0.16, 0)], axis='X', segs=12, loc=(-0.75, -2.84, 1.0)), 'steel')
    k.add(rod('aux_pipe', (-0.62, -2.75, 1.08), (-0.62, -2.84, 1.03), 0.018, segs=6), 'steel')
    k.add(lathe('crank_port', [(0, 0.06), (0.025, 0.06), (0.035, 0.04), (0.035, 0)], axis='Y', segs=12), 'paint',
          xform=(lrf.p(0, lrl * 0.25, 0.0), lrf.n, lrf.v))
    for s in (-1, 1):
        lug = [(-2.48, 0.47), (-2.74, 0.50), (-2.80, 0.56), (-2.79, 0.64), (-2.70, 0.68), (-2.60, 0.66)]
        x = s * (HX - 0.035)
        k.add(prism('rear_eye', lug, x - 0.025, x + 0.025, 'X', bev=0.006), 'paint')
        k.add(cyl('rear_eye_hole', 0.03, 0.056, (x, -2.73, 0.575), axis='X', segs=10), 'dark')

    # --- final drive housings, idler cranks with track adjusters
    sp_y, sp_z = SPROCKET[0], SPROCKET[1]
    iy, iz = IDLER[0], IDLER[1]
    for s in (-1, 1):
        x0, x1 = HX, TX - 0.04 - 0.035
        k.add(cyl('final_drive', 0.16, x1 - x0, (s * (x0 + x1) / 2, sp_y, sp_z), axis='X', segs=14), 'paint')
        k.add(cyl('final_drive_flange', 0.2, 0.025, (s * (HX + 0.012), sp_y, sp_z), axis='X', segs=14), 'paint')
        for q in range(8):
            ang = TAU * q / 8
            R.add((s * (HX + 0.025), sp_y + 0.18 * math.cos(ang), sp_z + 0.18 * math.sin(ang)), (s, 0, 0))
        k.add(lathe('final_drive_l', [(0, 0.16), (x1 - x0, 0.16)], axis='X', segs=8, loc=(s * x0 if s > 0 else -x1, sp_y, sp_z), closed=True), 'paint', lod=1)
        ix1 = TX - 0.04 - 0.055
        k.add(cyl('idler_axle', 0.06, ix1 - HX, (s * (HX + ix1) / 2, iy, iz), axis='X', segs=12), 'paint')
        k.add(box('idler_crank', (0.06, 0.3, 0.13), (s * (HX + 0.04), iy + 0.1, iz + 0.04), rot=(math.radians(-20), 0, 0)), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.05), iy + 0.2, iz + 0.16), (s * (HX + 0.05), iy + 0.01, iz + 0.07), 0.025), 'steel')
        k.add(box('adjuster_nut', (0.06, 0.05, 0.06), (s * (HX + 0.05), iy + 0.22, iz + 0.17)), 'steel')


# ------------------------------------------------------------------------------------------------
def suspension(k, rollers):
    """Four leaf-spring bogies per side: a bracket bolted to the hull side, two bell-crank arms pivoting on it
    (each carrying a twin road wheel), and the quarter-elliptic spring pack lying over the arms, clamped at the
    bracket, its ends bearing on rollers on the arms. Return-roller brackets above."""
    xb = TX - 0.135 - 0.035   # inboard of the inner road wheels
    for s in (-1, 1):
        for yc in BOGIE_Y:
            w = xb + 0.03 - HX
            k.add(box('bogie_bracket', (w, 0.26, 0.2), (s * (HX + w / 2), yc, 0.5), bev=0.012), 'paint')
            k.add(box('bogie_web', (0.03, 0.42, 0.26), (s * (HX + 0.015), yc, 0.5)), 'paint')
            k.add(T.leaf_spring('spring', (s * (xb - 0.02), yc, 0.66), 0.6, leaves=3, leaf_t=0.018, width=0.06, camber=-0.07), 'paint')
            k.add(box('spring_clamp', (0.085, 0.12, 0.09), (s * (xb - 0.02), yc, 0.62)), 'paint')
            for sg in (1, -1):
                pivot = V((s * xb, yc + sg * 0.07, 0.44))
                hub = V((s * xb, yc + sg * BOGIE_DY, WHEEL_Z))
                d = hub - pivot
                along = d.normalized()
                k.add(box('swing_arm', (0.055, d.length, 0.06), (0, 0, 0)), 'paint',
                      xform=((pivot + hub) / 2, along, V((1, 0, 0)).cross(along)))
                k.add(cyl('arm_pivot', 0.05, 0.09, pivot, axis='X', segs=6), 'paint')
                top = V((s * (xb - 0.02), yc + sg * 0.27, 0.54))
                k.add(rod('spring_post', hub + V((0, -sg * 0.03, 0.04)), top, 0.026, segs=5), 'paint')
                k.add(cyl('spring_roller', 0.03, 0.08, top, axis='X', segs=6), 'steel')
            k.add(box('bump_stop', (0.07, 0.07, 0.06), (s * xb, yc, 0.72)), 'paint')
        for (y, z, r) in rollers:
            x_in = TX - 0.04 - 0.055
            k.add(box('roller_arm', (x_in - SX + 0.02, 0.07, 0.08), (s * (SX - 0.02 + (x_in - SX + 0.02) / 2), y, z)), 'paint')
            k.add(box('roller_post', (0.06, 0.07, F - z), (s * (SX - 0.02), y, (F + z) / 2)), 'paint')
            k.add(cyl('roller_axle', 0.028, 0.2, (s * TX, y, z), axis='X', segs=6), 'steel')


# ------------------------------------------------------------------------------------------------
def guards(k):
    gz = F + 0.006
    top = [(-2.80, 1.10), (-2.74, gz), (2.40, gz), (2.88, 0.96)]
    prof = top + [(y, z - 0.008) for y, z in reversed(top)]
    for s in (-1, 1):
        x0, x1 = (SX - 0.012, FX) if s > 0 else (-FX, -SX + 0.012)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        fr = [(2.35, gz), (2.40, gz), (2.88, 0.96), (2.88, 0.952), (2.40, gz - 0.008), (2.35, gz - 0.008)]
        rr = [(-2.80, 1.10), (-2.74, gz), (-2.72, gz), (-2.72, gz - 0.008), (-2.74, gz - 0.008), (-2.80, 1.092)]
        for p in (fr, rr):
            ix0, ix1 = (HX - 0.01, SX - 0.01) if s > 0 else (-SX + 0.01, -HX + 0.01)
            k.add(prism('guard_in', p, ix0, ix1, 'X'), 'paint')
        fill = [(2.36, F), (2.40, gz - 0.008), (2.84, 0.96)]
        k.add(prism('guard_web', fill, s * HX - 0.006, s * HX + 0.006, 'X'), 'paint')
        lip = top + [(y, z - 0.05) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.006) if s > 0 else (-FX - 0.006, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        for y in (-2.0, -0.7, 0.6, 1.9):
            k.add(box('guard_bracket', (0.3, 0.025, 0.05), (s * (SX + 0.15), y, gz - 0.035)), 'paint')
        k.add(box('mudflap', (FX - HX - 0.02, 0.012, 0.12), (s * (HX + FX) / 2, 2.87, 0.9), rot=(math.radians(-12), 0, 0)), 'paint')
        T.headlight(k, (s * 1.25, 2.28, gz + 0.145), r=0.08, depth=0.13)
    # Notek blackout driving light on the left guard
    k.add(box('notek', (0.12, 0.09, 0.07), (-1.0, 2.5, gz + 0.08), bev=0.012), 'paint')
    k.add(box('notek_slot', (0.08, 0.006, 0.012), (-1.0, 2.547, gz + 0.075)), 'glass')
    k.add(rod('notek_stem', (-1.0, 2.5, gz), (-1.0, 2.5, gz + 0.05), 0.012, segs=6), 'paint')
    # Left guard: extinguisher, shovel, axe, jack
    k.add(cyl('extinguisher', 0.055, 0.5, (-1.25, 1.62, gz + 0.057), axis='Y', segs=12, bev=0.01), 'paint')
    k.add(cyl('extinguisher_head', 0.03, 0.08, (-1.25, 1.91, gz + 0.057), axis='Y', segs=8), 'brass')
    for y in (1.47, 1.77):
        T.clamp(k, (-1.25, y, gz + 0.005), (0, 1, 0), (0, 0, 1), 0.12)
    T.tool_shovel(k, (-1.27, 0.15, gz + 0.025), along=(0, 1, 0))
    T.tool_axe(k, (-1.23, -0.95, gz + 0.02), along=(0, 1, 0))
    T.tool_jack(k, (-1.2, -1.62, gz), along=(0, -1, 0))
    k.add(box('jack_block', (0.15, 0.26, 0.08), (-1.28, -2.3, gz + 0.04), bev=0.008), 'wood')
    T.clamp(k, (-1.28, -2.3, gz + 0.04), (0, 1, 0), (0, 0, 1), 0.05)
    # Right guard: crowbar, sledge, stowage box
    T.tool_crowbar(k, (1.3, -0.25, gz + 0.02), along=(0, 1, 0), length=1.4)
    T.tool_sledge(k, (1.22, -1.4, gz + 0.02), along=(0, 1, 0))
    T.stowage_box(k, (1.24, -2.25, gz + 0.11), (0.26, 0.6, 0.21), straps=0)
    k.add(box('box_l', (0.26, 0.6, 0.21), (1.24, -2.25, gz + 0.11)), 'paint', lod=1)
    # Tail lamp on the left rear guard
    k.add(box('tail_lamp', (0.08, 0.06, 0.08), (-1.25, -2.7, gz + 0.06), bev=0.008), 'paint')
    k.add(box('tail_lens', (0.05, 0.006, 0.04), (-1.25, -2.732, gz + 0.065)), 'glass')
    # Antenna on the right front of the superstructure (radio operator), the rod lowered back into its trough
    ax, ay, az = SX + 0.07, 1.95, ROOF - 0.07
    k.add(box('ant_bracket', (0.08, 0.12, 0.1), (SX + 0.035, ay, az), bev=0.006), 'paint')
    k.add(cyl('ant_base', 0.05, 0.08, (ax, ay, az + 0.04), axis='Z', segs=12, bev=0.006), 'paint')
    k.add(cyl('ant_insul', 0.028, 0.07, (ax, ay, az + 0.115), axis='Z', segs=8), 'dark')
    k.add(rod('antenna', (ax, ay, az + 0.13), (ax, ay - 2.0, az + 0.06), 0.007, segs=5), 'steel')
    for y in (-0.0, 0.7, 1.4):
        k.add(box('trough_bracket', (0.08, 0.03, 0.03), (SX + 0.035, y, az + 0.02)), 'paint')
    trough = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.045), (0.05, 0.045), (0.05, 0.01), (0.01, 0.01), (0.01, 0.045), (0.0, 0.045)]
    k.add(prism('ant_trough', [(ax - 0.03 + x, az + 0.025 + z) for x, z in trough], -0.1, 1.85, 'Y'), 'paint')


# ------------------------------------------------------------------------------------------------
# Turret (plan geometry as the Pz III script: sloped straight walls and a vertical rear bulge under the cupola)
# ------------------------------------------------------------------------------------------------
Z0 = TUR.z + 0.02
H = 0.64
YF, YC, YS, YR = 0.88, 0.50, -0.56, -0.92
XF, XS, XR = 0.64, 0.90, 0.60
CUP = V((0.0, -0.80))
CUP_R = 0.30
MANTLET_R = 0.28
OW = 0.72          # mantlet opening width
SLOPE = {'front': 10, 'cheek': 25, 'side': 25, 'corner': 25, 'rear': 15}
EDGES = [((XF, YF), (-XF, YF), 'front'), ((-XF, YF), (-XS, YC), 'cheek'), ((-XS, YC), (-XS, YS), 'side'),
         ((-XS, YS), (-XR, YR), 'corner'), ((-XR, YR), (0.0, YR), 'rear'), ((0.0, YR), (XR, YR), 'rear'),
         ((XR, YR), (XS, YS), 'corner'), ((XS, YS), (XS, YC), 'side'), ((XS, YC), (XF, YF), 'cheek')]
ZG = 0.32          # gun axis above the wall bottom


def _line(e, z):
    p0, p1, kind = e
    p0, p1 = V(p0), V(p1)
    d = (p1 - p0).normalized()
    nin = V((-d.y, d.x))
    return p0 + nin * (z * math.tan(math.radians(SLOPE[kind]))), d


def plan(z, arc_n=10):
    L = [_line(e, z) for e in EDGES]
    pts = []
    for i in range(4):
        pts.append(P3._isect(L[i - 1], L[i]))
    pts.append(P3._isect(L[3], L[4]))
    yl = L[4][0].y
    dx = math.sqrt(max(0.0, CUP_R ** 2 - (yl - CUP.y) ** 2))
    a0 = math.atan2(yl - CUP.y, -dx)
    if a0 > 0:
        a0 -= TAU
    a1 = -math.pi - a0
    for i in range(arc_n + 1):
        a = a0 + (a1 - a0) * i / arc_n
        pts.append(V((CUP.x + CUP_R * math.cos(a), CUP.y + CUP_R * math.sin(a))))
    pts.append(P3._isect(L[5], L[6]))
    pts.append(P3._isect(L[6], L[7]))
    pts.append(P3._isect(L[7], L[8]))
    return pts


def turret_shell(name, lod=False):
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
    walls = [f for f in bm.faces if len(f.verts) == 4]
    bmesh.ops.triangulate(bm, faces=walls, quad_method='FIXED')
    return mk(name, bm), base, top


def turret(k):
    shell, base, top = turret_shell('turret_shell')
    k.add(T.bevel(shell, 0.01, angle=62), 'paint', group='turret')
    ff = wall_frame(base[0], base[1], SLOPE['front'], Z0)
    fl = H / math.cos(math.radians(SLOPE['front']))
    bg = ZG / math.cos(math.radians(SLOPE['front']))
    b0, b1 = bg - 0.18, bg + 0.21
    # dark core 12 mm inside the shell, closed at the front round the mantlet opening (see pz3e.turret)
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
        elif v.co.z < zb + 1e-6:
            v.co.z += 0.012
    bm.verts.ensure_lookup_table()
    nb = len(base)
    outer = [bm.verts[0], bm.verts[1], bm.verts[nb + 1], bm.verts[nb]]
    o0c, o1c = XF - OW / 2, XF + OW / 2
    hole = [bm.verts.new(ff.p(a, b, -0.035)) for a, b in ((o0c, b0), (o1c, b0), (o1c, b1), (o0c, b1))]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((outer[i], outer[j], hole[j], hole[i]))
    bm.normal_update()
    bm.to_mesh(core.data)
    bm.free()
    k.add(core, 'dark', group='turret')
    sl, _, _ = turret_shell('turret_shell_l', lod=True)
    k.add(sl, 'paint', group='turret', lod=1)

    def fa(P):
        return (V((TUR.x + P.x, TUR.y + P.y, 0)) - V((ff.o.x, ff.o.y, 0))).dot(ff.u)
    a_r0, a_l0 = fa(base[0]), fa(base[1])
    a_r1, a_l1 = fa(top[0]), fa(top[1])
    lap = 0.008

    def arx(bb):
        return a_r0 + (a_r1 - a_r0) * bb / fl - lap

    def alx(bb):
        return a_l0 + (a_l1 - a_l0) * bb / fl + lap
    ac = XF
    o0, o1 = ac - OW / 2, ac + OW / 2
    pieces = [[(arx(-lap), -lap), (alx(-lap), -lap), (alx(b0), b0), (arx(b0), b0)],
              [(arx(b1), b1), (alx(b1), b1), (alx(fl), fl), (arx(fl), fl)],
              [(o1, b0), (alx(b0), b0), (alx(b1), b1), (o1, b1)],
              [(arx(b0), b0), (o0, b0), (o0, b1), (arx(b1), b1)]]
    for p in pieces:
        k.add(ff.plate('turret_front', p, 0.035, h=0.0, bev=0.004), 'paint', group='turret')
    corners = ((o0, b0), (o1, b0), (o1, b1), (o0, b1))
    bm = bmesh.new()
    v0 = [bm.verts.new(ff.p(x, y, -0.035)) for x, y in corners]
    v1 = [bm.verts.new(ff.p(x, y, -0.22)) for x, y in corners]
    for i in (0, 2):
        j = (i + 1) % 4
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bm.faces.new(v1)
    k.add(T.mark_cavity(mk('opening', bm)), 'dark', group='turret')
    bm = bmesh.new()
    v0 = [bm.verts.new(ff.p(x, y, -0.035)) for x, y in corners]
    v1 = [bm.verts.new(ff.p(x, y, -0.22)) for x, y in corners]
    for i in (1, 3):
        j = (i + 1) % 4
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    k.add(T.mark_cavity(mk('opening_cheeks', bm)), 'paint', group='turret')
    k.add(ff.plate('rain_guard', rect(OW + 0.1, 0.045, ac, b1 + 0.03), 0.012, h=0.014, bev=0.003), 'paint', group='turret')
    for sgn in (-1, 1):  # vision flaps either side of the mantlet
        T.vision_slit(k, ff.p(ac + sgn * 0.5, bg + 0.05), ff.u, ff.v, 0.1, 0.022, frame=0.032, group='turret')

    rf = Frame(V((TUR.x, TUR.y, Z0 + H)), (1, 0, 0), (0, 1, 0))
    roof = T.offset_poly([(p.x, p.y) for p in top], 0.008)
    k.add(rf.plate('turret_roof', roof, 0.02, h=0.014, bev=0.004), 'paint', group='turret')

    # two-piece side doors (vision flap in the front leaf, pistol port in the rear leaf), turret number behind them
    for s in (-1, 1):
        ei = 7 if s > 0 else 2
        (p0, p1, _) = EDGES[ei]
        f = wall_frame(p0, p1, SLOPE['side'], Z0)

        def ay(y):
            return (y - YS) if s > 0 else (YC - y)
        hb = 0.29 / math.cos(math.radians(SLOPE['side']))
        dw, dh = 0.3, 0.44
        yf, yr = 0.24, -0.07
        P3.hatch(k, f, ay(yf), hb, dw, dh, hinge_side='right' if s > 0 else 'left', lift=0.015, group='turret', chamfer=0.02,
                 handle=False)
        P3.hatch(k, f, ay(yr), hb, dw, dh, hinge_side='left' if s > 0 else 'right', lift=0.015, group='turret', chamfer=0.02)
        T.vision_slit(k, f.p(ay(yf), hb + 0.08, 0.03), f.u, f.v, 0.12, 0.02, frame=0.025, group='turret')
        k.add(lathe('door_port', [(0, 0.04), (0.015, 0.04), (0.022, 0.028), (0.022, 0)], axis='Y', segs=10), 'paint', group='turret',
              xform=(f.p(ay(yr), hb + 0.1, 0.03), f.n, f.v))
        k.add(f.plate('door_seam', rect(0.63, 0.455, ay((yf + yr) / 2), hb), 0.01, h=0.004), 'dark', group='turret')
        number(k, f, ay(-0.39), hb + 0.02, '621', 0.15, 0.004)
        number(k, f, ay(-0.39), hb + 0.02, '621', 0.15, 0.006, lod=1)
        ci = 6 if s > 0 else 3
        (q0, q1, _) = EDGES[ci]
        cf = wall_frame(q0, q1, SLOPE['corner'], Z0)
        L = (V(q1) - V(q0)).length
        k.add(lathe('pistol_port', [(0, 0.055), (0.02, 0.055), (0.03, 0.04), (0.03, 0)], axis='Y', segs=12), 'paint', group='turret',
              xform=(cf.p(L / 2, 0.32, 0.0), cf.n, cf.v))

    # commander's cupola (Ausf. B/C): drum with five vision blocks under armoured shutters, split hatch
    cz = Z0 + H + 0.014
    cp = V((TUR.x + CUP.x, TUR.y + CUP.y, cz))
    drum = lathe('cupola', [(-0.02, 0.0), (-0.02, 0.31), (0.02, 0.31), (0.03, 0.282), (0.19, 0.282), (0.195, 0.296), (0.218, 0.296),
                            (0.222, 0.27), (0.222, 0.0)], axis='Z', segs=24, loc=cp)
    k.add(drum, 'paint', group='turret')
    for i in range(5):
        a = math.pi / 2 + TAU * i / 5
        d = V((math.cos(a), math.sin(a), 0))
        k.add(box('cupola_slit', (0.11, 0.03, 0.03), (0, 0, 0)), 'dark', group='turret', xform=(cp + d * 0.276 + V((0, 0, 0.11)), d, V((0, 0, 1))))
        k.add(box('cupola_shutter', (0.15, 0.02, 0.04), (0, 0, 0)), 'paint', group='turret',
              xform=(cp + d * 0.292 + V((0, 0, 0.16)), d, V((0, 0, 1))))
    for sx in (-1, 1):
        pts = [(sx * 0.006, -0.255)] + [(sx * 0.255 * math.sin(math.radians(t)), -0.255 * math.cos(math.radians(t))) for t in range(15, 180, 15)] + [(sx * 0.006, 0.255)]
        hf = Frame(cp + V((0, 0, 0.222)), (1, 0, 0), (0, 1, 0))
        k.add(hf.plate('cupola_hatch', pts, 0.022, h=0.022, bev=0.004), 'paint', group='turret')
        k.add(rod('cupola_hinge', cp + V((sx * 0.27, -0.07, 0.236)), cp + V((sx * 0.27, 0.07, 0.236)), 0.016, segs=6), 'paint', group='turret')
        k.add(box('cupola_handle', (0.012, 0.12, 0.012), cp + V((sx * 0.06, 0, 0.252))), 'steel', group='turret')
    k.add(cyl('cupola_l', 0.3, 0.24, cp + V((0, 0, 0.12)), axis='Z', segs=10), 'paint', group='turret', lod=1)
    k.cam_commander = cp + V((0, 0, 0.3))

    k.add(lathe('signal_port', [(0, 0.085), (0.025, 0.085), (0.032, 0.07), (0.035, 0.0)], axis='Z', segs=16,
                loc=rf.p(0.3, 0.3, 0.014)), 'paint', group='turret')
    k.add(rod('signal_hinge', rf.p(0.38, 0.26, 0.045), rf.p(0.38, 0.34, 0.045), 0.012), 'paint', group='turret')
    vent = lathe('vent', [(0, 0.1), (0.02, 0.1), (0.035, 0.085), (0.06, 0.07), (0.07, 0.04), (0.072, 0)], axis='Z', segs=16,
                 loc=rf.p(-0.3, 0.32, 0.014))
    k.add(vent, 'paint', group='turret')
    for x, y in ((-0.45, 0.55), (0.45, 0.55), (-0.5, -0.4), (0.5, -0.4)):
        T.lifting_eye(k, rf.p(x, y, 0.014), group='turret')


def gun(k):
    """Internal mantlet (drum about the trunnions) with the 7.5 cm KwK 37 L/24, the coax MG 34 and the sight port."""
    G = k.gun_origin
    RM = MANTLET_R
    k.add(T.segment_prism('mantlet_drum', G, RM, math.radians(-70), math.radians(70), OW - 0.06, segs=14), 'paint', group='mantlet')
    for a in (-35, 35):
        ar = math.radians(a)
        for x in (-0.3, 0.3):
            k.rivets_gun.add(G + V((x, RM * math.cos(ar), RM * math.sin(ar))), (0, math.cos(ar), math.sin(ar)), r=0.014)
    L = SPEC['barrelLength']
    # the short 7.5 cm tube (outer ~120 mm at the mantlet, ~100 mm at the muzzle, slight muzzle swell, 75 mm bore)
    prof = T.barrel_profile(L, 0.06, 0.051, sleeve=(0.34, 0.09), start=0.26, bore=0.0375, swell=0.007)
    k.add(lathe('barrel', prof, axis='Y', segs=20, loc=G), 'paint', group='barrel')
    k.add(lathe('collar', [(0.26, 0.0), (0.26, 0.11), (0.36, 0.11), (0.375, 0.1), (0.375, 0.0)], axis='Y', segs=20, loc=G), 'paint', group='mantlet')
    k.add(cyl('bore', 0.0375, 0.004, G + V((0, L - 0.1, 0)), axis='Y', segs=12), 'dark', group='barrel')
    k.add(lathe('barrel_l', [(0.26, 0.09), (0.6, 0.09), (0.61, 0.06), (L, 0.053)], axis='Y', segs=6, loc=G, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (OW - 0.06, 0.1, 0.38), G + V((0, RM - 0.04, 0))), 'paint', group='barrel', lod=1)
    # coax MG 34 on the right in its armoured sleeve
    m = G + V((0.2, 0, -0.01))
    k.add(lathe('mg_sleeve', [(0.25, 0), (0.25, 0.036), (0.35, 0.036), (0.365, 0.028), (0.365, 0)], axis='Y', segs=10, loc=m), 'paint', group='mantlet')
    k.add(lathe('mg_muzzle', [(0.36, 0.0), (0.36, 0.013), (0.395, 0.013), (0.395, 0.006), (0.385, 0.006), (0.385, 0)], axis='Y', segs=8, loc=m), 'dark', group='mantlet')
    k.mg_muzzle = m + V((0, 0.395, 0))
    # gunner's sight aperture on the left (TZF 5b)
    s = G + V((-0.2, 0, 0.04))
    k.add(lathe('sight', [(0.27, 0), (0.27, 0.036), (0.33, 0.036), (0.33, 0.021), (0.32, 0.021), (0.32, 0)], axis='Y', segs=12, loc=s), 'paint', group='mantlet')
    k.add(cyl('sight_glass', 0.021, 0.004, s + V((0, 0.322, 0)), axis='Y', segs=10), 'dark', group='mantlet')
    k.cam_gunner = s + V((0, 0.34, 0))
    k.muzzle = G + V((0, L, 0))


class Pz4Kit(P3.PzKit):
    def _twin(self, name, r, w, gap, tyre, segs, detail):
        """Pz III/IV twin wheel without the hub bolt ring (16 wheels a side would cost 1.3k triangles of bolts)."""
        parts = super()._twin(name, r, w, gap, tyre, segs, False)
        if detail:
            b = gap / 2 + w
            cap = T.revolve(name + '_cap', [(b + 0.004, 0.075), (b + 0.03, 0.075), (b + 0.04, 0.06), (b + 0.045, 0.0)],
                            segs=8, axis='X', closed=False)
            W.assign(cap, self.mats['paint'])
            parts.append(cap)
        return parts

    def finish(self, lod1_ratio=0.5):
        path = super().finish(lod1_ratio)
        # crew eye points: the exported selection is still selected, add the empties and export again
        tur = bpy.data.objects['turret']
        gn = bpy.data.objects['gun']
        extra = [W.empty('cam_driver', self.cam_driver), W.empty('cam_commander', self.cam_commander - self.turret_origin, parent=tur),
                 W.empty('cam_gunner', self.cam_gunner - self.gun_origin, parent=gn)]
        for o in extra:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
                                  export_image_format='JPEG', export_jpeg_quality=90, export_yup=True, export_vertex_color='ACTIVE')
        print('crew eye points: driver', tuple(round(c, 3) for c in self.cam_driver), 'gunner', tuple(round(c, 3) for c in self.cam_gunner),
              'commander', tuple(round(c, 3) for c in self.cam_commander))
        return path


def build():
    k = Pz4Kit('pz4c', SPEC, paint=0x4b4f4d)
    k.mats['decal_cross'] = W.plain_material('decal_cross', T.lin(0xdedcd2), rough=0.85)
    k.turret_origin = TUR.copy()
    yg = YF - ZG * math.tan(math.radians(SLOPE['front'])) - 0.014 - MANTLET_R
    k.gun_origin = V((TUR.x, TUR.y + yg, Z0 + ZG))
    k.cam_driver = V((-0.47, 2.2, F + 0.33))
    t = TRACK_T
    wheels = [(y, WHEEL_Z, WHEEL_R) for y in WHEEL_Y]
    sp, idl = SPROCKET, IDLER
    ztop_s, ztop_i = sp[1] + sp[2], idl[1] + idl[2] + t / 2
    rollers = []
    rr = 0.125
    for y in (1.5, 0.5, -0.5, -1.5):
        zl = ztop_i + (ztop_s - ztop_i) * (y - idl[0]) / (sp[0] - idl[0])
        rollers.append((y, zl + 0.006 - t / 2 - rr, rr))
    hull(k)
    suspension(k, rollers)
    guards(k)
    turret(k)
    gun(k)
    g = dict(track_x=TX, track_w=0.38, pitch=0.12, thick=t, horn=(0.05, 0.075), grouser=GROUSER,
             wheels=wheels, wheel_w=0.09, wheel_gap=0.08, wheel_tyre=0.045, wheel_segs=12,
             sprocket=sp, sprocket_w=0.035, sprocket_gap=0.08, idler=idl, idler_w=0.055, idler_gap=0.08,
             rollers=rollers, roller_w=0.05, roller_gap=0.08, roller_tyre=0.028, sag=0.012)
    k.running_gear(g)
    P3.replace_sprocket_idler(k, sp, idl, g['sprocket_gap'], g['sprocket_w'], g['idler_gap'], g['idler_w'])
    return k.finish(lod1_ratio=1.0)


# ------------------------------------------------------------------------------------------------
# Previews (dark grey with brown patches, as many Pz IV in Poland)
# ------------------------------------------------------------------------------------------------
VIEWS = {
    'front': ((0, 16, 1.3), (0, 0, 1.3), 4.4, 50),
    'back': ((0, -16, 1.3), (0, 0, 1.3), 4.4, 50),
    'left': ((-16, 0, 1.3), (0, 0, 1.3), 6.4, 50),
    'right': ((16, 0, 1.3), (0, 0, 1.3), 6.4, 50),
    'top': ((0, 0.001, 18), (0, 0, 0), 9.0, 50),
    'q_front': ((6.8, 7.9, 3.8), (0, 0.2, 1.0), None, 50),
    'q_rear': ((-7.0, -7.6, 4.0), (0, -0.3, 1.0), None, 50),
    'gear': ((4.3, 0.5, 0.6), (1.2, 0.0, 0.5), None, 35),
    'turret': ((2.7, 4.2, 3.6), (0, 0.5, 2.1), None, 50),
    'mantlet': ((0.9, 3.9, 2.3), (-0.07, 1.2, 2.05), None, 50),
    'deck': ((-2.3, -5.0, 4.1), (0, -1.4, 1.7), None, 50),
    'gunner': (None, None, None, 28),
    'driver': ((-0.5, 1.98, 2.45), (-0.5, 3.6, 0.7), None, 22),  # head out of the driver's hatch
}


def previews(path, out, views=None):
    orig = T.camo_material

    def german(colors=None, scale=0.55):
        return orig(colors=(0x4b4f4d, 0x4b4f4d, 0x5a4a38), scale=scale)
    T.camo_material = german
    T.render_previews(path, out, views=['front'])
    for m in bpy.data.materials:
        if m.node_tree:
            for nd in m.node_tree.nodes:
                if nd.type == 'VERTEX_COLOR':
                    nd.layer_name = 'Col'
                elif nd.type == 'ATTRIBUTE' and nd.attribute_name != 'Col':
                    nd.attribute_name = 'Col'
    scn = bpy.context.scene
    cam = scn.camera
    bpy.context.view_layer.update()
    eye = {}
    for nm in ('cam_gunner', 'cam_driver'):
        ob = bpy.data.objects.get(nm)
        if ob:
            w = ob.matrix_world.translation
            eye[nm.split('_')[1]] = V(w)
    for name in (views or list(VIEWS)):
        loc, tgt, ortho, lens = VIEWS[name]
        if loc is None:
            e = eye[name]
            loc = e + V((0, 0.02, 0))
            tgt = e + V((0, 10, -0.1))
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho
        cam.data.lens = lens
        cam.data.clip_start = 0.02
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
        previews(path, out, views)
