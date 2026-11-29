"""TKS (1934-39): Polish two-man reconnaissance tankette, the improved TK-3.

Riveted hull on a Carden-Loyd layout: the transmission and the brakes in the nose under a flat cover, the drive
sprockets at the front, the crew compartment behind it with the driver on the left and the commander-gunner on the
right side by side under a low raised superstructure (sloped front and sides, two roof hatches, the commander's
Gundlach wz. 34 periscope), the Polski Fiat 122B engine in the middle-rear under the engine deck with its louvred
intakes, the radiator outlet in the rear slope. The 7.92 mm ckm wz. 25 (Hotchkiss) sits in a ball mount in the
right half of the front plate with a limited arc; on the left the driver's visor. Running gear per side: a
longitudinal girder bolted to the hull carries two bogies of two small rubber-tyred road wheels, each bogie hung
from the girder by a semi-elliptic leaf spring; the upper track run slides on skids along the top of the girder
(no return rollers), front sprocket, large rear idler with a screw adjuster. Flat track guards. No radio, no
national insignia in 1939: only the registration number front and rear.

The `turret` node is the vertical axis through the ball mount (game turretArcDeg), the `gun` node the ball centre.

Run: blender -b --factory-startup --python tools/blender/tanks/tks.py [-- --preview <dir> [--views a,b] [--plain]]
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import bpy  # noqa: E402
from mathutils import Vector as V  # noqa: E402

import tank_lib as T  # noqa: E402
import wlib as W  # noqa: E402
from tank_lib import (box, cyl, edge_frame, edge_plate, lathe, leaf_spring, loft_rings, prism, rect, rod,  # noqa: E402
                      side_frame, Frame)

SPEC = dict(length=2.58, width=1.78, height=1.32, turret=(0.9, 0.9, 0.35), turretForward=-0.5, barrelLength=0.6)

BELLY = 0.33   # hull bottom (ground clearance 0.33 m)
DECK = 0.93    # top of the hull sides / engine deck
ROOF = 1.175   # superstructure roof (core; the roof plate stands 12 mm proud)
HX = 0.60      # half width of the hull between the tracks
RX = 0.51      # half width of the superstructure roof (sloped sides)
TX = 0.80      # track centre line
FX = 0.89      # outer edge of the track guards
GZ = 0.62      # track guard top
TH, GR = 0.014, 0.012   # track shoe thickness, grouser height
FRONT_SLOPE = math.tan(math.radians(29.5))  # upper front plate, from vertical


FP_Y0, FP_Z0 = 0.87, 0.81  # foot of the upper front plate (top of the transmission cover)
FP_COS = math.cos(math.radians(29.5))


def front_y(z):
    """y of the upper front plate (one plane from the transmission cover up to the roof) at height z."""
    return FP_Y0 - (z - FP_Z0) * FRONT_SLOPE


# hull side profile (y, z), counter-clockwise: belly, sloped nose plate, nose, flat transmission cover, the front
# plate up to the deck line, the deck, rear slope, rear plate
SUP_YF, SUP_YR = front_y(DECK), -0.12          # superstructure base, front and rear (z = DECK)
DECK_R = 0.82  # rear edge of the engine deck: the deck falls toward the tail (wedge-shaped rear)
LOW = [(-1.13, BELLY), (1.04, BELLY), (1.22, 0.47), (1.235, 0.58), (FP_Y0, FP_Z0), (SUP_YF, DECK), (SUP_YR, DECK),
       (-1.06, DECK_R), (-1.20, 0.72), (-1.20, 0.40)]
SUP_TF, SUP_TR = front_y(ROOF), 0.10            # superstructure roof, front and rear
MG_X, MG_Z = 0.25, 1.04                         # ball mount, right half of the front plate
VIS_X = -0.25                                   # driver's visor, left


# ------------------------------------------------------------------------------------------------
def hull(k):
    R = k.rivets
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.01), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    rings = [[(HX, SUP_YF, DECK), (-HX, SUP_YF, DECK), (-HX, SUP_YR, DECK), (HX, SUP_YR, DECK)],
             [(RX, SUP_TF, ROOF), (-RX, SUP_TF, ROOF), (-RX, SUP_TR, ROOF), (RX, SUP_TR, ROOF)]]
    k.add(loft_rings('superstructure', rings, bev=0.008), 'paint')
    k.add(loft_rings('superstructure_l', rings), 'paint', lod=1)
    # armour hit boxes: the hull between the tracks and the superstructure (crew compartment) on it
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_box('hull', (-HX - 0.02, SUP_YR, DECK), (HX + 0.02, SUP_YF, ROOF + 0.012))

    # Hull side plates (vertical, between the tracks; visible above the guards)
    side_out = T.offset_poly(LOW, -0.012)
    for s in (-1, 1):
        f = side_frame(s, HX)
        pts = [(s * y, z) for y, z in side_out]
        k.add(f.plate('side', pts, 0.014, h=0.006, bev=0.003), 'paint')
        # no rivets along the belly, the lower nose and the lower rear edge (the mirrored left outline runs the
        # other way round, so its edge numbers differ)
        n = len(pts)
        R.outline(f, pts, spacing=0.12, inset=0.025, h=0.006, skip=(0, 1, n - 1) if s > 0 else (n - 3, n - 2, n - 1))
    # Superstructure side plates (sloped inward)
    ls = math.hypot(HX - RX, ROOF - DECK)
    sup_side = {}
    for s in (-1, 1):
        f = Frame((s * HX, 0, DECK), (0, s, 0), (s * (RX - HX), 0, ROOF - DECK))
        pts = [(s * SUP_YR, 0.0), (s * SUP_YF, 0.0), (s * SUP_TF, ls), (s * SUP_TR, ls)]
        pts = T.offset_poly(pts, -0.01)
        k.add(f.plate('sup_side', pts, 0.014, h=0.006, bev=0.003), 'paint')
        R.outline(f, pts, spacing=0.1, inset=0.022, h=0.006)
        sup_side[s] = f
    # Upper front plate: one plate from the transmission cover to the roof, tapering with the superstructure
    ff, fl = edge_frame(LOW[4], (SUP_TF, ROOF), 0.008)
    bd = (DECK - FP_Z0) / FP_COS
    e = 0.012
    outline = [(-HX - e, 0), (HX + e, 0), (HX + e, bd), (RX + e, fl + 0.012), (-RX - e, fl + 0.012), (-HX - e, bd)]
    k.add(ff.plate('front', outline, 0.022, bev=0.004), 'paint')
    R.outline(ff, outline, spacing=0.1, inset=0.026)
    # Roof plate, rear superstructure plate
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    roof = [(-RX - 0.01, SUP_TR - 0.006), (RX + 0.01, SUP_TR - 0.006), (RX + 0.01, SUP_TF + 0.004), (-RX - 0.01, SUP_TF + 0.004)]
    k.add(rf.plate('roof', roof, 0.02, h=0.012, bev=0.003), 'paint')
    R.outline(rf, roof, spacing=0.1, inset=0.024, h=0.012)
    lr = math.hypot(SUP_TR - SUP_YR, ROOF - DECK)
    bf = Frame((0, SUP_YR, DECK), (1, 0, 0), (0, SUP_TR - SUP_YR, ROOF - DECK))
    bf.o = bf.o + bf.n * 0.007
    back = [(-HX - 0.008, 0), (HX + 0.008, 0), (RX + 0.008, lr), (-RX - 0.008, lr)]
    k.add(bf.plate('sup_rear', back, 0.016, bev=0.003), 'paint')
    R.outline(bf, back, spacing=0.1, inset=0.024)
    # Transmission cover, nose plates
    ob, gf, gl = edge_plate('glacis', LOW[3], LOW[4], -HX - 0.01, HX + 0.01, t=0.018, off=0.006, ext=(0.012, 0.0))
    k.add(ob, 'paint')
    R.outline(gf, [(-HX - 0.01, 0), (HX + 0.01, 0), (HX + 0.01, gl), (-HX - 0.01, gl)], spacing=0.1, inset=0.024)
    for i in (1, 2):
        ob, nf, nl = edge_plate('nose', LOW[i], LOW[i + 1], -HX - 0.008, HX + 0.008, t=0.016, off=0.005, ext=(0.0, 0.01))
        k.add(ob, 'paint')
        R.frame_line(nf, -HX + 0.03, nl * 0.5, HX - 0.03, nl * 0.5, 0.11)
    # Engine deck, rear slope, rear plate
    # deck frame: origin on the rear edge, v up the slope toward the superstructure
    df = Frame((0, LOW[7][0], DECK_R), (1, 0, 0), (0, SUP_YR - LOW[7][0], DECK - DECK_R))
    dl = math.hypot(SUP_YR - LOW[7][0], DECK - DECK_R)
    deck = [(-HX - 0.008, -0.012), (HX + 0.008, -0.012), (HX + 0.008, dl - 0.004), (-HX - 0.008, dl - 0.004)]
    k.add(df.plate('deck', deck, 0.016, h=0.008, bev=0.003), 'paint')
    R.outline(df, deck, spacing=0.11, inset=0.022, h=0.008, skip=(2,))
    ob, rsf, rsl = edge_plate('rear_slope', LOW[7], LOW[8], -HX - 0.008, HX + 0.008, t=0.016, off=0.006, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    ob, rpf, rpl = edge_plate('rear', LOW[8], LOW[9], -HX - 0.008, HX + 0.008, t=0.016, off=0.006, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    R.outline(rpf, [(-HX, 0), (HX, 0), (HX, rpl), (-HX, rpl)], spacing=0.11, inset=0.022)
    ob, lrf, lrl = edge_plate('rear_low', LOW[9], LOW[0], -HX - 0.006, HX + 0.006, t=0.014, off=0.005)
    k.add(ob, 'paint')

    # --- front plate fittings ---------------------------------------------------------------
    bm = (MG_Z - FP_Z0) / FP_COS
    # ball-mount collar (fixed armour ring round the ball) and the dark opening behind the ball
    col = lathe('mg_collar', [(0.0, 0.14), (0.02, 0.135), (0.034, 0.122), (0.034, 0.095), (0.02, 0.088), (0.0, 0.088)],
                axis='Z', segs=20)
    k.add(col, 'paint', xform=(ff.p(-MG_X, bm, 0.0), ff.v, ff.n))
    k.add(cyl('mg_hole', 0.09, 0.004, (0, 0, 0), axis='Z', segs=16), 'dark', xform=(ff.p(-MG_X, bm, 0.001), ff.v, ff.n))
    for q in range(8):
        a = math.tau * (q + 0.5) / 8
        R.add(ff.p(-MG_X + 0.118 * math.cos(a), bm + 0.118 * math.sin(a), 0.034), ff.n, r=0.0075)
    # driver's visor: armoured frame, vision slit, flap hinged on top
    vb = bm + 0.01
    k.add(ff.plate('visor_frame', rect(0.3, 0.15, -VIS_X, vb, chamfer=0.02), 0.03, h=0.02, bev=0.004), 'paint')
    k.add(ff.plate('visor_slit', rect(0.19, 0.02, -VIS_X, vb - 0.01), 0.008, h=0.0205), 'dark')
    k.add(ff.plate('visor_flap', rect(0.27, 0.07, -VIS_X, vb + 0.035, chamfer=0.01), 0.014, h=0.034, bev=0.003), 'paint')
    k.add(rod('visor_hinge', ff.p(-VIS_X - 0.12, vb + 0.075, 0.03), ff.p(-VIS_X + 0.12, vb + 0.075, 0.03), 0.011), 'paint')
    R.outline(ff, rect(0.3, 0.15, -VIS_X, vb), spacing=0.07, inset=0.016, h=0.02)
    k.decal('reg', gf, 0.41, gl * 0.5, 0.2, 0.075, '1157', lift=0.004)

    # --- side vision ports: driver (left) and commander (right) ------------------------------
    for s in (-1, 1):
        f = sup_side[s]
        a = s * 0.50
        T.vision_slit(k, f.p(a, ls * 0.5, 0.0), f.u, f.v, 0.12, 0.018, frame=0.024, depth=0.02)

    # --- roof: two hatches, the commander's carrying the Gundlach periscope --------------------
    rtop = Frame((0, 0, ROOF + 0.012), (1, 0, 0), (0, 1, 0))
    hy = (SUP_TF + SUP_TR) / 2 - 0.01
    for sx in (-1, 1):
        T.hatch(k, rtop, sx * 0.245, hy, 0.4, 0.44, hinge_side='bottom', t=0.026, lift=0.0, chamfer=0.035, handle=sx < 0)
    k.add(rod('hatch_handle', rtop.p(0.075, hy + 0.13, 0.024), rtop.p(0.075, hy - 0.0, 0.024), 0.007), 'steel')
    T.periscope_gundlach(k, rtop.p(0.245, hy + 0.06, 0.013), group='hull')
    for x, y in ((-RX + 0.06, SUP_TF - 0.05), (RX - 0.06, SUP_TF - 0.05)):
        T.lifting_eye(k, rtop.p(x, y, 0.0))
    # superstructure rear: a pistol / signal port
    k.add(cyl('pistol_port', 0.045, 0.03, (0, 0, 0), axis='Z', segs=14, bev=0.004), 'paint',
          xform=(bf.p(0.25, lr * 0.45, 0.0), bf.v, bf.n))

    # --- transmission cover: brake / gearbox access hatch, lifting eyes -----------------------
    T.hatch(k, gf, 0.0, gl * 0.5, 0.5, 0.22, hinge_side='top', t=0.024, lift=0.004, chamfer=0.025)
    for x in (-HX + 0.045, HX - 0.045):
        T.lifting_eye(k, gf.p(x, gl * 0.5, 0.006), gf.n)

    # --- engine deck: access hatch, louvred intakes, filler cap -------------------------------
    dtop = Frame(df.p(0, 0, 0.008), df.u, df.v)
    T.hatch(k, dtop, 0.0, dl * 0.55, 0.46, 0.42, hinge_side='top', t=0.026, lift=0.0, chamfer=0.03)
    for x in (-0.43, 0.43):
        T.louvre_grille(k, dtop.p(x, dl * 0.53, 0.0), (0.2, 0.5), 7, normal=dtop.n, along=dtop.v, tilt=36)
    k.add(cyl('filler', 0.045, 0.03, (0, 0, 0), axis='Z', segs=14, bev=0.005), 'paint', xform=(dtop.p(0.3, 0.12, 0.015), dtop.v, dtop.n))
    k.add(cyl('filler_l', 0.025, 0.02, (0, 0, 0), axis='Z', segs=10), 'steel', xform=(dtop.p(0.3, 0.12, 0.035), dtop.v, dtop.n))
    # radiator outlet in the rear slope
    T.louvre_grille(k, rsf.p(0, rsl * 0.5, 0.0), (0.92, 0.14), 3, normal=rsf.n, along=rsf.v, tilt=-28)
    # rear plate: registration number, tail lamp, towing pintle, tow hooks
    rdf = Frame(rpf.p(0, rpl * 0.5), (1, 0, 0), -rpf.v)
    k.decal('reg', rdf, -0.3, 0.04, 0.24, 0.09, '1157', lift=0.004)
    k.add(cyl('tail_lamp', 0.035, 0.045, (0.38, -1.226, 0.64), axis='Y', segs=12, bev=0.004), 'paint')
    k.add(cyl('tail_lens', 0.028, 0.008, (0.38, -1.251, 0.64), axis='Y', segs=12), 'glass')
    k.add(box('pintle_block', (0.14, 0.08, 0.11), (0, -1.235, 0.52), bev=0.008), 'paint')
    k.add(rod('pintle', (0, -1.285, 0.47), (0, -1.285, 0.57), 0.013, segs=8), 'steel')
    k.add(box('pintle_jaw', (0.06, 0.07, 0.025), (0, -1.275, 0.575), bev=0.004), 'steel')
    k.add(box('pintle_jaw2', (0.06, 0.07, 0.025), (0, -1.275, 0.465), bev=0.004), 'steel')
    for x in (-0.45, 0.45):
        T.tow_hook(k, (x, -1.22, 0.48), facing=(0, -1, 0))
        T.tow_hook(k, (x, 1.235, 0.43), facing=(0, 1, 0))

    # --- final drives (sprocket hubs) and the idler mounts with screw adjusters ---------------
    for s in (-1, 1):
        L = TX - 0.05 - HX
        k.add(cyl('final_drive', 0.1, L + 0.01, (s * (HX + L / 2), 1.10, 0.3785), axis='X', segs=16, bev=0.006), 'paint')
        k.add(cyl('final_drive_flange', 0.128, 0.018, (s * (HX + 0.012), 1.10, 0.3785), axis='X', segs=18, bev=0.004), 'paint')
        for q in range(10):
            a = math.tau * q / 10
            R.add((s * (HX + 0.021), 1.10 + 0.114 * math.cos(a), 0.3785 + 0.114 * math.sin(a)), (s, 0, 0), r=0.0075)
        Li = TX - 0.07 - HX
        k.add(cyl('idler_stub', 0.04, Li + 0.01, (s * (HX + Li / 2), -1.08, 0.35), axis='X', segs=12), 'paint')
        k.add(box('idler_crank', (0.03, 0.2, 0.09), (s * (HX + 0.02), -1.02, 0.37), bev=0.008), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.035), -1.21, 0.52), (s * (HX + 0.035), -1.06, 0.40), 0.016, segs=8), 'steel')
        k.add(box('adjuster_nut', (0.04, 0.04, 0.04), (s * (HX + 0.035), -1.19, 0.505), rot=(math.radians(40), 0, 0)), 'steel')
        k.add(cyl('final_drive_l', 0.1, L, (s * (HX + L / 2), 1.10, 0.3785), axis='X', segs=8), 'paint', lod=1)


# ------------------------------------------------------------------------------------------------
def suspension(k, wheels, ztop):
    """Carden-Loyd running gear per side: the girder (two channel webs, skid rails for the upper track run, a
    bottom flange) on three cross-members from the hull side, and two bogies, each hung from the girder by a
    semi-elliptic leaf spring (shackles at the ends, clamped to the bogie post in the middle)."""
    R = k.rivets
    zb = ztop - 0.10
    y0, y1 = -0.84, 0.86
    yc, L = (y0 + y1) / 2, y1 - y0
    zw = wheels[0][1]
    for s in (-1, 1):
        xt = s * TX
        for dx in (-0.058, 0.058):
            k.add(box('girder_web', (0.012, L, 0.1), (xt + dx, yc, (ztop + zb) / 2), bev=0.003), 'paint')
        # tapered ends of the outer web
        for yy, sg in ((y1, 1), (y0, -1)):
            k.add(box('girder_end', (0.13, 0.012, 0.1), (xt, yy - sg * 0.006, (ztop + zb) / 2)), 'paint')
        for dx in (-0.045, 0.045):
            k.add(box('skid', (0.03, L - 0.03, 0.008), (xt + dx, yc, ztop - 0.004)), 'steel')
        k.add(box('girder_flange', (0.128, L, 0.012), (xt, yc, zb + 0.006)), 'paint')
        R.line((xt + s * 0.065, y0 + 0.04, ztop - 0.016), (xt + s * 0.065, y1 - 0.04, ztop - 0.016), (s, 0, 0), 0.1)
        R.line((xt + s * 0.065, y0 + 0.04, zb + 0.018), (xt + s * 0.065, y1 - 0.04, zb + 0.018), (s, 0, 0), 0.1)
        k.add(box('girder_l', (0.13, L, 0.1), (xt, yc, (ztop + zb) / 2)), 'paint', lod=1)
        # cross-members to the hull side
        xin = TX - 0.064
        for y in (0.78, 0.0, -0.76):
            k.add(box('girder_arm', (xin - HX + 0.01, 0.07, 0.06), (s * (HX + (xin - HX) / 2), y, zb + 0.045), bev=0.006), 'paint')
            k.add(box('girder_foot', (0.016, 0.14, 0.11), (s * (HX + 0.008), y, zb + 0.045), bev=0.004), 'paint')
            for dy in (-0.045, 0.045):
                for dz in (-0.03, 0.03):
                    R.add((s * (HX + 0.016), y + dy, zb + 0.045 + dz), (s, 0, 0), r=0.0075)
        # bogies and springs
        for yb in (0.42, -0.42):
            camber, sl = 0.07, 0.5
            zc = 0.315
            k.add(leaf_spring('spring', (xt, yb, zc), sl, leaves=4, leaf_t=0.012, width=0.05, camber=camber, segs=6), 'paint')
            k.add(box('spring_clamp', (0.064, 0.07, 0.045), (xt, yb, zc - 0.045)), 'paint')
            for dy in (-0.025, 0.025):
                k.add(rod('ubolt', (xt - 0.035, yb + dy, zc + 0.006), (xt + 0.035, yb + dy, zc + 0.006), 0.006, segs=6), 'steel')
            k.add(box('bogie_post', (0.05, 0.06, zc - 0.06 - zw), (xt, yb, (zc - 0.06 + zw) / 2), bev=0.006), 'paint')
            k.add(box('bogie_beam', (0.03, 0.42, 0.05), (xt, yb, zw), bev=0.006), 'paint')
            for sg in (-1, 1):
                ye = yb + sg * sl / 2
                ze = zc + camber
                k.add(cyl('spring_eye', 0.017, 0.056, (xt, ye, ze), axis='X', segs=8), 'paint')
                for dx in (-0.034, 0.034):
                    k.add(box('shackle', (0.008, 0.03, zb - ze + 0.03), (xt + dx, ye, (zb + ze) / 2 + 0.005)), 'steel')
                k.add(cyl('shackle_pin', 0.008, 0.08, (xt, ye, zb - 0.006), axis='X', segs=6), 'steel')
            k.add(box('spring_l', (0.05, sl, 0.05), (xt, yb, zc + 0.02)), 'paint', lod=1)
            k.add(box('bogie_l', (0.05, 0.42, 0.14), (xt, yb, zw + 0.06)), 'paint', lod=1)


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Flat track guards with turned-down outer lips, sloped ends over the sprocket and the idler; headlights,
    silencer, tools."""
    top = [(-1.27, 0.505), (-1.12, GZ), (1.10, GZ), (1.28, 0.52)]
    for s in (-1, 1):
        prof = top + [(y, z - 0.006) for y, z in reversed(top)]
        x0, x1 = (HX - 0.005, FX) if s > 0 else (-FX, -HX + 0.005)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.0015), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        lip = top + [(y, z - 0.04) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.006) if s > 0 else (-FX - 0.006, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        for y in (-0.9, -0.05, 0.85):
            k.add(box('guard_bracket', (0.022, 0.022, 0.07), (s * (HX + 0.02), y, GZ - 0.04)), 'paint')
        k.rivets.line((s * (HX + 0.02), -1.08, GZ), (s * (HX + 0.02), 1.06, GZ), (0, 0, 1), 0.16)
        T.headlight(k, (s * 0.745, 1.0, GZ + 0.128), r=0.062, depth=0.1)
    gz = GZ
    # left guard: silencer behind (fed from the engine compartment side), axe ahead of it
    mx, mz = -0.755, gz + 0.085
    T.muffler(k, (mx, -0.76, mz), 0.44, 0.06, axis=(0, 1, 0), slots=4,
              pipes=[[(-HX - 0.004, -0.33, 0.80), (mx + 0.01, -0.42, mz + 0.035), (mx, -0.53, mz)],
                     [(mx, -0.98, mz - 0.01), (mx - 0.005, -1.1, mz - 0.04)]])
    T.tool_axe(k, (-0.80, -0.26, gz + 0.016), along=(0, 1, 0))
    # right guard: shovel and crowbar
    T.tool_shovel(k, (0.775, -1.02, gz + 0.024), along=(0, 1, 0))
    T.tool_crowbar(k, (0.655, -0.98, gz + 0.016), along=(0, 1, 0), length=0.95)


# ------------------------------------------------------------------------------------------------
def gun(k):
    """Ball mount (the moving part: ball with an armoured barrel sleeve) and the ckm wz. 25 Hotchkiss barrel."""
    G = k.gun_origin
    k.add(W.sphere('mg_ball', 0.085, G, segs=18), 'paint', group='mantlet')
    k.add(lathe('mg_sleeve', [(0.04, 0.0), (0.04, 0.036), (0.07, 0.034), (0.33, 0.03), (0.345, 0.034), (0.375, 0.034),
                              (0.385, 0.024), (0.385, 0.0)], axis='Y', segs=14, loc=G), 'paint', group='mantlet')
    k.add(lathe('mg_barrel', [(0.37, 0.0), (0.37, 0.012), (0.54, 0.0115), (0.545, 0.016), (0.585, 0.016), (0.6, 0.013),
                              (0.6, 0.006), (0.585, 0.006), (0.585, 0.0)], axis='Y', segs=12, loc=G), 'steel', group='barrel')
    # foresight blade on the sleeve
    k.add(box('mg_sight', (0.006, 0.03, 0.022), G + V((0, 0.35, 0.044))), 'paint', group='mantlet')
    k.add(W.sphere('mg_ball_l', 0.085, G, segs=8), 'paint', group='mantlet', lod=1)
    k.add(lathe('mg_barrel_l', [(0.05, 0.033), (0.38, 0.03), (0.38, 0.013), (0.6, 0.013)], axis='Y', segs=6, loc=G, closed=True),
          'paint', group='barrel', lod=1)
    k.muzzle = G + V((0, SPEC['barrelLength'], 0))
    k.mg_muzzle = k.muzzle.copy()


# ------------------------------------------------------------------------------------------------
def idler_mesh(k, name, r, w, gap, mirror):
    """Rear idler, axle along X at the origin: twin pressed-steel discs either side of the guide horns, each
    with a steel rim, a dished web pierced by six lightening holes and a bolted hub (the kit's idler is a plain
    disc). Returns a joined mesh object at the origin (outer side +X, or -X when mirror)."""
    parts = []
    for sgn in (1, -1):
        a = gap / 2
        b = a + w
        rim = T.revolve(name + '_rim', [(a, r - 0.022), (a, r - 0.004), (a + 0.006, r), (b - 0.006, r), (b, r - 0.004),
                                      (b, r - 0.022), (a, r - 0.022)], segs=20, axis='X', closed=False)
        web_x = (a + b) / 2 + (0.006 if sgn > 0 else -0.004)
        web = T.revolve(name + '_web', [(web_x - 0.006, 0.0), (web_x - 0.006, r - 0.02), (web_x + 0.006, r - 0.02),
                                      (web_x + 0.006, 0.0)], segs=20, axis='X', closed=False)
        cut = T.revolve(name + '_cut', [(web_x - 0.05, 0.0), (web_x - 0.05, 0.036), (web_x + 0.05, 0.036), (web_x + 0.05, 0.0)],
                      segs=10, axis='X', closed=True)
        holes = []
        for q in range(6):
            ang = math.tau * (q + 0.5) / 6
            h = cut.copy()
            h.data = cut.data.copy()
            bpy.context.scene.collection.objects.link(h)
            h.location = (0, 0.112 * math.cos(ang), 0.112 * math.sin(ang))
            holes.append(h)
        bpy.data.objects.remove(cut)
        hole_obj = W.join(name + '_holes', holes)
        mod = web.modifiers.new('holes', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = hole_obj
        W.apply_mods(web)
        bpy.data.objects.remove(hole_obj)
        hub = T.revolve(name + '_hub', [(web_x, 0.0), (web_x, 0.062), (b + 0.006, 0.058), (b + 0.012, 0.045), (b + 0.03, 0.034),
                                      (b + 0.036, 0.0)] if sgn > 0 else
                      [(web_x, 0.0), (web_x, 0.062), (a - 0.004, 0.06), (a - 0.004, 0.0)], segs=16, axis='X', closed=False)
        for o in (rim, web, hub):
            W.assign(o, k.mats['paint'])
        group = [rim, web, hub]
        if sgn > 0:
            bolts = T.Rivets(r=0.011, h=0.012, kind='bolt')
            for q in range(6):
                ang = math.tau * q / 6
                bolts.add((b + 0.008, 0.048 * math.cos(ang), 0.048 * math.sin(ang)), (1, 0, 0))
            for q in range(12):
                ang = math.tau * q / 12
                bolts.add((b, (r - 0.012) * math.cos(ang), (r - 0.012) * math.sin(ang)), (1, 0, 0), r=0.008)
            bo = bolts.build(name + '_bolts')
            W.assign(bo, k.mats['paint'])
            group.append(bo)
        if sgn < 0:
            for o in group:
                o.scale.x = -1
                W.select_only(o)
                bpy.ops.object.transform_apply(scale=True)
        parts += group
    ob = W.join(name + '_new', parts)
    if mirror:
        ob.scale.x = -1
        W.select_only(ob)
        bpy.ops.object.transform_apply(scale=True)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    W.shade_smooth(ob, 40)
    return ob


def build():
    k = T.Kit('tks', SPEC, paint=0x55593a)
    k.rivets = T.Rivets(r=0.0085, h=0.0055)
    # ball centre: 30 mm behind the outer face of the front plate
    ff, _ = edge_frame(LOW[4], (SUP_TF, ROOF), 0.008)
    bm = (MG_Z - FP_Z0) / FP_COS
    ball = ff.p(-MG_X, bm, -0.03)
    k.gun_origin = ball
    # the 'turret' of the tankette is its MG ball mount in the front plate
    k.hit_box('turret', ball - V((0.14, 0.12, 0.14)), ball + V((0.14, 0.1, 0.14)))
    k.turret_origin = V((ball.x, ball.y, ROOF + 0.012 - SPEC['turret'][2]))
    zw = GR + TH + 0.13
    wheels = []
    for yb in (0.42, -0.42):
        for d in (0.17, -0.17):
            wheels.append((yb + d, zw, 0.13))
    pitch = 0.075
    sp = (1.10, 0.3785, pitch / (2 * math.sin(math.pi / 14)), 14)
    idl = (-1.08, 0.35, 0.19)
    k.running_gear(dict(track_x=TX, track_w=0.17, pitch=pitch, thick=TH, horn=(0.026, 0.04), grouser=GR,
                        wheels=wheels, wheel_w=0.055, wheel_gap=0.04, wheel_tyre=0.025, wheel_segs=16,
                        sprocket=sp, sprocket_w=0.025, sprocket_gap=0.05, idler=idl, idler_w=0.045, idler_gap=0.05,
                        rollers=[], sag=0.0))
    for ob in [o for o in k.spinners if o.name.startswith('idler_')]:
        new = idler_mesh(k, ob.name, idl[2], 0.045, 0.05, mirror=ob.name.endswith('_L'))
        old = ob.data
        ob.data = new.data
        bpy.data.objects.remove(new)
        bpy.data.meshes.remove(old)
    # the upper run lies on the girder skids: read its height off the belt path
    top = [p.z for p in k.track_path.p if abs(p.y) < 0.8 and p.z > 0.4]
    ztop = sum(top) / len(top) - TH / 2
    print(f'upper run pitch line z {ztop + TH / 2:.4f} (min {min(top):.4f} max {max(top):.4f}), skid top {ztop:.4f}')
    hull(k)
    suspension(k, wheels, ztop)
    guards(k)
    gun(k)
    return k.finish(lod1_ratio=1.0)


# Weathering for a vehicle this low: mud up to the guards, clean from the superstructure up.
_dirt = T.apply_dirt


def _apply_dirt(ob, mode='height', lo=0.25, hi=1.15, radius=1.0):
    if mode == 'height':
        lo, hi = 0.18, 0.9
    return _dirt(ob, mode, lo, hi, radius)


T.apply_dirt = _apply_dirt


# ------------------------------------------------------------------------------------------------
# Preview renders sized for a tankette (tank_lib.render_previews frames a 4.6 m tank)
# ------------------------------------------------------------------------------------------------
VIEWS = {
    'front': ((0, 14, 0.72), (0, 0, 0.72), 2.3),
    'back': ((0, -14, 0.72), (0, 0, 0.72), 2.3),
    'left': ((-14, 0, 0.7), (0, 0, 0.7), 3.0),
    'right': ((14, 0, 0.7), (0, 0, 0.7), 3.0),
    'top': ((0, 0, 16), (0, 0.001, 0), 4.0),
    'q_front': ((3.3, 3.9, 1.9), (0, 0.1, 0.55), None),
    'q_rear': ((-3.4, -3.8, 2.0), (0, -0.15, 0.55), None),
    'gear': ((2.2, 0.35, 0.42), (0.8, 0.05, 0.3), None),
    'sprocket': ((1.7, 2.1, 0.62), (0.8, 1.0, 0.38), None),
    'mg': ((0.9, 2.2, 1.35), (0.22, 0.8, 1.02), None),
    'mg_side': ((1.6, 0.95, 1.1), (0.25, 0.95, 1.0), None),
    'roof': ((1.0, 1.6, 2.1), (0, 0.35, 1.15), None),
    'deck': ((-1.0, -2.3, 1.9), (0, -0.65, 0.9), None),
    'low_front': ((-1.6, 2.9, 0.42), (0, 0.4, 0.55), None),
    'idler': ((-1.6, -2.0, 0.55), (-0.8, -1.0, 0.35), None),
    'lod1': ((3.3, 3.9, 1.9), (0, 0.1, 0.55), None),
}


def render(glb, outdir, views=None, res=(1200, 800), camo=True, samples=32, pose=None, suffix=''):
    """Renders VIEWS of the exported glb. pose: {'turret': yaw_deg, 'gun': pitch_deg} to check the mount's arc."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    scn = bpy.context.scene
    for name, deg in (pose or {}).items():
        ob = scn.objects[name]
        ob.rotation_mode = 'XYZ'
        if name == 'turret':
            ob.rotation_euler.z += math.radians(deg)
        else:
            ob.rotation_euler.x += math.radians(deg)
    objs = list(scn.objects)
    for o in scn.objects:
        if o.type == 'MESH':
            ca = o.data.color_attributes
            if len(ca):
                ca[0].name = 'Col'
            else:
                a = ca.new(name='Col', type='FLOAT_COLOR', domain='POINT')
                for d in a.data:
                    d.color = (1, 1, 1, 1)
    cm = T.camo_material(scale=1.1) if camo else None
    if not camo:
        cm = bpy.data.materials.new('plain_preview')
        cm.use_nodes = True
        nt = cm.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        att = nt.nodes.new('ShaderNodeAttribute')
        att.attribute_name = 'Col'
        mul = nt.nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        mul.inputs['A'].default_value = (*T.lin(0x5b6040), 1)
        nt.links.new(att.outputs['Color'], mul.inputs['B'])
        nt.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.75
    for o in scn.objects:
        if o.type == 'MESH':
            for i, s in enumerate(o.material_slots):
                if s.material and s.material.name.startswith('paint'):
                    o.material_slots[i].material = cm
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
    scn.view_settings.view_transform = 'AgX'
    os.makedirs(outdir, exist_ok=True)
    for name in (views or list(VIEWS)):
        lod = name == 'lod1'
        for o in objs:
            is_low = o.name.endswith('_lod1')
            if o.type == 'MESH':
                o.hide_render = (not is_low) if lod else (is_low or o.name == 'track_link')
            if lod and o.name.startswith(('wheel_', 'sprocket_', 'idler_', 'roller_', 'track_')):
                o.hide_render = True
        loc, tgt, ortho = VIEWS[name]
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho
        cam.data.lens = 50 if name not in ('gear', 'sprocket', 'idler') else 35
        cam.location = loc
        d = V(tgt) - V(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.resolution_x, scn.render.resolution_y = res
        scn.render.filepath = os.path.join(outdir, f'{name}{suffix}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scn.render.filepath)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        render(path, out, views=views, camo='--plain' not in argv)
    if '--arc' in argv:  # the MG mount at the corners of its arc (turretArcDeg 12, gunElevMin -10, gunElevMax 15)
        out = argv[argv.index('--arc') + 1]
        for yaw, pitch in ((12, -10), (-12, 15), (-12, -10), (12, 15)):
            render(path, out, views=['mg', 'mg_side'], camo=False, pose={'turret': yaw, 'gun': pitch}, suffix=f'_{yaw}_{pitch}')
