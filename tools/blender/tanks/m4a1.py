"""Medium Tank M4A1 (75 mm), mid production, as landed at Omaha Beach on 6 June 1944 by the 743rd Tank Battalion,
and the M4A1 DD (Duplex Drive) of the 741st and 743rd.

Cast hull (the M4A1's one-piece cast upper hull: rounded edges, 51 mm on the glacis at about 56 degrees, 38 mm
sides), small-hatch hull with the driver's and the assistant driver's hoods standing out of the glacis and 25 mm
applique plates welded on their fronts, the bow .30 cal M1919A4 in its ball mount on the right of the glacis,
headlights with brush guards, the bolted three-piece transmission cover (final drives at its ends), spare track
links on the glacis, 25 mm applique plates welded on both sponsons over the ammunition racks. Engine deck of the
Continental R975 radial: two engine doors with the fuel fillers, the rear air intake grille, tools; on the rear the
exhaust deflector and the two oil-bath air cleaners.

Turret: the cast 75 mm turret with its rear bustle, the thickened right cheek (welded applique of 1943-44), the
pistol port on the left, the commander's split hatch on the right rear of the roof (no vision cupola at D-Day),
the gunner's M4 periscope and the loader's M6 periscope, the ventilator, the .50 cal M2 HB on its pintle. Combination
gun mount M34A1: the wide gun shield covering the 75 mm M3 (L/40), the coaxial .30 cal M1919A4 on the left of the gun
and the gunner's M70 telescope on the right.

Running gear per side: VVSS, three bogies (two 20 in. twin road wheels on volute-spring arms, the mid-production
heavy-duty bogie with the return roller on a trailing bracket), front drive sprocket (13 teeth), rear idler, T51
rubber-block track of 6 in. pitch, 16.56 in. wide.

Paint: olive drab (the game puts its scheme on `paint`), white Allied stars (in a circle on the sponsons, plain on
the turret sides), bumper codes of the 743rd Tank Battalion of the First Army ("1A", "743" and the tank triangle,
"B-9") on the transmission cover and the rear.

Variants (`--only m4a1|m4a1dd`, both by default):
  m4a1    with the deep-wading trunks of the Normandy landings (air intake trunk on the rear deck, exhaust trunk
          on the rear plate), as the 743rd's tanks landed from LCTs.
  m4a1dd  no trunks; the DD flotation screen: the boat-shaped deck girder round the hull at sponson level with the
          canvas folded on it (`dd_screen_down`) or raised on its struts and air pillars with three steel hoops
          (`dd_screen_up`), and the two propellers at the rear driven off the idlers. The game shows the raised screen
          in deep water (top-level meshes dd_screen_up / dd_screen_down, material `canvas`).

Extra empties: cam_driver (top level, at the driver's hood periscope), cam_gunner (child of `gun`, at the M70),
cam_commander (child of `turret`, in the hatch), bow_mg_muzzle (top level, the bow MG). `mg_muzzle` is the coax.

Run: blender -b --factory-startup --python tools/blender/tanks/m4a1.py [-- --only m4a1 --preview <dir> [--views a,b]]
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

import pz3e as P3  # noqa: E402  (mk, hatch)
import tank_lib as T  # noqa: E402
import wlib as W  # noqa: E402
from tank_lib import Frame, box, cyl, lathe, prism, rect, rod  # noqa: E402

TAU = 2 * math.pi
SPEC = dict(length=5.84, width=2.62, height=2.74, turret=(1.88, 2.1, 0.78), turretForward=0.15, barrelLength=2.45)

BELLY = 0.43     # 17 in. ground clearance
F = 1.0          # sponson floor over the tracks
R = 1.88         # hull roof / engine deck
HX = 0.70        # half width of the lower hull between the tracks (bogie brackets bolt on here)
SX0 = 1.25       # half width of the sponsons at the floor
SIDE_IN = 0.07   # cast sides lean in by this much from floor to roof
TX = 1.055       # track centre line (83 in. tread)
TW = 0.421       # 16.56 in. track
FX = 1.31        # outer edge of the fenders
GL_Y = 1.52      # glacis top edge (y)
NOSE = (2.72, 1.06)  # glacis bottom edge (y, z), on the transmission cover flange
GL_K = (R - NOSE[1]) / (NOSE[0] - GL_Y)  # glacis fall per metre: 56 degrees from vertical
TUR = V((0.0, SPEC['turretForward'], R))
Z0 = R + 0.03    # turret casting bottom
TH = 0.71        # turret casting height (roof at Z0 + TH)

WHEEL_R = 0.254                      # 20 in. road wheels
TRACK_T = 0.06
WHEEL_Z = TRACK_T + WHEEL_R
BOGIE_Y = [1.50, -0.02, -1.54]
BOGIE_DY = 0.30
WHEEL_Y = [y + d for y in BOGIE_Y for d in (BOGIE_DY, -BOGIE_DY)]
PITCH = 0.152                        # 6 in.
SPROCKET = (2.45, 0.66, PITCH / (2 * math.sin(math.pi / 13)), 13)
IDLER = (-2.50, 0.44, 0.254)
ROLLERS = [(y - 0.33, 0.78, 0.10) for y in BOGIE_Y]

OD = 0x4c4d33        # olive drab (preview; the game replaces `paint`)
WHITE = 0xe4e2d8
CANVAS = 0x8a8460      # khaki-olive rubberised canvas of the DD screen (lighter than the olive drab hull)


def mk(name, bm):
    return P3.mk(name, bm)


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------------------------------------
# The cast upper hull: rings across the hull (x-z) lofted along y
# ------------------------------------------------------------------------------------------------
def glacis_z(y):
    return R - (y - GL_Y) * GL_K


def top_z(y):
    t = smooth(1.40, 1.66, y)
    z = R * (1 - t) + min(R, glacis_z(y)) * t
    if y < -2.55:
        z -= 0.05 * smooth(-2.55, -2.87, y)  # the rear deck edge rolls down into the cast rear plate
    return z


def half_w(y):
    w = SX0
    if y > 2.30:
        w -= 0.22 * ((y - 2.30) / (NOSE[0] - 2.30)) ** 2  # rounded cast nose corners
    if y < -2.80:
        w -= 0.04 * smooth(-2.80, -2.87, y)
    return w


def side_x(y, z):
    """Outer face of the sponson side at height z (the cast side leans in)."""
    return half_w(y) - SIDE_IN * (z - F) / (R - F)


def hull_ring(y, scale=1.0):
    top, w = top_z(y), half_w(y)
    h = top - F
    rt, rb = min(0.15, 0.45 * h), min(0.03, 0.3 * h)
    xt = side_x(y, top)
    right = []
    for a in (-90, -45, 0):
        a = math.radians(a)
        right.append((w - rb + rb * math.cos(a), F + rb + rb * math.sin(a)))
    for a in (0, 22.5, 45, 67.5, 90):
        a = math.radians(a)
        right.append((xt - rt + rt * math.cos(a), top - rt + rt * math.sin(a)))
    pts = right + [(-x, z) for x, z in reversed(right)]
    return [V((x * scale, y, F + (z - F) * scale if scale != 1.0 else z)) for x, z in pts]


HULL_Y = [-2.87, -2.84, -2.78, -2.6, -2.2, -1.2, 0.0, 1.0, 1.36, 1.44, 1.52, 1.6, 1.7, 1.85, 2.05, 2.25, 2.4, 2.52,
          2.61, 2.67, 2.705, 2.72]
HULL_Y_L = [-2.87, -2.78, -2.6, 1.36, 1.52, 1.7, 2.3, 2.6, 2.72]


def upper_hull(k):
    k.add(T.loft_rings('upper_hull', [hull_ring(y) for y in HULL_Y]), 'paint')
    k.add(T.loft_rings('upper_hull_l', [hull_ring(y) for y in HULL_Y_L]), 'paint', lod=1)
    prof = [(-2.87, F), (NOSE[0], F), NOSE, (GL_Y, R), (-2.87, R)]
    k.hit_profile('hull', prof, -SX0 - 0.02, SX0 + 0.02, boxes=3)


# lower hull tub between the tracks (y, z) and the transmission cover profile
LOW = [(2.35, BELLY), (-2.58, BELLY), (-2.84, 0.62), (-2.85, F + 0.01), (2.40, F + 0.01)]
COVER = [(2.28, BELLY), (2.50, 0.465), (2.66, 0.57), (2.77, 0.73), (2.805, 0.90), (2.77, 1.035), (2.70, 1.085), (2.36, 1.085)]
CX = 0.93   # transmission cover half width (final drive housings at its ends)


def lower_hull(k):
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.01), 'paint', lod=2)
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=2)
    k.add(prism('trans_cover', COVER, -CX, CX, 'X', bev=0.02), 'paint')
    k.add(prism('trans_cover_l', COVER, -CX, CX, 'X'), 'paint', lod=1)
    k.hit_profile('hull', COVER, -CX, CX, boxes=1)
    B = k.bolts['hull']
    # the bolted flanges of the three-piece cover and the row joining it to the hull
    for x in (-0.31, 0.31):
        c = V((2.45, 0.80))
        arc = [V(p) for p in COVER[1:7]]
        fl = [tuple(p + (p - c).normalized() * 0.022) for p in arc] + [tuple(p - (p - c).normalized() * 0.03) for p in reversed(arc)]
        k.add(prism('cover_flange', fl, x - 0.022, x + 0.022, 'X'), 'paint')
        for y, z in ((2.52, 0.49), (2.68, 0.6), (2.78, 0.76), (2.81, 0.9), (2.78, 1.02)):
            for dx in (-0.034, 0.034):
                B.add((x + dx, y + 0.02, z + 0.012), (0, 0.6, 0.8 if z > 0.8 else -0.2))
    for i in range(14):
        x = -0.86 + i * (1.72 / 13)
        B.add((x, 2.71, 1.092), (0, 0.3, 1))
    # towing clevises under the nose
    for s in (-1, 1):
        x = s * 0.55
        lug = [(2.48, 0.40), (2.66, 0.47), (2.72, 0.56), (2.62, 0.60), (2.50, 0.52)]
        for dx in (-0.045, 0.045):
            k.add(prism('clevis', lug, x + dx - 0.015, x + dx + 0.015, 'X', bev=0.004), 'paint')
        k.add(cyl('clevis_pin', 0.022, 0.13, (x, 2.64, 0.52), axis='X', segs=8), 'steel')
        k.add(T.torus_arc('shackle', 0.06, 0.016, math.radians(200), math.radians(340), (x, 2.70, 0.54), rot=(0, 0, math.pi / 2), segs=8, tube=6), 'steel')
    # final drive housings out to the sprockets
    for s in (-1, 1):
        k.add(cyl('final_drive', 0.17, 0.05, (s * (CX + 0.02), SPROCKET[0], SPROCKET[1]), axis='X', segs=16, bev=0.01), 'paint')
        for q in range(8):
            a = TAU * q / 8
            B.add((s * (CX + 0.045), SPROCKET[0] + 0.13 * math.cos(a), SPROCKET[1] + 0.13 * math.sin(a)), (s, 0, 0))
    # rear: towing pintle, idler brackets
    k.add(box('pintle_block', (0.2, 0.1, 0.16), (0, -2.79, 0.62), bev=0.01), 'paint')
    k.add(T.torus_arc('pintle', 0.06, 0.02, math.radians(-160), math.radians(160), (0, -2.9, 0.62), rot=(0, 0, 0), segs=10, tube=6), 'steel')
    for s in (-1, 1):
        iy, iz, _ = IDLER
        k.add(box('idler_bracket', (0.17, 0.42, 0.26), (s * (HX + 0.075), iy + 0.14, iz + 0.12), bev=0.015), 'paint')
        k.add(cyl('idler_spindle', 0.06, TX - 0.14 - HX, (s * (HX + (TX - 0.14 - HX) / 2), iy, iz), axis='X', segs=10), 'steel')


# ------------------------------------------------------------------------------------------------
# Glacis, hoods, hatches, deck, rear
# ------------------------------------------------------------------------------------------------
GN = V((0, GL_K, 1)).normalized()            # glacis outward normal
GV = V((0, -1, GL_K)).normalized()            # up the glacis
GLF = Frame(V((0, NOSE[0], NOSE[1])), (-1, 0, 0), GV)   # a = tank's left, b = metres up from the nose
GL_LEN = (V((0, GL_Y, R)) - V((0, NOSE[0], NOSE[1]))).length


def gl_b(y):
    return (NOSE[0] - y) * math.sqrt(1 + GL_K * GL_K)


def glacis(k):
    B = k.bolts['hull']
    R_ = k.rivets
    # driver's (left) and assistant driver's (right) hoods: the hatch hoods stand out of the glacis; 25 mm applique
    # plates welded on their fronts (1943-44)
    hood = [(1.36, 1.80), (1.36, R + 0.035), (1.74, R + 0.035), (1.98, glacis_z(1.98) + 0.06), (1.98, 1.45)]
    for s in (-1, 1):
        x = s * 0.50
        k.add(prism('hood', hood, x - 0.27, x + 0.27, 'X', bev=0.03), 'paint', lod=2)
        a = (V(hood[2]) - V(hood[3]))
        fv = V((0, a.x, a.y)).normalized() * -1
        f = Frame(V((0, hood[3][0], hood[3][1])), (-1, 0, 0), -fv)
        L = a.length
        k.add(f.plate('hood_applique', rect(0.62, L + 0.06, -x, L / 2 - 0.02, chamfer=0.04), 0.025, h=0.028, bev=0.004), 'paint')
        for da in (-0.27, 0.27):
            for db in (0.04, L - 0.06):
                R_.add(f.p(-x + da, db, 0.03), f.n, r=0.013)
        # the hood periscope (fixed, in the hood roof)
        T.periscope_simple(k, (x + s * 0.06, 1.62, R + 0.035), h=0.1, w=0.11, group='hull')
    # the bow .30 cal M1919A4 in its ball mount, right of the glacis (assistant driver)
    bp = GLF.p(-0.47, gl_b(2.18), 0.0)
    k.add(lathe('bow_boss', [(0, 0.16), (0.03, 0.16), (0.06, 0.13), (0.075, 0.09), (0.075, 0.0)], axis='Y', segs=16), 'paint',
          xform=(bp, GN, GV))
    ball = bp + GN * 0.07
    k.add(T.revolve('bow_ball', [(-0.09, 0), (-0.08, 0.05), (-0.04, 0.085), (0.0, 0.095), (0.04, 0.085), (0.075, 0.05), (0.085, 0)],
                    segs=14, axis='Y', closed=False), 'paint', xform=(ball, V((0, 1, 0)), V((0, 0, 1))))
    k.add(lathe('bow_mg', [(0.08, 0.0), (0.08, 0.028), (0.36, 0.026), (0.37, 0.012), (0.44, 0.011), (0.44, 0.0)], axis='Y', segs=8,
                loc=ball), 'dark')
    k.bow_mg_muzzle = ball + V((0, 0.44, 0))
    # headlights with brush guards, and the blackout markers
    for s in (-1, 1):
        x = s * 0.86
        y = 2.52
        p = V((x, y + 0.02, glacis_z(y) + 0.13))
        T.headlight(k, p, r=0.075, depth=0.12)
        k.add(box('lamp_base', (0.08, 0.08, 0.04), (x, y - 0.05, glacis_z(y - 0.05) + 0.02), rot=(math.atan(GL_K), 0, 0)), 'paint')
        guard = [V((x - 0.13, y - 0.12, glacis_z(y - 0.12))), V((x - 0.13, y + 0.08, glacis_z(y) + 0.23)), V((x - 0.06, y + 0.15, glacis_z(y) + 0.27)),
                 V((x + 0.06, y + 0.15, glacis_z(y) + 0.27)), V((x + 0.13, y + 0.08, glacis_z(y) + 0.23)), V((x + 0.13, y - 0.12, glacis_z(y - 0.12)))]
        k.add(T.mark_round(T.sweep('brush_guard', guard, 0.012, segs=6)), 'paint')
        k.add(box('marker', (0.06, 0.05, 0.06), (s * 1.02, 2.40, glacis_z(2.40) + 0.06), bev=0.008), 'paint')
        k.add(box('marker_lens', (0.04, 0.006, 0.03), (s * 1.02, 2.426, glacis_z(2.40) + 0.065)), 'glass')
    # siren on the left of the glacis
    sp = V((-0.62, 2.58, glacis_z(2.58) + 0.09))
    k.add(lathe('siren', [(-0.09, 0), (-0.09, 0.07), (0.05, 0.075), (0.08, 0.06), (0.08, 0.0)], axis='Y', segs=14, loc=sp), 'paint')
    k.add(box('siren_foot', (0.05, 0.05, 0.08), sp - V((0, 0, 0.07))), 'paint')
    # spare T51 track links on the lower glacis (extra protection, as in Normandy), in their bracket bar
    bl = 0.30
    for i in range(6):
        a = -0.62 + i * 0.248
        lp = GLF.p(a, bl, 0.035)
        k.add(box('spare_link', (0.21, 0.13, 0.05), (0, 0, 0)), 'rubber', xform=(lp, GV, GN))
        for d in (-0.115, 0.115):
            k.add(box('spare_conn', (0.03, 0.15, 0.05), (0, 0, 0)), 'steel', xform=(lp + GLF.u * d, GV, GN))
    k.add(GLF.plate('link_bar', rect(1.5, 0.04, 0.0, bl + 0.09), 0.02, h=0.03), 'paint')
    for a in (-0.72, 0.72):
        k.add(GLF.plate('link_lug', rect(0.04, 0.2, a, bl + 0.02), 0.04, h=0.05), 'paint')
    # lifting rings on the glacis corners
    for a in (-0.98, 0.98):
        T.lifting_eye(k, GLF.p(a, GL_LEN - 0.25, 0.0), GN)
    _ = B


def roof(k):
    rf = Frame((0, 0, R), (1, 0, 0), (0, 1, 0))
    # small hatches over the driver (left) and the assistant driver (right), each with an M6 periscope
    for s in (-1, 1):
        x = s * 0.50
        P3.hatch(k, rf, x, 1.20, 0.40, 0.34, hinge_side='right' if s > 0 else 'left', lift=0.012, chamfer=0.05)
        T.periscope_simple(k, (x - s * 0.06, 1.33, R + 0.03), h=0.09, w=0.1, group='hull')
    # ventilator between the hatches
    k.add(lathe('hull_vent', [(0, 0.1), (0.02, 0.1), (0.04, 0.08), (0.07, 0.05), (0.075, 0.0)], axis='Z', segs=14, loc=(0, 1.30, R)), 'paint')
    # turret ring splash guard
    k.add(lathe('ring_guard', [(0, 0.95), (0.03, 0.95), (0.03, 0.93)], axis='Z', segs=36, loc=TUR + V((0, 0, 0.0))), 'paint')
    # engine deck: the two engine doors with fuel fillers, the rear grille (under the intake trunk on the wading tank)
    for s in (-1, 1):
        P3.hatch(k, rf, s * 0.42, -1.48, 0.76, 1.05, hinge_side='right' if s > 0 else 'left', lift=0.01, chamfer=0.04)
        for y in (-1.05, -2.0):
            k.add(lathe('filler', [(0, 0.06), (0.012, 0.06), (0.025, 0.045), (0.03, 0.0)], axis='Z', segs=10, loc=(s * 0.98, y, R)), 'paint')
        T.lifting_eye(k, (s * 1.0, -2.6, R))
        T.lifting_eye(k, (s * 1.02, 0.95, R))
    if not k.wading:
        T.louvre_grille(k, (0, -2.42, R), (1.5, 0.52), 6, normal=(0, 0, 1), along=(0, 1, 0), tilt=24)
    # tools on the deck edges
    gz = R
    T.tool_shovel(k, (-1.0, -0.82, gz + 0.02), along=(0, -1, 0))
    T.tool_axe(k, (-0.98, -1.75, gz + 0.02), along=(0, -1, 0))
    T.tool_crowbar(k, (1.0, -0.8, gz + 0.02), along=(0, -1, 0), length=1.4)
    T.tool_sledge(k, (0.97, -1.75, gz + 0.02), along=(0, -1, 0))
    # antenna mount on the right rear of the hull roof (the radio is in the bustle; the mast base on the turret)


def rear(k):
    # cast rear plate details: exhaust deflector, oil-bath air cleaners, tail lights, rear fenders
    rz = 0.97
    if not k.wading:
        defl = [(-2.86, rz + 0.06), (-2.86, rz - 0.04), (-3.0, rz - 0.18), (-3.06, rz - 0.34), (-3.045, rz - 0.36), (-2.985, rz - 0.2), (-2.85, rz - 0.06)]
        k.add(prism('exhaust_deflector', defl, -0.78, 0.78, 'X'), 'paint', lod=2)
        for x in (-0.6, 0.0, 0.6):
            k.add(box('deflector_rib', (0.03, 0.14, 0.12), (x, -2.93, rz - 0.12), rot=(math.radians(35), 0, 0)), 'paint')
    for s in (-1, 1):
        x = s * 0.88
        k.add(cyl('air_cleaner', 0.13, 0.42, (x, -2.99, 1.45), axis='Z', segs=14, bev=0.01), 'paint')
        k.add(cyl('air_cleaner_cap', 0.14, 0.04, (x, -2.99, 1.68), axis='Z', segs=14), 'paint')
        for z in (1.3, 1.6):
            k.add(box('cleaner_strap', (0.3, 0.2, 0.03), (x, -2.92, z)), 'paint')
        k.add(rod('cleaner_pipe', (x, -2.92, 1.66), (x * 0.9, -2.85, 1.78), 0.035, segs=8), 'paint')
        # tail light with its guard
        k.add(box('tail_lamp', (0.1, 0.06, 0.1), (s * 1.1, -2.89, 1.28), bev=0.01), 'paint')
        k.add(box('tail_lens', (0.06, 0.006, 0.04), (s * 1.1, -2.922, 1.29)), 'glass')
        # rear fender over the idler
        prof = [(-2.62, F - 0.01), (-2.98, F - 0.07), (-2.98, F - 0.075), (-2.62, F - 0.015)]
        x0, x1 = (0.84, FX - 0.02) if s > 0 else (-FX + 0.02, -0.84)
        k.add(prism('rear_fender', prof, x0, x1, 'X'), 'paint', lod=2)


def fenders(k):
    """Front fenders over the sprockets, the sandshield rails along the sponsons."""
    for s in (-1, 1):
        x0, x1 = (0.95, FX) if s > 0 else (-FX, -0.95)
        top = [(2.30, F - 0.005), (2.62, F - 0.01), (2.93, F - 0.09)]
        prof = top + [(y, z - 0.008) for y, z in reversed(top)]
        k.add(prism('front_fender', prof, x0, x1, 'X'), 'paint', lod=2)
        lip = top + [(y, z - 0.06) for y, z in reversed(top)]
        lx0, lx1 = (FX - 0.006, FX) if s > 0 else (-FX, -FX + 0.006)
        k.add(prism('fender_lip', lip, lx0, lx1, 'X'), 'paint')
        k.add(box('fender_brace', (0.02, 0.3, 0.12), (s * 1.12, 2.48, F - 0.07), rot=(math.radians(-12), 0, 0)), 'paint')
        # sandshield rail along the bottom of the sponson
        k.add(box('sandshield_rail', (0.03, 4.95, 0.05), (s * (SX0 + 0.012), -0.18, F + 0.03)), 'paint')
        for y in (-2.5, -1.25, 0.0, 1.25, 2.1):
            k.bolts['hull'].add((s * (SX0 + 0.028), y, F + 0.03), (s, 0, 0), r=0.01)


def sponsons(k):
    """25 mm applique plates welded over the ammunition racks, white stars in circles."""
    for s in (-1, 1):
        z0, z1 = 1.12, 1.74
        zc = (z0 + z1) / 2
        v = V((-s * SIDE_IN / (R - F), 0, 1)).normalized()
        y0, y1 = (0.18, 1.02) if s > 0 else (0.28, 0.98)
        o = V((s * side_x((y0 + y1) / 2, zc), 0, zc))
        f = Frame(o, (0, s, 0), v)
        a0, a1 = s * y0, s * y1
        k.add(f.plate('applique', rect(abs(a1 - a0), z1 - z0, (a0 + a1) / 2, 0.0, chamfer=0.05), 0.025, h=0.026, bev=0.004), 'paint', lod=2)
        # star in a circle aft of the plate
        sc = V((s * side_x(-0.75, 1.42), 0, 1.42))
        sf = Frame(sc, (0, s, 0), v)
        star(k, sf, s * -0.75, 0.0, 0.21, lift=0.004, circle=0.27)
        star(k, sf, s * -0.75, 0.0, 0.21, lift=0.008, circle=0.27, lod=1)


# ------------------------------------------------------------------------------------------------
# Markings: flat white meshes (stars, bumper codes) in the decal_white material
# ------------------------------------------------------------------------------------------------
def star_pts(rad):
    out = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = rad if i % 2 == 0 else rad * 0.382
        out.append((r * math.cos(a), r * math.sin(a)))
    return out


def star(k, f, a, b, rad, lift=0.004, circle=0.0, group='hull', lod=0, mapper=None):
    """Five-pointed star centred at (a, b) on Frame f (or through mapper(s, t) -> point), optionally inside a ring."""
    P = mapper or (lambda s, t: f.p(a + s, b + t, lift))
    bm = bmesh.new()
    c = bm.verts.new(P(0, 0))
    ring = [bm.verts.new(P(x, y)) for x, y in star_pts(rad)]
    for i in range(10):
        bm.faces.new((c, ring[i], ring[(i + 1) % 10]))
    if circle > 0:
        n = 36
        w = 0.035
        ro = [bm.verts.new(P(circle * math.cos(TAU * i / n), circle * math.sin(TAU * i / n))) for i in range(n)]
        ri = [bm.verts.new(P((circle - w) * math.cos(TAU * i / n), (circle - w) * math.sin(TAU * i / n))) for i in range(n)]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((ri[i], ro[i], ro[j], ri[j]))
    k.add(mk('star', bm), 'decal_white', group=group, lod=lod)


# stencil glyphs: rectangles in a 1 x 1.6 cell
GLYPHS = {
    '1': [(0.39, 0, 0.61, 1.6)],
    '7': [(0, 1.38, 1, 1.6), (0.62, 0, 0.84, 1.38)],
    '4': [(0, 0.62, 1, 0.84), (0.68, 0, 0.9, 1.6), (0, 0.84, 0.22, 1.6)],
    '3': [(0, 1.38, 1, 1.6), (0.25, 0.69, 1, 0.91), (0, 0, 1, 0.22), (0.78, 0.22, 1, 1.38)],
    'A': [(0, 0, 0.22, 1.38), (0.78, 0, 1, 1.38), (0.1, 1.38, 0.9, 1.6), (0.22, 0.66, 0.78, 0.88)],
    'B': [(0, 0, 0.22, 1.6), (0.22, 1.38, 0.8, 1.6), (0.22, 0.69, 0.8, 0.91), (0.22, 0, 0.8, 0.22), (0.8, 0.91, 1, 1.38), (0.8, 0.22, 1, 0.69)],
    '-': [(0.15, 0.69, 0.85, 0.91)],
    '9': [(0, 1.38, 1, 1.6), (0, 0.69, 1, 0.91), (0, 0, 1, 0.22), (0.78, 0.22, 1, 1.38), (0, 0.91, 0.22, 1.38)],
}


def stencil(k, f, a, b, text, h, lift=0.005, group='hull'):
    """Bumper code centred at (a, b) on Frame f (u reads left to right as seen from outside), glyphs h tall.
    '^' is the hollow triangle of an armoured unit."""
    s = h / 1.6
    gap = 0.35 * s
    widths = [s for _ in text]
    total = sum(widths) + gap * (len(text) - 1)
    x = a - total / 2
    bm = bmesh.new()
    for ch in text:
        if ch == '^':
            tri = [(0, 0), (1, 0), (0.5, 1.6)]
            t = 0.2
            for i in range(3):
                p0, p1 = V(tri[i]), V(tri[(i + 1) % 3])
                d = (p1 - p0).normalized()
                nrm = V((-d.y, d.x)) * t
                q = [p0, p1, p1 + nrm, p0 + nrm]
                bm.faces.new([bm.verts.new(f.p(x + qq.x * s, b - h / 2 + qq.y * s, lift)) for qq in q])
        elif ch != ' ':
            for x0, y0, x1, y1 in GLYPHS[ch]:
                bm.faces.new([bm.verts.new(f.p(x + u * s, b - h / 2 + v * s, lift)) for u, v in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
        x += s + gap
    k.add(mk('code', bm), 'decal_white', group=group)


def markings(k):
    # bumper codes on the transmission cover: First Army, 743rd Tank Battalion, B Company tank 9
    n = V((0, 0.93, 0.36)).normalized()
    cf = Frame(V((0, 2.788, 0.955)), (-1, 0, 0), n.cross(V((-1, 0, 0))))
    for a, txt in ((-0.62, '1A'), (0.0, '743^'), (0.62, 'B-9')):
        stencil(k, cf, a, 0.0, txt, 0.085, lift=0.012)
    # and on the rear plate (on the exhaust trunk of the wading tank)
    rf = Frame(V((0, -3.185 if k.wading else -2.875, 1.2)), (1, 0, 0), (0, 0, 1))
    for a, txt in ((-0.45, '1A'), (0.0, '743^'), (0.45, 'B-9')):
        stencil(k, rf, a, 0.0, txt, 0.07, lift=0.006)


# ------------------------------------------------------------------------------------------------
# Running gear: VVSS bogies
# ------------------------------------------------------------------------------------------------
def bogies(k):
    B = k.bolts['hull']
    for s in (-1, 1):
        for yc in BOGIE_Y:
            # the bogie bracket casting bolted to the hull side, with the track skid / roller bracket on top
            xb0, xb1 = HX, HX + 0.15
            k.add(box('bogie_bracket', (xb1 - xb0, 0.34, 0.46), (s * (xb0 + xb1) / 2, yc, 0.74), bev=0.03), 'paint', lod=2)
            k.add(box('bracket_flange', (0.03, 0.44, 0.52), (s * (HX + 0.015), yc, 0.74), bev=0.008), 'paint')
            for dy in (-0.19, 0.19):
                for z in (0.55, 0.74, 0.93):
                    B.add((s * (HX + 0.03), yc + dy, z), (s, 0, 0))
            # volute spring housing between the arms
            k.add(lathe('volute', [(0, 0.0), (0, 0.085), (0.04, 0.09), (0.18, 0.075), (0.2, 0.06), (0.2, 0.0)], axis='Z', segs=12,
                        loc=(s * (HX + 0.09), yc, 0.40)), 'paint')
            for sg in (1, -1):
                pivot = V((s * (HX + 0.11), yc + sg * 0.11, 0.52))
                hub = V((s * (HX + 0.11), yc + sg * BOGIE_DY, WHEEL_Z))
                d = hub - pivot
                along = d.normalized()
                k.add(box('bogie_arm', (0.07, d.length + 0.08, 0.1), (0, 0, 0), bev=0.012), 'paint',
                      xform=((pivot + hub) / 2, along, V((1, 0, 0)).cross(along)))
                k.add(cyl('arm_pivot', 0.055, 0.1, pivot, axis='X', segs=8), 'paint')
                k.add(cyl('axle', 0.045, TX - 0.11 - (HX + 0.11), (s * (HX + 0.11 + (TX - 0.11 - HX - 0.11) / 2), hub.y, hub.z), axis='X', segs=8), 'steel')
                # the arm's upper end bearing on the spring seat
                k.add(box('spring_seat', (0.08, 0.12, 0.05), (s * (HX + 0.09), yc + sg * 0.06, 0.62)), 'paint')
            # the bracket housing over the wheels (volute springs inside), the track skid on top
            hs = [(yc - 0.20, 0.585), (yc + 0.20, 0.585), (yc + 0.25, 0.66), (yc + 0.24, 0.71), (yc - 0.21, 0.71), (yc - 0.24, 0.66)]
            x0, x1 = (HX, 1.17) if s > 0 else (-1.17, -HX)
            k.add(prism('bogie_housing', hs, x0, x1, 'X', bev=0.02), 'paint', lod=2)
            k.add(box('track_skid', (0.12, 0.3, 0.03), (s * TX, yc + 0.06, 0.725)), 'steel')
            for dy in (-0.12, 0.12):
                k.add(cyl('housing_boss', 0.05, 0.03, (s * 1.18, yc + dy, 0.645), axis='X', segs=8), 'paint')
            # trailing return-roller bracket (mid-production heavy-duty bogie)
            ry, rz = yc - 0.33, ROLLERS[0][1]
            k.add(box('roller_bracket', (0.12, 0.2, 0.1), (s * (HX + 0.1), yc - 0.26, 0.76), bev=0.01), 'paint')
            k.add(box('roller_arm', (0.06, 0.1, 0.14), (s * (HX + 0.16), ry, rz), bev=0.008), 'paint')
            k.add(cyl('roller_axle', 0.03, TX - 0.09 - (HX + 0.16), (s * (HX + 0.16 + (TX - 0.09 - HX - 0.16) / 2), ry, rz), axis='X', segs=8), 'steel')


def track_link(k):
    """T51 rubber-block link: the rubber block, steel end connectors over the pins, the centre guide horn."""
    p = k.link_pitch
    bm = bmesh.new()
    t = TRACK_T / 2
    hw = TW / 2
    m_rub, m_steel = 0, 1

    def boxf(x0, x1, y0, y1, z0, z1, mi, chamf=0.0):
        c = chamf
        prof = [(y0 + c, z0), (y1 - c, z0), (y1, z0 + c), (y1, z1 - c), (y1 - c, z1), (y0 + c, z1), (y0, z1 - c), (y0, z0 + c)] if c else \
            [(y0, z0), (y1, z0), (y1, z1), (y0, z1)]
        a = [bm.verts.new((x0, y, z)) for y, z in prof]
        b = [bm.verts.new((x1, y, z)) for y, z in prof]
        fs = [bm.faces.new(list(reversed(a))), bm.faces.new(b)]
        n = len(prof)
        for i in range(n):
            j = (i + 1) % n
            fs.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        for fc in fs:
            fc.material_index = mi
    # the rubber block (outer side is -Z), in two halves either side of the guide
    boxf(-hw + 0.035, -0.022, -0.43 * p, 0.43 * p, -t - 0.004, t - 0.008, m_rub, chamf=0.012)
    boxf(0.022, hw - 0.035, -0.43 * p, 0.43 * p, -t - 0.004, t - 0.008, m_rub, chamf=0.012)
    # the steel body between them (the wheel path) and the pin bosses
    boxf(-0.024, 0.024, -0.46 * p, 0.46 * p, -t + 0.006, t - 0.004, m_steel)
    for sx in (-1, 1):
        # end connectors clamping the pins of this link and the next
        boxf(sx * hw - (0.035 if sx > 0 else 0), sx * hw + (0.0 if sx > 0 else 0.035), -0.5 * p, 0.5 * p, -t * 0.55, t * 0.55, m_steel, chamf=0.008)
    # centre guide horn on the inner side
    boxf(-0.018, 0.018, -0.2 * p, 0.2 * p, t - 0.006, t + 0.075, m_steel, chamf=0.008)
    me = bpy.data.meshes.new('track_link')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(k.mats['rubber'])
    me.materials.append(k.mats['steel'])
    old = k.track_link.data
    k.track_link.data = me
    bpy.data.meshes.remove(old)
    k.track_link.data.name = 'track_link'


# ------------------------------------------------------------------------------------------------
# Deep-wading trunks (standard tank) and the DD screen and propellers
# ------------------------------------------------------------------------------------------------
def sheet_box(name, pts_xy, z0, z1, t=0.012):
    """Open-topped sheet-metal trunk: walls of thickness t round the plan polygon, closed bottom rim, open top."""
    outer = T._ccw(list(pts_xy))
    inner = T.offset_poly(outer, -t)
    bm = bmesh.new()
    ob = [bm.verts.new((x, y, z0)) for x, y in outer]
    ot = [bm.verts.new((x, y, z1)) for x, y in outer]
    ib = [bm.verts.new((x, y, z0)) for x, y in inner]
    it = [bm.verts.new((x, y, z1 - 0.002)) for x, y in inner]
    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((ob[i], ob[j], ot[j], ot[i]))
        bm.faces.new((ib[j], ib[i], it[i], it[j]))
        bm.faces.new((ot[i], ot[j], it[j], it[i]))
        bm.faces.new((ob[j], ob[i], ib[i], ib[j]))
    bm.normal_update()
    return mk(name, bm)


def wading_trunks(k):
    # air intake trunk over the rear deck grille
    k.add(box('intake_base', (1.56, 0.62, 0.12), (0, -2.42, R + 0.06), bev=0.01), 'paint', lod=2)
    plan = [(-0.66, -2.70), (0.66, -2.70), (0.66, -2.16), (-0.66, -2.16)]
    k.add(sheet_box('intake_trunk', plan, R + 0.12, 2.48), 'paint')
    k.add(box('intake_trunk_l', (1.32, 0.54, 2.48 - R - 0.12), (0, -2.43, (R + 0.12 + 2.48) / 2)), 'paint', lod=1)
    for z in (2.1, 2.46):
        k.add(box('trunk_band', (1.35, 0.57, 0.035), (0, -2.43, z)), 'paint')
    k.add(box('intake_screen', (1.28, 0.5, 0.01), (0, -2.43, 2.42)), 'dark')
    for s in (-1, 1):
        k.add(rod('trunk_stay', (s * 0.66, -2.16, 2.3), (s * 0.95, -1.6, R + 0.02), 0.014, segs=6), 'steel')
    # exhaust trunk on the rear plate, over the exhaust outlets, its top bent back
    eplan = [(-0.6, -3.18), (0.6, -3.18), (0.6, -2.88), (-0.6, -2.88)]
    k.add(sheet_box('exhaust_trunk', eplan, 0.66, 2.36), 'paint')
    k.add(box('exhaust_trunk_l', (1.2, 0.3, 1.7), (0, -3.03, 1.51)), 'paint', lod=1)
    hood = [(-3.18, 2.30), (-3.18, 2.36), (-3.32, 2.52), (-3.36, 2.50), (-3.22, 2.30)]
    k.add(prism('exhaust_hood', hood, -0.62, 0.62, 'X'), 'paint')
    for z in (0.9, 1.5, 2.1):
        k.add(box('trunk_band', (1.23, 0.33, 0.035), (0, -3.03, z)), 'paint')
    for s in (-1, 1):
        k.add(box('trunk_bracket', (0.06, 0.12, 0.08), (s * 0.5, -2.85, 1.95)), 'paint')


def dd_outline(off=0.0):
    """Plan of the DD screen (x, y): a boat's plan, the stern squared off with rounded corners, straight sides and
    a full rounded bow (a half ellipse) standing ahead of the nose."""
    pts = [(1.2, -2.98), (1.32, -2.92), (1.36, -2.8), (1.36, 1.9)]
    for i in range(1, 12):
        a = math.pi * i / 12
        pts.append((1.36 * math.cos(a), 1.9 + 1.4 * math.sin(a)))
    pts += [(-1.36, 1.9), (-1.36, -2.8), (-1.32, -2.92), (-1.2, -2.98)]
    return T.offset_poly(pts, off) if off else T._ccw(pts)


def dd_screen(k):
    """The boat deck (welded girder round the hull at sponson level) in the hull, and the two screen states as
    top-level meshes for the game to switch."""
    z0 = F - 0.04
    deck_o, deck_i = dd_outline(0.0), dd_outline(-0.16)
    bm = bmesh.new()
    a = [bm.verts.new((x, y, z0)) for x, y in deck_o]
    b = [bm.verts.new((x, y, z0 + 0.06)) for x, y in deck_o]
    c = [bm.verts.new((x, y, z0)) for x, y in deck_i]
    d = [bm.verts.new((x, y, z0 + 0.06)) for x, y in deck_i]
    n = len(deck_o)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
        bm.faces.new((c[j], c[i], d[i], d[j]))
        bm.faces.new((b[i], b[j], d[j], d[i]))
        bm.faces.new((a[j], a[i], c[i], c[j]))
    k.add(mk('dd_deck', bm), 'paint', lod=2)
    # the bow struts under the pointed deck ahead of the nose
    for x in (-0.6, 0.0, 0.6):
        k.add(rod('bow_strut', (x * 0.5, 2.75, 0.98), (x, 3.12, z0 + 0.03), 0.02, segs=6), 'steel')
    # the two propellers behind the tracks, on arms from the idler hubs (raised for land)
    for s in (-1, 1):
        hubp = V((s * 0.66, -3.06, 0.58))
        k.add(rod('prop_arm', V((s * (TX - 0.16), IDLER[0], IDLER[1])), hubp + V((0, 0.12, 0)), 0.045, segs=8), 'paint')
        k.add(box('prop_gearbox', (0.16, 0.22, 0.18), hubp + V((0, 0.16, 0)), bev=0.02), 'paint')
        k.add(lathe('prop_hub', [(-0.12, 0), (-0.12, 0.05), (0.04, 0.06), (0.08, 0.03), (0.1, 0.0)], axis='Y', segs=10, loc=hubp), 'brass')
        for q in range(3):
            ang = TAU * q / 3 + (0.3 if s > 0 else -0.3)
            dr = V((math.cos(ang), 0, math.sin(ang)))
            blade = box('prop_blade', (0.08, 0.025, 0.24), (0, 0, 0))
            along = (V((0, 1, 0)) * 0.8 + dr.cross(V((0, 1, 0))) * 0.45).normalized()
            k.add(blade, 'brass', xform=(hubp + dr * 0.15, along, dr))
    k.add(box('prop_beam', (1.2, 0.08, 0.08), (0, -2.98, 0.72)), 'paint')

    # folded screen: the canvas lying in pleats on the deck, the struts folded flat
    k.screen_down = sheet_wall('dd_screen_down', dd_outline(-0.04), z0 + 0.06, z0 + 0.36, 0.1)
    # raised: canvas wall to about turret-roof height, three steel hoops, struts
    up = sheet_wall('dd_screen_up', dd_outline(-0.02), z0 + 0.06, 2.6, 0.025)
    hoops = []
    for z in (1.55, 2.08, 2.56):
        hoops.append(sheet_wall('hoop', dd_outline(-0.015), z, z + 0.045, 0.04))
    struts = []
    outline = dd_outline(-0.06)
    for i, (x, y) in enumerate(outline):
        struts.append(rod('screen_strut', (x * 0.97, y * 0.99, z0 + 0.06), (x, y, 2.57), 0.022, segs=6))
    for o in hoops + struts:
        W.assign(o, k.mats['steel'])
    W.assign(up, k.mats['canvas'])
    up = W.join('dd_screen_up', [up] + hoops + struts)
    W.assign(k.screen_down, k.mats['canvas'])
    k.screen_up = up


def sheet_wall(name, outline, z0, z1, t):
    outer = T._ccw(list(outline))
    inner = T.offset_poly(outer, -t)
    bm = bmesh.new()
    ob = [bm.verts.new((x, y, z0)) for x, y in outer]
    ot = [bm.verts.new((x, y, z1)) for x, y in outer]
    ib = [bm.verts.new((x, y, z0)) for x, y in inner]
    it = [bm.verts.new((x, y, z1)) for x, y in inner]
    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((ob[i], ob[j], ot[j], ot[i]))
        bm.faces.new((ib[j], ib[i], it[i], it[j]))
        bm.faces.new((ot[i], ot[j], it[j], it[i]))
        bm.faces.new((ob[j], ob[i], ib[i], ib[j]))
    bm.normal_update()
    return mk(name, bm)


# ------------------------------------------------------------------------------------------------
# Turret: the cast 75 mm turret lofted from rings (polar plan r(theta) times a profile scale over the height)
# ------------------------------------------------------------------------------------------------
def tr(theta):
    """Plan radius of the turret casting at the bottom; theta from +Y toward +X (the tank's right)."""
    return 0.94 - 0.16 * math.cos(theta) + 0.02 * math.cos(2 * theta)


TPROF = [(0.0, 1.0), (0.06, 1.02), (0.30, 1.03), (0.45, 1.01), (0.55, 0.975), (0.62, 0.93), (0.67, 0.87), (0.70, 0.80), (TH, 0.74)]


def tscale(z):
    for (z0, s0), (z1, s1) in zip(TPROF, TPROF[1:]):
        if z <= z1:
            return s0 + (s1 - s0) * (z - z0) / (z1 - z0)
    return TPROF[-1][1]


def tpoint(theta, z, off=0.0):
    r = tr(theta) * tscale(z) + off
    return V((TUR.x + r * math.sin(theta), TUR.y + r * math.cos(theta), Z0 + z))


def turret_shell(name, n=40, prof=TPROF):
    rings = []
    for z, _ in prof:
        rings.append([tpoint(-TAU * i / n, z) for i in range(n)])
    return T.loft_rings(name, rings)


def turret_mapper(theta_c, zc, lift):
    """(s, t) on the turret wall round (theta_c, zc): s along the wall toward the tank's front on the left side,
    t up; returns a point `lift` proud of the casting."""
    rc = tr(theta_c) * tscale(zc)

    def P(s, t):
        return tpoint(theta_c - s / rc, zc + t, lift)
    return P


def turret(k):
    k.add(turret_shell('turret_shell'), 'paint', group='turret')
    k.add(turret_shell('turret_shell_l', n=16, prof=[TPROF[0], TPROF[2], TPROF[5], TPROF[-1]]), 'paint', group='turret', lod=1)
    rz = Z0 + TH
    # thickened right cheek: welded applique conforming to the casting
    rings = []
    for z in (0.06, 0.52):
        outer = [tpoint(math.radians(a), z, 0.028) for a in range(22, 68, 5)]
        inner = [tpoint(math.radians(a), z, -0.01) for a in range(67, 21, -5)]
        rings.append(outer + inner)
    k.add(T.loft_rings('cheek_applique', rings), 'paint', group='turret')
    # pistol port on the left side
    pp = tpoint(math.radians(-105), 0.36)
    nrm = (pp - V((TUR.x, TUR.y, pp.z))).normalized()
    k.add(lathe('pistol_port', [(0, 0.08), (0.02, 0.08), (0.035, 0.06), (0.04, 0.0)], axis='Y', segs=14), 'paint', group='turret',
          xform=(pp - nrm * 0.01, nrm, V((0, 0, 1))))
    # lifting rings
    for x, y in ((-0.5, 0.3), (0.55, 0.12), (-0.1, -0.86)):
        T.lifting_eye(k, V((TUR.x + x, TUR.y + y, rz - 0.01)), group='turret')
    # stars on the turret sides
    for a in (-82, 82):
        star(k, None, 0, 0, 0.16, group='turret', mapper=turret_mapper(math.radians(a), 0.32, 0.009))
    # rotor shield (fixed to the turret) behind the gun shield
    G = k.gun_origin
    k.add(T.segment_prism('rotor_shield', G, 0.30, math.radians(-80), math.radians(80), 0.84, segs=10), 'paint', group='turret')
    # roof: split hatch (commander, right rear), periscopes, ventilator, .50 cal
    cp = V((TUR.x + 0.30, TUR.y - 0.26, rz))
    k.add(lathe('hatch_ring', [(-0.02, 0.0), (-0.02, 0.33), (0.05, 0.33), (0.06, 0.31), (0.06, 0.25), (0.05, 0.25), (0.05, 0.0)],
                axis='Z', segs=28, loc=cp), 'paint', group='turret')
    for sx in (-1, 1):
        pts = [(sx * 0.006, -0.25)] + [(sx * 0.25 * math.sin(math.radians(t)), -0.25 * math.cos(math.radians(t))) for t in range(15, 180, 15)] + [(sx * 0.006, 0.25)]
        hf = Frame(cp + V((0, 0, 0.055)), (1, 0, 0), (0, 1, 0))
        k.add(hf.plate('hatch_leaf', pts, 0.03, h=0.03, bev=0.004), 'paint', group='turret')
        k.add(rod('hatch_hinge', cp + V((sx * 0.29, -0.08, 0.07)), cp + V((sx * 0.29, 0.08, 0.07)), 0.018, segs=6), 'paint', group='turret')
    # the M6 periscope in the right leaf
    k.add(cyl('leaf_peri_ring', 0.07, 0.03, cp + V((0.12, 0.04, 0.1)), axis='Z', segs=12), 'paint', group='turret')
    T.periscope_simple(k, cp + V((0.12, 0.04, 0.11)), h=0.1, w=0.09)
    k.cam_commander = cp + V((0, 0, 0.35))
    T.periscope_simple(k, V((TUR.x - 0.40, TUR.y + 0.22, rz - 0.005)), h=0.1, w=0.1)     # loader's M6
    gp = V((TUR.x + 0.33, TUR.y + 0.40, rz - 0.01))                                        # gunner's M4
    k.add(box('m4_hood', (0.16, 0.22, 0.1), gp + V((0, 0, 0.05)), bev=0.02), 'paint', group='turret')
    k.add(box('m4_window', (0.12, 0.006, 0.04), gp + V((0, 0.111, 0.065))), 'glass', group='turret')
    k.add(rod('m4_link', gp + V((0, 0.08, 0.02)), V((TUR.x + 0.24, k.gun_origin.y + 0.1, rz - 0.04)), 0.012, segs=5), 'steel', group='turret')
    k.add(lathe('turret_vent', [(0, 0.11), (0.02, 0.11), (0.035, 0.09), (0.06, 0.06), (0.068, 0.0)], axis='Z', segs=14,
                loc=(TUR.x + 0.02, TUR.y + 0.30, rz - 0.01)), 'paint', group='turret')
    # antenna base on the bustle (the SCR-508 in the bustle)
    T.antenna_mount(k, V((TUR.x - 0.48, TUR.y - 0.72, rz - 0.06)), mast=0.0, group='turret')
    # .50 cal M2 HB on its pintle, left of the hatch, pointing forward
    mp = V((TUR.x - 0.18, TUR.y - 0.52, rz))
    k.add(cyl('pintle_socket', 0.05, 0.08, mp + V((0, 0, 0.04)), axis='Z', segs=10), 'paint', group='turret')
    k.add(rod('pintle', mp + V((0, 0, 0.06)), mp + V((0, 0, 0.12)), 0.022, segs=8), 'steel', group='turret')
    rc = mp + V((0, 0.12, 0.17))
    k.add(box('m2_receiver', (0.11, 0.62, 0.14), rc, bev=0.01), 'dark', group='turret')
    k.add(box('m2_cradle', (0.09, 0.16, 0.05), mp + V((0, 0.12, 0.13))), 'steel', group='turret')
    k.add(lathe('m2_barrel', [(0.31, 0.0), (0.31, 0.03), (0.45, 0.03), (0.47, 0.016), (1.25, 0.014), (1.27, 0.018), (1.31, 0.018), (1.31, 0.0)],
                axis='Y', segs=8, loc=rc), 'dark', group='turret')
    for sgn in (-1, 1):
        k.add(rod('m2_grip', rc + V((sgn * 0.035, -0.31, 0.0)), rc + V((sgn * 0.035, -0.4, -0.03)), 0.012, segs=5), 'dark', group='turret')
    k.add(box('m2_ammo', (0.1, 0.26, 0.17), rc + V((-0.12, 0.05, -0.02)), bev=0.006), 'paint', group='turret')
    k.hit_box('turret', (TUR.x - 0.95, TUR.y - 1.14, Z0), (TUR.x + 0.95, TUR.y + 0.80, Z0 + TH))


def gun(k):
    """M34A1 combination gun mount: the gun shield (a wide drum about the trunnions with side flanges over the coax and
    the telescope), the 75 mm M3, the coaxial M1919A4 on the left, the M70 telescope on the right."""
    G = k.gun_origin
    RM = 0.34
    W_ = 0.92
    k.add(T.segment_prism('gun_shield', G, RM, math.radians(-52), math.radians(52), W_, segs=14), 'paint', group='mantlet')
    for s in (-1, 1):
        lip = [(G.y + 0.04, G.z - 0.27), (G.y + RM * math.cos(math.radians(40)) + 0.01, G.z - 0.22), (G.y + RM + 0.005, G.z), (G.y + RM * math.cos(math.radians(40)) + 0.01, G.z + 0.22),
               (G.y + 0.04, G.z + 0.27)]
        x = s * (W_ / 2 + 0.012)
        k.add(prism('shield_flange', lip, x - 0.012, x + 0.012, 'X'), 'paint', group='mantlet')
    B = k.bolts['mantlet']
    for s in (-1, 1):
        for a in (-35, 0, 35):
            ar = math.radians(a)
            B.add(G + V((s * 0.4, RM * math.cos(ar), RM * math.sin(ar))), (0, math.cos(ar), math.sin(ar)), r=0.013)
    L = SPEC['barrelLength']
    prof = [(0.30, 0.0), (0.30, 0.11), (0.44, 0.11), (0.46, 0.075), (0.5, 0.068)]
    prof += [(L - 0.34, 0.056), (L - 0.33, 0.073), (L - 0.08, 0.073), (L - 0.07, 0.054), (L, 0.054), (L, 0.0375), (L - 0.09, 0.0375), (L - 0.09, 0.0)]
    k.add(lathe('barrel', prof, axis='Y', segs=20, loc=G), 'paint', group='barrel')
    k.add(lathe('barrel_l', [(0.30, 0.09), (0.5, 0.065), (L, 0.054)], axis='Y', segs=6, loc=G, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (W_, 0.14, 0.52), G + V((0, RM - 0.06, 0))), 'paint', group='barrel', lod=1)
    # coaxial M1919A4, left of the gun
    m = G + V((-0.24, 0, -0.02))
    k.add(lathe('coax_port', [(RM - 0.02, 0.0), (RM - 0.02, 0.04), (RM + 0.035, 0.035), (RM + 0.04, 0.0)], axis='Y', segs=10, loc=m), 'paint', group='mantlet')
    k.add(lathe('coax', [(RM + 0.02, 0.0), (RM + 0.02, 0.014), (RM + 0.09, 0.012), (RM + 0.09, 0.0)], axis='Y', segs=8, loc=m), 'dark', group='mantlet')
    k.mg_muzzle = m + V((0, RM + 0.09, 0))
    # M70 telescope port, right of the gun
    s = G + V((0.25, 0, 0.06))
    k.add(lathe('scope_port', [(RM - 0.02, 0.0), (RM - 0.02, 0.035), (RM + 0.03, 0.03), (RM + 0.03, 0.02), (RM + 0.02, 0.02), (RM + 0.02, 0.0)],
                axis='Y', segs=12, loc=s), 'paint', group='mantlet')
    k.add(cyl('scope_glass', 0.02, 0.004, s + V((0, RM + 0.022, 0)), axis='Y', segs=10), 'glass', group='mantlet')
    k.cam_gunner = s + V((0, RM + 0.04, 0))
    k.muzzle = G + V((0, L, 0))
    k.hit_box('turret', G + V((-W_ / 2, 0.0, -0.28)), G + V((W_ / 2, RM + 0.02, 0.28)))


# ------------------------------------------------------------------------------------------------
class M4Kit(T.Kit):
    def finish(self, lod1_ratio=0.5):
        path = super().finish(lod1_ratio)
        tur = bpy.data.objects['turret']
        gn = bpy.data.objects['gun']
        extra = [W.empty('cam_driver', self.cam_driver), W.empty('cam_commander', self.cam_commander - self.turret_origin, parent=tur),
                 W.empty('cam_gunner', self.cam_gunner - self.gun_origin, parent=gn), W.empty('bow_mg_muzzle', self.bow_mg_muzzle)]
        for nm in ('screen_up', 'screen_down'):
            ob = getattr(self, nm, None)
            if ob is not None:
                ob.name = 'dd_' + nm
                ob.data.name = ob.name
                T.Kit.uv_metres(ob)
                T.apply_dirt(ob, 'height')
                extra.append(ob)
        for o in extra:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
                                  export_image_format='JPEG', export_jpeg_quality=90, export_yup=True, export_vertex_color='ACTIVE')
        print('crew eye points: driver', tuple(round(c, 3) for c in self.cam_driver), 'gunner', tuple(round(c, 3) for c in self.cam_gunner),
              'commander', tuple(round(c, 3) for c in self.cam_commander), 'bow mg', tuple(round(c, 3) for c in self.bow_mg_muzzle))
        return path


def build(variant):
    k = M4Kit(variant, SPEC, paint=OD)
    k.wading = variant == 'm4a1'
    k.mats['decal_white'] = W.plain_material('decal_white', T.lin(WHITE), rough=0.85)
    k.mats['canvas'] = W.plain_material('canvas', T.lin(CANVAS), rough=0.95)
    for m in (k.mats['decal_white'], k.mats['canvas']):
        T.single_sided(m)
    k.turret_origin = TUR.copy()
    k.gun_origin = V((TUR.x, TUR.y + 0.60, Z0 + 0.33))
    k.cam_driver = V((-0.56, 1.60, 2.0))
    upper_hull(k)
    lower_hull(k)
    glacis(k)
    roof(k)
    rear(k)
    fenders(k)
    sponsons(k)
    markings(k)
    bogies(k)
    turret(k)
    gun(k)
    if k.wading:
        wading_trunks(k)
    else:
        dd_screen(k)
    wheels = [(y, WHEEL_Z, WHEEL_R) for y in WHEEL_Y]
    g = dict(track_x=TX, track_w=TW, pitch=PITCH, thick=TRACK_T, horn=(0.036, 0.075), grouser=0.0,
             wheels=wheels, wheel_w=0.15, wheel_gap=0.07, wheel_tyre=0.04, wheel_segs=16,
             sprocket=SPROCKET, sprocket_w=0.04, sprocket_gap=0.1, idler=IDLER, idler_w=0.11, idler_gap=0.07,
             rollers=ROLLERS, roller_w=0.06, roller_gap=0.07, roller_tyre=0.03, sag=0.01)
    k.running_gear(g)
    k.link_pitch = k.track_path.length / k.link_count
    track_link(k)
    return k.finish(lod1_ratio=1.0)


# ------------------------------------------------------------------------------------------------
# Previews (olive drab)
# ------------------------------------------------------------------------------------------------
VIEWS = {
    'front': ((0, 16, 1.3), (0, 0, 1.3), 4.0, 50),
    'back': ((0, -16, 1.4), (0, 0, 1.4), 4.0, 50),
    'left': ((-16, 0, 1.4), (0, 0.1, 1.4), 7.0, 50),
    'right': ((16, 0, 1.4), (0, 0.1, 1.4), 7.0, 50),
    'top': ((0, 0.001, 18), (0, 0, 0), 7.6, 50),
    'q_front': ((6.6, 7.6, 3.6), (0, 0.3, 1.1), None, 50),
    'q_rear': ((-6.9, -7.4, 3.9), (0, -0.4, 1.1), None, 50),
    'gear': ((4.0, 0.6, 0.65), (1.1, 0.0, 0.5), None, 35),
    'turret': ((2.6, 4.0, 3.6), (0, 0.5, 2.2), None, 50),
    'mantlet': ((1.0, 4.2, 2.45), (0.0, 1.2, 2.2), None, 50),
    'glacis': ((-1.6, 5.2, 2.0), (0, 2.0, 1.4), None, 45),
    'deck': ((-2.4, -5.4, 4.3), (0, -1.6, 1.9), None, 50),
    'gunner': (None, None, None, 18),
    'driver': ((-0.44, 1.5, 2.5), (-0.44, 4.0, 0.9), None, 22),
}


def previews(path, out, views=None, screen='up'):
    orig = T.camo_material

    def olive(colors=None, scale=0.55):
        return orig(colors=(OD, OD, OD), scale=scale)
    T.camo_material = olive
    T.render_previews(path, out, views=['front'])
    for m in bpy.data.materials:
        if m.node_tree:
            for nd in m.node_tree.nodes:
                if nd.type == 'ATTRIBUTE' and nd.attribute_name != 'Col':
                    nd.attribute_name = 'Col'
    scn = bpy.context.scene
    for o in scn.objects:
        if o.name.startswith('dd_screen_'):
            o.hide_render = not o.name.endswith(screen)
    cam = scn.camera
    bpy.context.view_layer.update()
    eye = {}
    ob = bpy.data.objects.get('cam_gunner')
    if ob:
        eye['gunner'] = V(ob.matrix_world.translation)
    for name in (views or list(VIEWS)):
        loc, tgt, ortho, lens = VIEWS[name]
        if loc is None:
            if name not in eye:
                continue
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
    only = argv[argv.index('--only') + 1].split(',') if '--only' in argv else ['m4a1', 'm4a1dd']
    for v in only:
        path = build(v)
        if '--preview' in argv:
            out = os.path.join(argv[argv.index('--preview') + 1], v)
            views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
            previews(path, out, views, screen='down' if '--screen-down' in argv else 'up')
