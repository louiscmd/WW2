"""Vickers E Type B (single turret, 47 mm) in Polish service, 1939.

Vickers-Armstrongs 6-ton light tank, Mark E, alternative B: one two-man turret with the short 47 mm Vickers OQF
3-pdr (low-velocity, L/32) and a coaxial machine gun (in Poland the 7.92 mm ckm wz. 30) on the right of the gun.
Riveted hull on the classic Vickers 6-ton layout: transmission in the rounded nose with the drive sprockets at the
front, driver at the front right behind a hinged front hatch, fighting compartment in the middle under the turret,
and the air-cooled Armstrong Siddeley Puma four-cylinder petrol engine at the rear under a flat deck that stays
level with the hull roof (unlike the 7TP's raised diesel deck), with louvred intakes and a two-door access hatch;
cooling air leaves through the louvres in the rear slope and the exhaust runs into a transverse silencer across the
rear plate. Polish army modification: an armoured air-intake box on the left side of the engine compartment (the
Puma overheated in Polish service). Polish fittings: Gundlach wz. 34 rotating periscope on the turret roof,
headlights and tools on the track guards.

Running gear per side: two Vickers suspension units, each with two twin-wheel bogies under a quarter-elliptic
leaf-spring pack (4 double bogies, 8 axles with 300 mm rubber-tyred wheels), four small return rollers, front drive
sprocket, rear idler, narrow manganese-steel track with a centre guide horn.
Markings: only the registration number (Polish Vickers E were registered in the 1250-1287 block); no national
insignia, as on most Polish tanks in September 1939.

Run: blender -b --factory-startup --python tools/blender/tanks/vickers_e.py [-- --preview <dir> [--views a,b]]
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from mathutils import Vector as V  # noqa: E402

import tank_lib as T  # noqa: E402
from tank_lib import (Frame, box, cyl, edge_frame, edge_plate, lathe, loft_rings, prism, rod, side_frame)  # noqa: E402

SPEC = dict(length=4.88, width=2.41, height=2.16, turret=(1.4, 1.6, 0.7), turretForward=0.0, barrelLength=1.5)
REG = '1281'

BELLY = 0.38   # hull bottom (ground clearance 0.38 m)
FLOOR = 0.80   # superstructure floor over the tracks / track-guard level
ROOF = 1.38    # hull roof = engine deck
HX = 0.78      # half width of the lower hull between the tracks
SX = 0.88      # half width of the superstructure
TX = 1.07      # track centre line
TW = 0.24      # track width
FX = 1.20      # outer edge of the track guards
TUR = V((0, SPEC['turretForward'], ROOF))  # turret ring centre

# Lower hull side profile (y, z): flat belly, the rounded transmission nose, the shallow front deck (glacis) up to the
# driver's plate, and the rear plate under the engine.
LOW = [(-2.16, BELLY), (2.02, BELLY), (2.17, 0.43), (2.28, 0.53), (2.33, 0.64), (2.32, 0.74), (2.27, 0.83),
       (2.18, 0.90), (2.04, 0.95), (1.70, 1.02), (1.70, FLOOR), (-2.20, FLOOR), (-2.18, 0.55)]
# Superstructure: near-vertical driver's plate, one flat roof over fighting and engine compartments, the 45 degree
# rear slope with the cooling-air outlet, and the short rear plate carrying the silencer.
SUP = [(1.74, FLOOR), (1.66, ROOF), (-1.90, ROOF), (-2.22, 1.06), (-2.24, FLOOR)]
DECK_FRONT = -0.70   # seam between the fighting-compartment roof and the engine deck


# ------------------------------------------------------------------------------------------------
def bolts():
    return T.Rivets(r=0.011, h=0.009, kind='bolt')


def hull(k):
    R = k.rivets
    B = bolts()
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.012), 'paint')
    k.add(prism('superstructure', SUP, -SX, SX, 'X', bev=0.01), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    k.add(prism('sup_l', SUP, -SX, SX, 'X'), 'paint', lod=1)

    # armour hit boxes following the authored hull (lower hull between the tracks, superstructure over its width)
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_profile('hull', SUP, -SX - 0.02, SX + 0.02, boxes=2)

    # Superstructure side plates (riveted to angle iron round their edges, a vertical seam at the engine bulkhead)
    side_out = T.offset_poly(SUP, -0.014)
    for s in (-1, 1):
        f = side_frame(s, SX)
        pts = [(s * y, z) for y, z in side_out]
        k.add(f.plate('side', pts, 0.016, h=0.008, bev=0.004), 'paint')
        R.outline(f, pts, spacing=0.2, inset=0.03, h=0.008)
        R.frame_line(f, s * DECK_FRONT, FLOOR + 0.06, s * DECK_FRONT, ROOF - 0.06, 0.2, h=0.008)

    # Roof: driver's compartment, turret plate and engine deck, each riveted round its border
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    for y0, y1 in ((0.66, 1.70), (DECK_FRONT, 0.66), (-1.915, DECK_FRONT)):
        pts = [(-SX - 0.012, y0), (SX + 0.012, y0), (SX + 0.012, y1), (-SX - 0.012, y1)]
        k.add(rf.plate('roof', pts, 0.022, h=0.012, bev=0.004), 'paint')
        R.outline(rf, pts, spacing=0.2, inset=0.032, h=0.012)
    # Driver's plate, front deck (glacis), nose, rear slope and rear plates
    ob, ff, fl_ = edge_plate('front', SUP[0], SUP[1], -SX - 0.012, SX + 0.012, t=0.022, off=0.008, ext=(0.0, 0.012))
    k.add(ob, 'paint')
    R.outline(ff, [(-SX - 0.012, 0.21), (SX + 0.012, 0.21), (SX + 0.012, fl_), (-SX - 0.012, fl_)], spacing=0.15, inset=0.032)
    ob, gf, gl = edge_plate('glacis', LOW[8], LOW[9], -HX - 0.01, HX + 0.01, t=0.02, off=0.007, ext=(0.01, 0.02))
    k.add(ob, 'paint')
    R.outline(gf, [(-HX, 0), (HX, 0), (HX, gl), (-HX, gl)], spacing=0.16, inset=0.03)
    for i in (2, 6):  # rivets along the seams of the bent nose plates
        f, L = edge_frame(LOW[i], LOW[i + 1], 0.0)
        R.frame_line(f, -HX + 0.05, L * 0.5, HX - 0.05, L * 0.5, 0.16)
    ob, rsf, rsl = edge_plate('rear_slope', SUP[2], SUP[3], -SX - 0.012, SX + 0.012, t=0.02, off=0.007, ext=(0.012, 0.0))
    k.add(ob, 'paint')
    R.outline(rsf, [(-SX, 0), (SX, 0), (SX, rsl), (-SX, rsl)], spacing=0.16, inset=0.03)
    ob, rpf, rpl = edge_plate('rear', SUP[3], SUP[4], -SX - 0.012, SX + 0.012, t=0.02, off=0.007, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    ob, lrf, lrl = edge_plate('rear_low', LOW[11], LOW[12], -HX - 0.008, HX + 0.008, t=0.018, off=0.006)
    k.add(ob, 'paint')
    R.outline(lrf, [(-HX, 0), (HX, 0), (HX, lrl), (-HX, lrl)], spacing=0.16, inset=0.03)

    # Driver's front hatch (right; frame u = -X so the right side is negative u): a heavy plate hinged at the top
    # with a vision slit and its armoured lip, opened outward for driving out of action
    du, dv = -0.40, 0.395
    k.add(ff.plate('drv_hatch', T.rect(0.50, 0.30, du, dv, chamfer=0.025), 0.03, h=0.02, bev=0.005), 'paint')
    R.outline(ff, T.rect(0.50, 0.30, du, dv), spacing=0.1, inset=0.024, h=0.02)
    T.vision_slit(k, ff.p(du, dv - 0.02, 0.012), ff.u, ff.v, 0.22, 0.022, frame=0.026)
    for da in (-0.16, 0.16):
        k.add(rod('drv_hinge', ff.p(du + da - 0.05, dv + 0.165, 0.03), ff.p(du + da + 0.05, dv + 0.165, 0.03), 0.016), 'paint')
    k.add(rod('drv_handle', ff.p(du + 0.205, dv - 0.09, 0.03), ff.p(du + 0.205, dv + 0.03, 0.03), 0.008), 'steel')
    # Left: small vision port for the turret crew's view of the ground ahead; registration plate under it
    k.add(ff.plate('port_l', T.rect(0.13, 0.09, 0.42, 0.49, chamfer=0.02), 0.03, h=0.02, bev=0.004), 'paint')
    k.add(ff.plate('port_l_slit', T.rect(0.08, 0.012, 0.42, 0.49), 0.005, h=0.0205), 'dark')
    k.decal('reg', ff, 0.42, 0.32, 0.30, 0.115, REG, lift=0.004)

    # Front deck: wide transmission access cover held by bolts, two lifting eyes, rivets on the nose
    cover = T.rect(1.12, 0.22, 0, gl * 0.5, chamfer=0.03)
    k.add(gf.plate('trans_cover', cover, 0.025, h=0.012, bev=0.004), 'paint')
    B.outline(gf, cover, spacing=0.15, inset=0.025, h=0.012)
    k.add(rod('cover_handle', gf.p(-0.1, gl * 0.5, 0.035), gf.p(0.1, gl * 0.5, 0.035), 0.007), 'steel')
    for x in (-0.66, 0.66):
        T.lifting_eye(k, gf.p(x, 0.05, 0.01), gf.n)

    # Driver's roof hatch over his seat, a mushroom ventilator, lifting eyes at the roof corners
    T.hatch(k, rf, -0.45, 1.36, 0.46, 0.4, hinge_side='top', lift=0.012, chamfer=0.04)
    vent = lathe('vent', [(0, 0.12), (0.025, 0.12), (0.045, 0.1), (0.065, 0.06), (0.07, 0)], axis='Z', segs=14, loc=(0.4, 1.32, ROOF + 0.012))
    k.add(vent, 'paint')
    k.add(cyl('vent_neck', 0.04, 0.04, (0.4, 1.32, ROOF + 0.03), axis='Z', segs=10), 'dark')
    for x, y in ((-0.8, 1.6), (0.8, 1.6)):
        T.lifting_eye(k, (x, y, ROOF + 0.012))

    # Turret ring guard
    k.add(cyl('ring_guard', 0.62, 0.045, TUR + V((0, 0, 0.032)), axis='Z', segs=28), 'paint')

    engine_deck(k, rf)

    # Rear slope: cooling-air outlet louvres of the air-cooled Puma
    c = rsf.p(0, rsl * 0.52, 0.0)
    louvres(k, c, (1.30, 0.28), 4, normal=rsf.n, along=rsf.v, tilt=35)
    rear(k, rpf, rpl, lrf, lrl)

    # Final drive housings (sprocket hubs) and idler brackets with track adjusters
    for s in (-1, 1):
        L = TX - 0.06 - HX
        k.add(cyl('final_drive', 0.13, L, (s * (HX + L / 2), SPR[0], SPR[1]), axis='X', segs=16), 'paint')
        k.add(cyl('final_drive_cap', 0.16, 0.03, (s * (HX + 0.015), SPR[0], SPR[1]), axis='X', segs=16), 'paint')
        for q in range(6):
            a = math.tau * q / 6
            B.add((s * (HX + 0.03), SPR[0] + 0.135 * math.cos(a), SPR[1] + 0.135 * math.sin(a)), (s, 0, 0))
        L = TX - 0.09 - HX
        k.add(cyl('idler_axle', 0.05, L + 0.03, (s * (HX + L / 2), IDL[0], IDL[1]), axis='X', segs=12), 'paint')
        k.add(box('idler_bracket', (0.05, 0.40, 0.17), (s * (HX + 0.025), IDL[0] + 0.1, IDL[1] + 0.05), bev=0.01), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.06), -2.16, IDL[1] + 0.11), (s * (HX + 0.06), IDL[0] + 0.02, IDL[1] + 0.02), 0.022), 'steel')
        k.add(cyl('adjuster_nut', 0.032, 0.04, (s * (HX + 0.06), -2.15, IDL[1] + 0.106), axis='Y', segs=6), 'steel')
        k.add(lathe('final_drive_l', [(0, 0.14), (TX - 0.06 - HX, 0.14)], axis='X', segs=8,
                    loc=(HX if s > 0 else -TX + 0.06, SPR[0], SPR[1]), closed=True), 'paint', lod=1)
    bo = B.build('hull_bolts')
    k.add(bo, 'paint')

    air_intake_box(k)


def engine_deck(k, rf):
    """Flat engine deck over the Armstrong Siddeley Puma: louvred air intakes either side of a two-door engine
    access hatch, a fuel filler cap on the right and the oil filler on the left."""
    yd = -1.30
    for x in (-0.53, 0.53):
        louvres(k, (x, yd, ROOF + 0.012), (0.36, 0.86), 9, normal=(0, 0, 1), along=(0, 1, 0), tilt=-30)
    # two doors meeting on the centre line, hinged at their outer edges
    for sx in (-1, 1):
        T.hatch(k, rf, sx * 0.145, yd, 0.27, 0.86, hinge_side='right' if sx > 0 else 'left', lift=0.012, rivet=False, chamfer=0.015)
    for x, r in ((0.82, 0.055), (-0.82, 0.045)):
        k.add(lathe('filler', [(0, r), (0.022, r), (0.03, r - 0.008), (0.03, 0)], axis='Z', segs=12, loc=(x, -1.50, ROOF + 0.012)), 'paint')
        k.add(box('filler_lug', (0.02, 0.06, 0.02), (x, -1.50, ROOF + 0.05)), 'paint')


def rear(k, rpf, rpl, lrf, lrl):
    """Transverse silencer with a perforated heat shield across the rear plate, the exhaust from the engine
    compartment into it, tailpipe, tow hooks, towing pintle, tail lamp and the registration plate."""
    my, mz, mr, ml = -2.37, 0.94, 0.095, 1.18
    T.muffler(k, (0.0, my, mz), ml, mr, axis=(1, 0, 0), slots=5,
              pipes=[[(-0.66, -2.23, 0.86), (-0.66, -2.30, 0.86), (-0.60, my, mz - 0.02)],
                     [(ml / 2 - 0.02, my, mz - 0.02), (ml / 2 + 0.08, my - 0.01, mz - 0.05), (ml / 2 + 0.13, my - 0.03, mz - 0.13)]])
    for x in (-(ml / 2 - 0.1), ml / 2 - 0.1):  # support arms from the rear plate to the silencer saddles
        k.add(box('silencer_arm', (0.035, 0.16, 0.03), (x, -2.31, mz - mr - 0.03)), 'paint')
        k.add(box('silencer_foot', (0.08, 0.012, 0.08), (x, -2.252, mz - mr - 0.03)), 'paint')
    # lower rear plate: registration number, tail lamp, tow hooks and pintle
    rdf = Frame(lrf.p(0, lrl * 0.5), (1, 0, 0), -lrf.v)
    k.decal('reg', rdf, -0.40, 0.02, 0.30, 0.115, REG, lift=0.006)
    lp = rdf.p(0.42, 0.04, 0.0)
    k.add(cyl('tail_lamp', 0.04, 0.05, lp + V((0, -0.02, 0)), axis='Y', segs=12), 'paint')
    k.add(cyl('tail_lens', 0.032, 0.01, lp + V((0, -0.047, 0)), axis='Y', segs=12), 'glass')
    for x in (-0.58, 0.58):
        T.tow_hook(k, (x, -2.20, 0.50), facing=(0, -1, 0))
        T.tow_hook(k, (x, 2.28, 0.52), facing=(0, 1, 0))
    pintle(k)


def pintle(k):
    """Towing pintle: a bolted mounting plate on the lower rear plate carrying a U-shaped jaw (upper and lower
    cheek with rounded ends and a web between them) and a vertical drop pin running through both cheeks."""
    k.add(box('pintle_mount', (0.20, 0.04, 0.17), (0, -2.168, 0.465), bev=0.006), 'paint')
    for x in (-0.07, 0.07):
        for z in (0.405, 0.525):
            k.add(cyl('pintle_bolt', 0.011, 0.012, (x, -2.192, z), axis='Y', segs=6), 'steel')
    py = -2.27                                    # pin axis
    jaw = [(-0.055, -2.19), (0.055, -2.19), (0.055, py)] +           [(0.055 * math.cos(a), py - 0.055 * math.sin(a)) for a in (math.pi * i / 6 for i in range(1, 6))] +           [(-0.055, py)]
    for z0 in (0.410, 0.500):                     # cheeks, 22 mm plate, 68 mm jaw opening between them
        k.add(prism('pintle_cheek', jaw, z0, z0 + 0.022, 'Z', bev=0.003), 'paint')
    k.add(box('pintle_web', (0.11, 0.03, 0.112), (0, -2.203, 0.466), bev=0.004), 'paint')
    k.add(rod('pintle_pin', (0, py, 0.392), (0, py, 0.545), 0.016), 'steel')
    k.add(cyl('pintle_pin_head', 0.03, 0.018, (0, py, 0.548), axis='Z', segs=12, bev=0.004), 'steel')


def louvres(k, centre, size, n, normal=(0, 0, 1), along=(0, 1, 0), tilt=30, depth=0.05):
    """Armoured louvre grille read clearly from a distance: a raised frame, a dark-lined opening (dark floor and
    dark inner walls) and n slats tilted by `tilt` with a real gap between them (each slat covers ~68 % of the pitch
    in plan), so the opening reads as dark lines between lit slats from above and behind. The slats run into the
    side frames (no open ends), and the frame stands ~15 mm proud of the slat tops."""
    c, nz, ay = V(centre), V(normal).normalized(), V(along).normalized()
    ax = ay.cross(nz)
    w, l = size
    fw = 0.04
    th = math.radians(abs(tilt))
    pitch = l / n
    chord = 0.68 * pitch / math.cos(th)
    rise = chord * math.sin(th)
    H = max(depth, rise + 0.022)                  # frame top above the plate surface
    for sx in (-1, 1):
        k.add(T.plate('grille_frame_s', T.rect(fw, l + 2 * fw), c + ax * sx * (w / 2 + fw / 2) + nz * H, ax, ay, H + 0.006, bev=0.003), 'paint')
        # 15 mm retaining lip over the slat ends (the bolted cover strip of the real grilles)
        k.add(T.plate('grille_lip', T.rect(0.015, l), c + ax * sx * (w / 2 - 0.0075) + nz * H, ax, ay, 0.012), 'paint')
        # dark lining of the inner wall (soot / shadow inside the intake)
        k.add(T.plate('grille_lining', T.rect(l, H - 0.01, 0, (H - 0.01) / 2), c + ax * sx * (w / 2 - 0.0005), ay, nz, 0.003), 'dark')
    for sy in (-1, 1):
        k.add(T.plate('grille_frame_e', T.rect(w, fw), c + ay * sy * (l / 2 + fw / 2) + nz * H, ax, ay, H + 0.006, bev=0.003), 'paint')
        k.add(T.plate('grille_lining', T.rect(w, H - 0.01, 0, (H - 0.01) / 2), c + ay * sy * (l / 2 - 0.0005), ax, nz, 0.003), 'dark')
    k.add(T.plate('grille_hole', T.rect(w + 0.004, l + 0.004), c + nz * 0.0015, ax, ay, 0.003), 'dark')
    sg = 1 if tilt >= 0 else -1
    zc = 0.004 + rise / 2 + 0.003
    for i in range(n):
        y = -l / 2 + pitch * (i + 0.5)
        k.add(T.slat_bar('slat', w + fw, chord, 0.006, sg * th), 'paint', xform=(c + ay * y + nz * zc, ay, nz))
    if w > 0.6:   # stiffening bar across the middle of wide grilles, flush with the frame
        k.add(T.plate('grille_bar', T.rect(0.03, l), c + nz * (H - 0.004), ax, ay, H - 0.004), 'paint')


def air_intake_box(k):
    """Polish modification: armoured air-intake box on the left track guard against the engine compartment, its
    louvred outer face feeding the air-cooled engine from the side, riveted to the superstructure side."""
    y0, y1 = -1.74, -0.82
    x_in, x_out = -SX - 0.004, -1.17
    zt = 1.27
    prof = [(x_in, FLOOR + 0.006), (x_out, FLOOR + 0.006), (x_out, zt - 0.08), (x_out + 0.08, zt), (x_in, zt)]
    # sloped front face: build as a prism along Y, then a wedge in front
    k.add(prism('intake_box', prof, y0, y1, 'Y', bev=0.006), 'paint')
    k.add(prism('intake_box_l', prof, y0, y1, 'Y'), 'paint', lod=1)
    nose = [(y1, FLOOR + 0.006), (y1 + 0.10, FLOOR + 0.006), (y1, zt - 0.06)]
    k.add(prism('intake_nose', nose, x_out + 0.004, x_in, 'X', bev=0.003), 'paint')
    # louvres on the outer face
    louvres(k, V((x_out, (y0 + y1) / 2, 1.01)), (0.22, 0.72), 7, normal=(-1, 0, 0), along=(0, 1, 0), tilt=-35)
    R = k.rivets
    sf = Frame((x_out, 0, 0), (0, -1, 0), (0, 0, 1))
    R.outline(sf, [(-y1, FLOOR + 0.006), (-y0, FLOOR + 0.006), (-y0, zt - 0.08), (-y1, zt - 0.08)], spacing=0.13, inset=0.025)
    tf = Frame((0, 0, zt), (1, 0, 0), (0, 1, 0))
    R.outline(tf, [(x_out + 0.08, y0), (x_in, y0), (x_in, y1), (x_out + 0.08, y1)], spacing=0.13, inset=0.025)
    k.add(box('intake_lid_hinge', (0.02, 0.8, 0.02), (x_in - 0.02, (y0 + y1) / 2, zt + 0.01)), 'paint')


# ------------------------------------------------------------------------------------------------
def suspension(k, wheels, rollers):
    """Vickers suspension units (bracket, leaf-spring pack, two bogies each) and return-roller brackets."""
    for s in (-1, 1):
        xt = s * TX
        for yu in UNITS:
            T.vickers_unit(k, xt, yu, HX, wheels[0][1])
        for (y, z, r) in rollers:
            x_in = TX - 0.035 - 0.045
            k.add(box('roller_arm', (x_in - HX, 0.06, 0.07), (s * (HX + (x_in - HX) / 2), y, z)), 'paint')


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Track guards with turned-down lips and sloped ends; tools, stowage box, headlights, horn."""
    top = [(-2.27, 0.69), (-2.0, FLOOR + 0.006), (2.0, FLOOR + 0.006), (2.33, 0.655)]
    for s in (-1, 1):
        prof = top + [(y, z - 0.008) for y, z in reversed(top)]
        x0, x1 = (SX - 0.01, FX) if s > 0 else (-FX, -SX + 0.01)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        lip = top + [(y, z - 0.045) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.007) if s > 0 else (-FX - 0.007, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        for y in (-1.6, -0.4, 0.8, 1.8):
            k.add(box('guard_bracket', (0.025, 0.025, 0.08), (s * 1.19, y, FLOOR - 0.045)), 'paint')
        T.headlight(k, (s * 1.05, 1.86, 0.95), r=0.08, depth=0.12)
    gz = FLOOR + 0.006
    # Left guard, ahead of the air-intake box: shovel and crowbar
    T.tool_shovel(k, (-1.04, 0.30, gz + 0.03), along=(0, 1, 0))
    T.tool_crowbar(k, (-1.165, -0.64, gz + 0.02), along=(0, 1, 0), length=1.05)
    # Right guard: axe and sledge forward, the jack, stowage box at the rear
    T.tool_axe(k, (1.165, 0.86, gz + 0.02), along=(0, 1, 0), flip=True)
    T.tool_sledge(k, (1.07, -0.30, gz + 0.02), along=(0, 1, 0))
    T.tool_jack(k, (1.1, -0.48, gz), along=(0, -1, 0))
    T.stowage_box(k, (1.06, -1.42, gz + 0.13), (0.24, 0.76, 0.25))
    k.add(box('box_l', (0.24, 0.76, 0.25), (1.06, -1.42, gz + 0.13)), 'paint', lod=1)
    # Horn on the left front guard
    k.add(lathe('horn', [(0, 0), (0, 0.03), (0.06, 0.03), (0.11, 0.055), (0.12, 0.06), (0.12, 0.053), (0.08, 0.02), (0.08, 0)], axis='Y', segs=12, loc=(-1.12, 1.55, gz + 0.09)), 'paint')
    k.add(rod('horn_stem', (-1.12, 1.58, gz), (-1.12, 1.58, gz + 0.06), 0.012, segs=6), 'paint')


# ------------------------------------------------------------------------------------------------
def turret_rings():
    """Horizontal sections of the Vickers turret (local to the ring centre): slightly sloped walls, cut front
    corners and the rear bustle overhanging the engine deck, its underside sloping up toward the back."""
    def ring(z, fy, fw, cw, cy, sw, sy, rw, ry):
        pts = [(fw, fy), (-fw, fy), (-cw, cy), (-sw, 0.05), (-sw, sy), (-rw, ry), (rw, ry), (sw, sy), (sw, 0.05), (cw, cy)]
        return [(x, y, z) for x, y in pts]
    return [
        ring(0.02, 0.56, 0.42, 0.62, 0.38, 0.70, -0.40, 0.56, -0.58),
        ring(0.26, 0.55, 0.415, 0.61, 0.372, 0.688, -0.42, 0.55, -0.62),
        ring(0.40, 0.545, 0.41, 0.605, 0.368, 0.682, -0.60, 0.50, -1.00),
        ring(0.66, 0.53, 0.40, 0.585, 0.355, 0.66, -0.62, 0.48, -1.02),
        ring(0.68, 0.52, 0.39, 0.575, 0.35, 0.65, -0.62, 0.47, -1.01),
    ]


def turret(k):
    RT = k.rivets_turret
    rings = turret_rings()
    world = [[TUR + V(p) for p in r] for r in rings]
    k.add(loft_rings('turret_shell', world, bev=0.012), 'paint', group='turret')
    k.add(loft_rings('turret_shell_l', world), 'paint', group='turret', lod=1)
    top = [(x, y) for x, y, _ in rings[-1]]
    roof = T.offset_poly(top, 0.006)
    rz = rings[-1][0][2]
    rf = Frame(TUR + V((0, 0, rz)), (1, 0, 0), (0, 1, 0))
    k.add(rf.plate('turret_roof', roof, 0.022, h=0.014, bev=0.004), 'paint', group='turret')
    RT.outline(rf, roof, spacing=0.17, inset=0.035, h=0.014)
    # rivet rows below the roof edge, and where the bustle joins the side walls
    n = len(top)
    for i in range(n):
        a, b = V(rings[3][i]), V(rings[3][(i + 1) % n])
        a2, b2 = V(rings[2][i]), V(rings[2][(i + 1) % n])
        ctr = (a + b) / 2
        nrm = (b - a).cross(a2 - a).normalized()
        if nrm.dot(ctr - V((0, 0, ctr.z))) < 0:
            nrm = -nrm
        L = (b - a).length
        cnt = max(2, int(L / 0.14))
        for q in range(1, cnt):
            RT.add(TUR + a.lerp(b, q / cnt) + V((0, 0, -0.03)) + nrm * 0.002, nrm)
        # a rivet row along the base of the bustle overhang
        if i in (4, 5, 6):
            for q in range(1, cnt):
                RT.add(TUR + a2.lerp(b2, q / cnt) + V((0, 0, 0.03)) + nrm * 0.002, nrm)
    # vision ports: both front chamfers and both sides, one in the bustle rear for the loader
    for i, j, along in ((1, 2, 0.5), (9, 0, 0.5), (3, 4, 0.45), (7, 8, 0.55)):
        a, b = V(rings[2][i]), V(rings[2][j])
        up = V(rings[3][i]) - V(rings[2][i])
        u = (b - a).normalized()
        f = Frame(TUR + a.lerp(b, along), u, up)
        if f.n.dot(V((f.o.x - TUR.x, f.o.y - TUR.y, 0))) < 0:
            f = Frame(TUR + a.lerp(b, along), -u, up)
        T.vision_slit(k, f.p(0, 0.07), f.u, f.v, 0.13, 0.022, frame=0.028, group='turret')
    # roof: commander's two-leaf hatch (leaves hinged fore and aft), Gundlach wz. 34 periscope ahead of it on the
    # left, a mushroom ventilator on the right, lifting eyes on the corners
    hz = 0.014 + 0.016
    for sy, cy in ((1, -0.30), (-1, -0.62)):
        k.add(rf.plate('hatch', T.rect(0.50, 0.30, -0.08, cy, chamfer=0.03), 0.03, h=hz, bev=0.005), 'paint', group='turret')
        RT.outline(rf, T.rect(0.50, 0.30, -0.08, cy), spacing=0.1, inset=0.022, h=hz)
        e = cy + sy * 0.16
        for dx in (-0.15, 0.15):
            k.add(rod('hatch_hinge', rf.p(-0.08 + dx - 0.05, e, hz), rf.p(-0.08 + dx + 0.05, e, hz), 0.016), 'paint', group='turret')
        k.add(rod('hatch_handle', rf.p(-0.16, cy - sy * 0.08, hz + 0.012), rf.p(0.0, cy - sy * 0.08, hz + 0.012), 0.007), 'steel', group='turret')
    T.periscope_gundlach(k, rf.p(-0.33, 0.18, 0.014), group='turret')
    vent = lathe('t_vent', [(0, 0.1), (0.02, 0.1), (0.04, 0.085), (0.055, 0.05), (0.06, 0)], axis='Z', segs=14, loc=rf.p(0.36, 0.0, 0.012))
    k.add(vent, 'paint', group='turret')
    for x, y in ((-0.44, 0.36), (0.44, 0.36), (-0.36, -0.86), (0.36, -0.86)):
        T.lifting_eye(k, rf.p(x, y, 0.014), group='turret')
    # pistol port in the bustle rear
    k.add(cyl('pistol_port', 0.05, 0.035, TUR + V((0, -1.02, 0.52)), axis='Y', segs=14, bev=0.006), 'paint', group='turret')
    k.add(cyl('pistol_plug', 0.02, 0.012, TUR + V((0, -1.04, 0.52)), axis='Y', segs=8), 'steel', group='turret')
    # gun mantlet frame (fixed armour round the opening) on the turret front
    G = k.gun_origin
    fr = Frame(TUR + V((0, 0.555, 0.04)), (-1, 0, 0), (0, -0.025, 0.66))
    gz = G.z - TUR.z - 0.04
    k.add(fr.plate('mantlet_frame', T.rect(0.80, 0.50, 0, gz, chamfer=0.07), 0.05, h=0.02, bev=0.008), 'paint', group='turret')
    RT.outline(fr, T.rect(0.80, 0.50, 0, gz), spacing=0.1, inset=0.025, h=0.02)


def gun(k):
    """Drum mantlet with the short 47 mm Vickers OQF 3-pdr on the turret axis and the coaxial ckm wz. 30 in its
    armoured jacket on the right; sight aperture on the left."""
    G = k.gun_origin
    k.add(T.segment_prism('mantlet_drum', G, 0.225, math.radians(-75), math.radians(75), 0.66, segs=12), 'paint', group='mantlet')
    for x in (-0.345, 0.345):
        k.add(cyl('trunnion', 0.06, 0.04, G + V((x, 0, 0)), axis='X', segs=12), 'paint', group='mantlet')
    for a in range(-60, 61, 30):
        ar = math.radians(a)
        for x in (-0.30, 0.30):
            k.rivets_gun.add(G + V((x, 0.228 * math.cos(ar), 0.228 * math.sin(ar))), (0, math.cos(ar), math.sin(ar)))
    # gun collar on the drum face, the barrel with its thick recoil jacket, tapered tube and muzzle band, bore
    k.add(lathe('gun_collar', [(0.19, 0.0), (0.19, 0.105), (0.26, 0.105), (0.29, 0.088), (0.29, 0.0)], axis='Y', segs=16, loc=G), 'paint', group='mantlet')
    L = SPEC['barrelLength']
    prof = [(0.2, 0), (0.2, 0.074), (0.52, 0.074), (0.55, 0.062), (0.58, 0.054), (L - 0.10, 0.045), (L - 0.09, 0.05),
            (L, 0.05), (L, 0.0245), (L - 0.09, 0.0245), (L - 0.09, 0)]
    k.add(lathe('barrel', prof, axis='Y', segs=16, loc=G), 'paint', group='barrel')
    k.add(cyl('bore', 0.0245, 0.004, G + V((0, L - 0.085, 0)), axis='Y', segs=10), 'dark', group='barrel')
    k.add(lathe('barrel_l', [(0.2, 0.074), (0.55, 0.074), (0.56, 0.05), (L, 0.048)], axis='Y', segs=6, loc=G, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (0.66, 0.14, 0.4), G + V((0, 0.16, 0))), 'paint', group='barrel', lod=1)
    # coaxial MG: armoured jacket through the drum, barrel with the muzzle booster
    m = G + V((0.215, 0, -0.01))
    k.add(lathe('mg_sleeve', [(0.15, 0), (0.15, 0.05), (0.35, 0.046), (0.37, 0.034), (0.40, 0.03), (0.40, 0)], axis='Y', segs=12, loc=m), 'paint', group='mantlet')
    k.add(lathe('mg_barrel', [(0.39, 0.011), (0.47, 0.011), (0.475, 0.016), (0.51, 0.016), (0.51, 0.006), (0.50, 0.006), (0.50, 0)], axis='Y', segs=10, loc=m), 'dark', group='mantlet')
    # gunner's telescope aperture on the left of the gun
    s = G + V((-0.19, 0.0, 0.05))
    k.add(lathe('sight_hood', [(0.17, 0), (0.17, 0.035), (0.245, 0.032), (0.245, 0.0)], axis='Y', segs=10, loc=s), 'paint', group='mantlet')
    k.add(cyl('sight_glass', 0.02, 0.004, s + V((0, 0.247, 0)), axis='Y', segs=10), 'glass', group='mantlet')
    k.mg_muzzle = m + V((0, 0.51, 0))
    k.muzzle = G + V((0, L, 0))


# ------------------------------------------------------------------------------------------------
UNITS = (0.80, -0.80)                         # suspension unit centres along the hull
SPR = (2.06, 0.44)                            # sprocket axle (y, z)
IDL = (-2.02, 0.38, 0.20)                     # idler axle (y, z) and radius


def build():
    k = T.Kit('vickers_e', SPEC, paint=0x55593a)
    k.rivets.segs = 4  # 1 cm hull rivets as four-sided domes (keeps the hull inside the triangle budget)
    k.turret_origin = TUR.copy()
    k.gun_origin = TUR + V((0, 0.50, 0.33))
    t = 0.016
    z_w = 0.012 + t + 0.15  # grouser + shoe + wheel radius
    wheels = []
    for yu in UNITS:
        for yb in (yu + 0.36, yu - 0.36):
            for d in (0.16, -0.16):
                wheels.append((yb + d, z_w, 0.15))
    sp = (SPR[0], SPR[1], 0.09 / (2 * math.sin(math.pi / 16)), 16)
    ztop_s, ztop_i = sp[1] + sp[2], IDL[1] + IDL[2] + t / 2
    rollers = []
    for y in (1.10, 0.37, -0.37, -1.10):  # return rollers just above the straight line sprocket top - idler top
        zl = ztop_i + (ztop_s - ztop_i) * (y - IDL[0]) / (sp[0] - IDL[0])
        rollers.append((y, zl + 0.006 - 0.06 - t / 2, 0.06))
    hull(k)
    suspension(k, wheels, rollers)
    guards(k)
    turret(k)
    gun(k)
    k.running_gear(dict(track_x=TX, track_w=TW, pitch=0.09, thick=t, horn=(0.034, 0.055), grouser=0.012,
                        wheels=wheels, wheel_w=0.08, wheel_gap=0.07, wheel_tyre=0.032, wheel_segs=12,
                        sprocket=sp, sprocket_w=0.03, sprocket_gap=0.07, idler=IDL, idler_w=0.05, idler_gap=0.07,
                        rollers=rollers, roller_w=0.04, roller_gap=0.07, roller_tyre=0.016, sag=0.012))
    return k.finish(lod1_ratio=1.0)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        T.render_previews(path, out, views=views)
