"""Panzerkampfwagen II Ausf. C (Sd.Kfz. 121), as in Poland, September 1939.

Welded hull (MAN design): rounded nose of bent plate with a shallow glacis carrying the two steering-brake access
hatches, superstructure overhanging the tracks with the driver's visor on the left of the front plate and a vision
port in each side, flat roof running back over the Maybach HL 62 engine deck (two access hatches, air outlet),
sloped rear plate. Transverse silencer on the rear with the smoke-candle rack (Nebelkerzenabwurfvorrichtung) beside
it. Small turret with sloped walls: external mantlet carrying the 2 cm KwK 30 L/55 (left) and the coaxial MG 34
(right) with the TZF 4 sight between them, a vision flap in each side, a roof hatch and the two commander's
periscopes ahead of it (the cupola only came in 1940). Running gear per side: five large rubber-tyred twin road
wheels, each on its own crank arm sprung by a quarter-elliptic leaf spring, four return rollers, a high front drive
sprocket and a rear idler; Kgs 67/300/90 track (300 mm, 90 mm pitch, 108 links). FuG 5 radio: rod antenna on the
right, lowered back into its trough. Markings of the Polish campaign: plain white crosses on the turret sides and
rear and on the hull rear.

Run: blender -b --factory-startup --python tools/blender/tanks/pz2c.py [-- --preview <dir> [--views a,b] [--camo]]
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
from tank_lib import box, cyl, edge_frame, edge_plate, lathe, loft_rings, prism, rod, side_frame, Frame  # noqa: E402

SPEC = dict(length=4.81, width=2.22, height=1.99, turret=(1.3, 1.6, 0.65), turretForward=0.1, barrelLength=1.2)

BELLY = 0.345  # hull bottom (ground clearance 34.5 cm)
FLOOR = 0.87   # superstructure floor over the tracks / track-guard level
ROOF = 1.38    # hull roof (fighting compartment and engine deck are level)
HX = 0.68      # half width of the lower hull between the tracks
SX = 0.91      # half width of the superstructure (overhangs the tracks)
TX = 0.96      # track centre line (gauge 1.92 m)
FX = 1.105     # outer edge of the track guards
TUR = V((0, SPEC['turretForward'], ROOF))  # turret ring centre
GUN_X = -0.075  # KwK 30 bore axis left of the trunnion centre (coaxial MG 34 on the right)

# road wheels (5 per side, 550 mm), sprocket and idler
RW = 0.275
WHEEL_Y = (1.30, 0.65, 0.0, -0.65, -1.30)
TRK_T = 0.014   # shoe thickness
GROUSER = 0.012
Z_W = GROUSER + TRK_T + RW
SPR = (1.965, 0.53, 0.09 / (2 * math.sin(math.pi / 20)), 20)   # y, z, pitch radius, teeth
IDL = (-1.975, 0.55, 0.25)

# lower hull side profile: belly, the rounded nose (bent plate, radius 0.275 m), the shallow glacis up to the
# superstructure front plate, and the rear plate with its lower chamfer
_NC, _NR = (2.03, 0.62), 0.275
NOSE = [(_NC[0] + _NR * math.cos(math.radians(a)), _NC[1] + _NR * math.sin(math.radians(a))) for a in (-90, -68, -45, -22, 0, 22, 45)]
GLACIS_TOP = (1.745, 0.945)
LOW = [(-2.09, BELLY)] + NOSE + [GLACIS_TOP, (1.60, FLOOR), (-2.245, FLOOR), (-2.235, 0.52)]
# superstructure: near-vertical front plate, level roof, sloped upper rear plate, short vertical rear plate
SUP = [(1.765, FLOOR), (1.715, ROOF), (-1.80, ROOF), (-2.20, 1.06), (-2.245, FLOOR)]


def cross_material():
    """White national cross paint (slightly off-white with brush and wear variation)."""
    import numpy as np
    n = 128
    rng = np.random.default_rng(39)
    base = np.array([0.80, 0.80, 0.76], np.float32)
    noise = rng.normal(0, 1, (n, n)).astype(np.float32)
    for _ in range(3):  # blur into soft brush variation
        noise = (noise + np.roll(noise, 1, 0) + np.roll(noise, -1, 0) + np.roll(noise, 1, 1) + np.roll(noise, -1, 1)) / 5
    img = np.ones((n, n, 4), np.float32)
    for c in range(3):
        img[..., c] = np.clip(base[c] * (1 + 0.08 * noise / (noise.std() + 1e-6)), 0, 1)
    chips = rng.random((n, n)) > 0.997
    img[chips, :3] *= 0.45
    im = bpy.data.images.new('decal_cross', n, n, alpha=False)
    im.pixels.foreach_set(img.ravel())
    im.pack()
    return T.image_material('decal_cross', im, rough=0.8)


def cross_mesh(name, f, a, b, size, arm, lift=0.003, uv=True):
    """Plain Greek cross (the 1939 marking) on Frame f centred at (a, b): five quads sharing their corners (centre
    square and four arms), UVs 0..1 over its bounds."""
    h, w = size / 2, arm / 2
    bm = bmesh.new()
    vs = {}

    def v(x, y):
        if (x, y) not in vs:
            vs[(x, y)] = bm.verts.new(f.p(a + x, b + y, lift))
        return vs[(x, y)]
    quads = [((-w, -w), (w, -w), (w, w), (-w, w)), ((w, -w), (h, -w), (h, w), (w, w)), ((-h, -w), (-w, -w), (-w, w), (-h, w)),
             ((-w, w), (w, w), (w, h), (-w, h)), ((-w, -h), (w, -h), (w, -w), (-w, -w))]
    faces = [(bm.faces.new([v(*c) for c in q]), q) for q in quads]
    if uv:  # parts joined into a group get metre UVs from the kit instead
        uvl = bm.loops.layers.uv.new('UVMap')
        for face, q in faces:
            for loop, (x, y) in zip(face.loops, q):
                loop[uvl].uv = (0.5 + x / size, 0.5 + y / size)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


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

    # Superstructure side plates (welded: flush plates with chamfered edges)
    side_out = T.offset_poly(SUP, -0.012)
    for s in (-1, 1):
        f = side_frame(s, SX)
        pts = [(s * y, z) for y, z in side_out]
        k.add(f.plate('side', pts, 0.014, h=0.006, bev=0.003), 'paint')
        # lower hull side plate (between the tracks)
        fl = side_frame(s, HX)
        lp = [(s * y, z) for y, z in T.offset_poly(LOW, -0.012)]
        k.add(fl.plate('hull_side', lp, 0.012, h=0.005, bev=0.002), 'paint')

    # Roof: front plate, turret plate, engine deck
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    for y0, y1 in ((0.92, SUP[1][0] + 0.008), (-0.74, 0.92), (-1.808, -0.74)):
        pts = [(-SX - 0.008, y0), (SX + 0.008, y0), (SX + 0.008, y1), (-SX - 0.008, y1)]
        k.add(rf.plate('roof', pts, 0.018, h=0.01, bev=0.003), 'paint')
    # front (driver's) plate, glacis, rear plates
    ob, ff, fl_ = edge_plate('front', SUP[0], SUP[1], -SX - 0.01, SX + 0.01, t=0.02, off=0.007, ext=(0.0, 0.01))
    k.add(ob, 'paint')
    ob, gf, gl = edge_plate('glacis', NOSE[-1], GLACIS_TOP, -HX - 0.008, HX + 0.008, t=0.018, off=0.006, ext=(0.004, 0.0))
    k.add(ob, 'paint')
    ob, rsf, rsl = edge_plate('rear_slope', SUP[3 - 1], SUP[3], -SX - 0.01, SX + 0.01, t=0.018, off=0.006, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    ob, rpf, rpl = edge_plate('rear', SUP[3], SUP[4], -SX - 0.01, SX + 0.01, t=0.018, off=0.006, ext=(0.006, 0.0))
    k.add(ob, 'paint')
    ob, lrf, lrl = edge_plate('rear_low', LOW[-2], LOW[-1], -HX - 0.006, HX + 0.006, t=0.016, off=0.005)
    k.add(ob, 'paint')
    # bolted seam between the bent nose plate and the glacis
    f, L = edge_frame(NOSE[-2], NOSE[-1], 0.004)
    R.frame_line(f, -HX + 0.06, L, HX - 0.06, L, 0.12)

    # Driver's visor (Fahrersehklappe) on the left of the front plate: armoured block, visor flap with the
    # slit, the flap's hinge on top; the radio operator has no front visor on the Ausf. C
    vu, vb = 0.40, 0.29   # frame u = -X, so +u is the tank's left
    k.add(ff.plate('visor_block', T.rect(0.40, 0.19, vu, vb, chamfer=0.035), 0.06, h=0.055, bev=0.008), 'paint')
    k.add(ff.plate('visor_flap', T.rect(0.30, 0.10, vu, vb - 0.01, chamfer=0.012), 0.02, h=0.072, bev=0.004), 'paint')
    k.add(ff.plate('visor_slit', T.rect(0.20, 0.018, vu, vb - 0.005), 0.01, h=0.0725), 'dark')
    k.add(rod('visor_hinge', ff.p(vu - 0.13, vb + 0.06, 0.068), ff.p(vu + 0.13, vb + 0.06, 0.068), 0.012), 'paint')
    for du in (-0.16, 0.16):
        for dv in (-0.065, 0.065):
            R.add(ff.p(vu + du, vb + dv, 0.055), ff.n)

    # Glacis: two steering-brake access hatches side by side, hinged at their front edge, with handles
    for a in (-0.33, 0.33):
        k.add(gf.plate('brake_hatch', T.rect(0.48, 0.30, a, gl * 0.5, chamfer=0.025), 0.026, h=0.012, bev=0.004), 'paint')
        R.outline(gf, T.rect(0.48, 0.30, a, gl * 0.5), spacing=0.105, inset=0.02, h=0.012)
        for da in (-0.15, 0.15):
            k.add(rod('brake_hinge', gf.p(a + da - 0.05, gl * 0.5 - 0.165, 0.018), gf.p(a + da + 0.05, gl * 0.5 - 0.165, 0.018), 0.016), 'paint')
        k.add(rod('brake_handle', gf.p(a - 0.07, gl * 0.5 + 0.09, 0.03), gf.p(a + 0.07, gl * 0.5 + 0.09, 0.03), 0.007), 'steel')

    # Side vision ports (driver left, radio operator right) near the front of the superstructure sides
    for s in (-1, 1):
        f = side_frame(s, SX + 0.006)
        T.vision_slit(k, f.p(s * 1.33, 1.12), f.u, f.v, 0.16, 0.024, frame=0.028)

    # Hull roof ahead of the turret: ventilator, lifting eyes; turret ring collar
    vent = lathe('vent', [(0, 0.1), (0.022, 0.1), (0.04, 0.085), (0.055, 0.04), (0.06, 0)], axis='Z', segs=12, loc=(0.48, 1.38, ROOF + 0.01))
    k.add(vent, 'paint')
    for x, y in ((-0.80, 1.6), (0.80, 1.6), (-0.80, -1.55), (0.80, -1.55)):
        T.lifting_eye(k, (x, y, ROOF + 0.01))
    # Turret ring under the turret (1.0 m opening, race collar): hidden while the turret sits on it, but when an
    # ammunition detonation throws the turret off the hull shows the dark opening instead of a solid roof plate
    rz = ROOF + 0.01
    k.add(lathe('turret_race', [(0, 0.565), (0.0016, 0.565), (0.0016, 0.5), (0, 0.5)], axis='Z', segs=32,
                loc=(TUR.x, TUR.y, rz)), 'paint')
    k.add(lathe('turret_well', [(0, 0.499), (0.0011, 0.499), (0.0011, 0)], axis='Z', segs=32, loc=(TUR.x, TUR.y, rz)), 'dark')
    k.add(lathe('turret_well_l', [(0, 0.5), (0.0012, 0.5), (0.0012, 0)], axis='Z', segs=12, loc=(TUR.x, TUR.y, rz)), 'dark', lod=1)

    # Engine deck (Maybach HL 62 TR): two access hatches hinged at the front, fuel fillers, and the armoured air
    # outlet louvres across the rear of the deck
    df = rf
    for x in (-0.44, 0.44):
        T.hatch(k, df, x, -1.19, 0.62, 0.56, hinge_side='top', lift=0.01, rivet=False, chamfer=0.03)
    for x in (-0.085, 0.085):
        k.add(lathe('filler', [(0, 0.05), (0.022, 0.05), (0.03, 0.04), (0.03, 0)], axis='Z', segs=12, loc=(x, -0.87, ROOF + 0.005)), 'paint')
    T.louvre_grille(k, (0, -1.655, ROOF + 0.01), (1.3, 0.2), 4, normal=(0, 0, 1), along=(0, 1, 0), tilt=35)

    # Rear: transverse silencer with its exhaust pipe, smoke-candle rack, tail lamp, tow shackles
    ry = -2.25
    muffler(k, (0.17, ry - 0.115, 0.67), 0.84, 0.105)
    smoke_rack(k, (-0.47, ry + 0.005, 0.71))
    a, b = V(LOW[-1]), V(LOW[0])   # lower rear chamfer
    e = (b - a).normalized()
    nrm = V((0, -abs(e.y), -abs(e.x)))   # outward: back and down
    for x in (-0.55, 0.55):
        q = a.lerp(b, 0.45)
        tow_shackle(k, (x, q.x, q.y), nrm, (0, nrm.z, -nrm.y))
        tow_shackle(k, (x, 2.205, 0.44), (0, 0.72, -0.69), (0, 0.69, 0.72))
    # rear cross on the upper rear plate
    rcf = Frame(rsf.p(0, rsl * 0.52), (1, 0, 0), -rsf.v)
    k.decals.append(_cross(k, rcf, 0, 0, 0.34, 0.085))
    k.add(_cross(k, rcf, 0, 0, 0.34, 0.085, uv=False), 'decal_cross', lod=1)

    # Final drive housings (sprocket hubs) and idler brackets with the track adjusters
    for s in (-1, 1):
        x0, x1 = HX, TX - 0.075
        k.add(cyl('final_drive', 0.135, x1 - x0, (s * (x0 + x1) / 2, SPR[0], SPR[1]), axis='X', segs=16), 'paint')
        xf = TX - 0.13
        k.add(cyl('final_drive_flange', 0.165, 0.025, (s * xf, SPR[0], SPR[1]), axis='X', segs=16), 'paint')
        for q in range(10):
            a = math.tau * q / 10
            R.add((s * (xf + 0.0125), SPR[0] + 0.148 * math.cos(a), SPR[1] + 0.148 * math.sin(a)), (s, 0, 0))
        k.add(cyl('idler_axle', 0.05, TX - 0.09 - HX, (s * (HX + (TX - 0.09 - HX) / 2), IDL[0], IDL[1]), axis='X', segs=12), 'paint')
        k.add(box('idler_bracket', (0.05, 0.36, 0.17), (s * (HX + 0.025), IDL[0] + 0.08, IDL[1] - 0.02), bev=0.01), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.07), -2.22, 0.66), (s * (HX + 0.07), IDL[0] - 0.02, IDL[1] + 0.03), 0.022), 'steel')
        k.add(box('adjuster_block', (0.07, 0.06, 0.08), (s * (HX + 0.06), -2.215, 0.66), bev=0.006), 'paint')
        k.add(cyl('final_drive_l', 0.135, x1 - x0, (s * (x0 + x1) / 2, SPR[0], SPR[1]), axis='X', segs=8), 'paint', lod=1)


def _cross(k, f, a, b, size, arm, uv=True):
    if 'decal_cross' not in k.mats:
        k.mats['decal_cross'] = cross_material()
    ob = cross_mesh('decal_cross', f, a, b, size, arm, uv=uv)
    W.assign(ob, k.mats['decal_cross'])
    return ob


def muffler(k, c, length, r):
    """Transverse silencer on brackets across the lower rear plate, the exhaust pipe coming out of the plate."""
    c = V(c)
    hl = length / 2
    body = T.revolve('silencer', [(-hl, 0), (-hl, r * 0.7), (-hl + 0.025, r), (hl - 0.025, r), (hl, r * 0.7), (hl, 0)],
                   segs=16, axis='X', closed=False)
    body.location = c
    k.add(body, 'dark')
    for dx in (-hl + 0.16, hl - 0.16):  # the two straps
        k.add(lathe('silencer_band', [(dx - 0.015, r), (dx - 0.015, r + 0.006), (dx + 0.015, r + 0.006), (dx + 0.015, r)], axis='X', segs=16, loc=c), 'paint')
    for dx in (-hl + 0.16, hl - 0.16):
        k.add(box('silencer_bracket', (0.035, 0.13, 0.03), c + V((dx, 0.065, -r + 0.005)), bev=0.004), 'paint')
        k.add(box('silencer_bracket_u', (0.035, 0.12, 0.03), c + V((dx, 0.06, r - 0.01)), bev=0.004), 'paint')
    # exhaust: from the rear plate into the top of the silencer, tail pipe out of its left end
    k.add(rod('exhaust_in', (c.x + 0.2, -2.24, c.z + 0.17), (c.x + 0.2, c.y + 0.02, c.z + 0.08), 0.034, segs=10), 'dark')
    k.add(rod('exhaust_out', c + V((-hl + 0.05, -0.03, -0.03)), c + V((-hl - 0.06, -0.08, -0.07)), 0.028, segs=10), 'dark')
    lo = T.revolve('silencer_l', [(-hl, r), (hl, r)], segs=8, axis='X', closed=True)
    lo.location = c
    k.add(lo, 'dark', lod=1)


def smoke_rack(k, c):
    """Smoke-candle rack (five Nebelkerzen) on the rear plate under its armoured cover."""
    c = V(c)
    k.add(box('smoke_back', (0.34, 0.02, 0.2), c + V((0, -0.01, 0)), bev=0.004), 'paint')
    for i in range(5):
        x = -0.13 + i * 0.065
        k.add(lathe('smoke_candle', [(-0.095, 0.0), (-0.095, 0.022), (-0.085, 0.027), (0.07, 0.027)], axis='Z', segs=10, loc=c + V((x, -0.055, 0))), 'paint')
    k.add(box('smoke_cover', (0.36, 0.11, 0.012), c + V((0, -0.058, 0.085)), bev=0.003), 'paint')
    k.add(box('smoke_cover_f', (0.36, 0.01, 0.07), c + V((0, -0.113, 0.055)), bev=0.002), 'paint')
    for x in (-0.175, 0.175):
        k.add(box('smoke_side', (0.01, 0.11, 0.2), c + V((x, -0.058, 0)), bev=0.002), 'paint')


def tow_shackle(k, pos, facing, up=(0, 0, 1)):
    """Forged towing lug standing out of a plate with a shackle hanging in it."""
    f = V(facing).normalized()
    u = V(up)
    u = (u - f * u.dot(f)).normalized()
    p = V(pos)
    k.add(box('tow_lug', (0.045, 0.09, 0.1), (0, 0, 0)), 'paint', xform=(p + f * 0.045, f, u))
    e = T.torus_arc('shackle', 0.042, 0.012, math.radians(-200), math.radians(20), (0, 0, 0), segs=7, tube=5)
    k.add(e, 'steel', xform=(p + f * 0.075 - u * 0.02, u.cross(f), u))


# ------------------------------------------------------------------------------------------------
def qe_spring(name, clamp, tip, x0, x1, leaves=6, leaf_t=0.0105, camber=0.03):
    """Quarter-elliptic leaf spring pack as one stepped solid between x0 and x1: the main leaf runs from the clamp
    (thick end, bolted to the hull) to the tip that bears on the crank arm; the shorter leaves are stacked on top of
    it, each 15 % shorter, so the side view shows the stepped ends. `camber` bows the pack upward."""
    c, t = V((0, clamp[0], clamp[1])), V((0, tip[0], tip[1]))
    d = t - c
    L = d.length
    d /= L
    n = V((0, -d.z, d.y))
    if n.z < 0:
        n = -n

    def at(s_, h):
        return c + d * s_ + n * (h + camber * 4 * (s_ / L) * (1 - s_ / L))
    pts = [at(L * u, 0.0) for u in (0.0, 0.25, 0.5, 0.75, 1.0)]
    for kk in range(leaves):
        e = L * (1 - 0.15 * kk)
        pts.append(at(e, (kk + 1) * leaf_t))
        if kk + 1 < leaves:
            pts.append(at(L * (1 - 0.15 * (kk + 1)), (kk + 1) * leaf_t))
    pts.append(at(0.0, leaves * leaf_t))
    return prism(name, [(p.y, p.z) for p in pts], x0, x1, 'X')


def suspension(k, rollers):
    """Per road wheel: a crank arm pivoting on a hull bracket ahead of the wheel, and a quarter-elliptic leaf spring
    bolted to the hull behind and above the wheel, sloping down so that its tip bears on a roller on the arm between
    the pivot and the hub. Return-roller brackets."""
    x_spr = HX + 0.042
    x_arm = HX + 0.112
    for s in (-1, 1):
        for yw in WHEEL_Y:
            hub = V((s * x_arm, yw, Z_W))
            piv = V((s * x_arm, yw + 0.25, Z_W + 0.1))
            # hull bracket and pivot boss
            k.add(box('arm_bracket', (x_arm - HX + 0.03, 0.12, 0.14), (s * (HX + (x_arm - HX) / 2), piv.y, piv.z)), 'paint')
            k.add(cyl('arm_pivot', 0.05, 0.075, piv, axis='X', segs=8), 'paint')
            # crank arm and hub boss reaching the wheel
            d = hub - piv
            k.add(box('crank', (0.045, d.length + 0.04, 0.06), (0, 0, 0)), 'paint', xform=((piv + hub) / 2, d.normalized(), V((1, 0, 0)).cross(d.normalized())))
            b0, b1 = x_arm - 0.015, TX - 0.085
            k.add(cyl('hub_boss', 0.058, b1 - b0, (s * (b0 + b1) / 2, yw, Z_W), axis='X', segs=8), 'paint')
            # spring roller on the arm, the spring bearing on it, its clamp bracket on the hull behind the wheel
            rp = piv.lerp(hub, 0.3)
            k.add(cyl('spring_roller', 0.026, x_arm - x_spr + 0.04, (s * (x_spr + x_arm) / 2, rp.y, rp.z), axis='X', segs=8), 'steel')
            tip = (rp.y, rp.z + 0.026)
            clamp = (yw - 0.27, 0.565)
            k.add(qe_spring('spring', clamp, tip, s * (x_spr - 0.03), s * (x_spr + 0.03)), 'paint')
            k.add(box('spring_clamp', (x_spr - HX + 0.05, 0.12, 0.1), (s * (HX + (x_spr - HX) / 2 + 0.01), clamp[0] + 0.035, clamp[1] + 0.04)), 'paint')
            k.add(box('spring_strap', (0.072, 0.03, 0.085), (s * x_spr, clamp[0] + 0.075, clamp[1] + 0.035)), 'paint')
        for (y, z, r) in rollers:
            x_in = TX - 0.035 - 0.042
            k.add(box('roller_arm', (x_in - HX, 0.07, 0.08), (s * (HX + (x_in - HX) / 2), y, z)), 'paint')


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Track guards (with the front and rear slopes over the sprocket and idler; ahead of and behind the
    superstructure they cover the whole track width), headlights, tools."""
    gz = FLOOR + 0.006
    top = [(-2.40, 0.79), (-2.25, gz), (2.08, gz), (2.385, 0.765)]
    front = [(SUP[0][0] - 0.01, gz), (2.08, gz), (2.385, 0.765)]
    rear = [(-2.40, 0.79), (-2.25, gz), (SUP[-1][0] + 0.01, gz)]
    for s in (-1, 1):
        x0, x1 = (SX - 0.01, FX) if s > 0 else (-FX, -SX + 0.01)
        for nm, pr, a, b in (('guard', top, x0, x1), ('guard_f', front, s * HX, s * (SX - 0.005)), ('guard_r', rear, s * HX, s * (SX - 0.005))):
            prof = pr + [(y, z - 0.007) for y, z in reversed(pr)]
            lo_, hi_ = min(a, b), max(a, b)
            k.add(prism(nm, prof, lo_, hi_, 'X', bev=0.002), 'paint')
            k.add(prism(nm + '_l', prof, lo_, hi_, 'X'), 'paint', lod=1)
        lip = top + [(y, z - 0.035) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.006) if s > 0 else (-FX - 0.006, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        for y in (-1.5, -0.3, 0.9):
            k.add(box('guard_bracket', (0.12, 0.02, 0.06), (s * (SX + 0.06), y, gz - 0.04)), 'paint')
        # Bosch headlight on each front guard ahead of the front plate
        T.headlight(k, (s * 0.99, 1.95, gz + 0.13), r=0.08, depth=0.13)
    # Left guard: shovel (blade back), crowbar, the jack and its wooden block at the rear, horn by the headlight
    shovel(k, (-1.01, 1.58, gz + 0.022), (0, -1, 0))
    T.tool_crowbar(k, (-1.065, 0.30, gz + 0.02), along=(0, -1, 0), length=1.1)
    T.tool_jack(k, (-1.02, -1.98, gz), along=(0, 1, 0))
    k.add(box('jack_block', (0.14, 0.24, 0.07), (-1.02, -1.3, gz + 0.035), bev=0.006), 'wood')
    for dy in (-0.08, 0.08):
        k.add(box('jack_strap', (0.15, 0.02, 0.075), (-1.02, -1.3 + dy, gz + 0.037)), 'paint')
    k.add(lathe('horn', [(0, 0), (0, 0.028), (0.06, 0.028), (0.1, 0.05), (0.11, 0.055), (0.11, 0.048), (0.075, 0.018), (0.075, 0)], axis='Y', segs=12, loc=(-0.79, 1.86, gz + 0.075)), 'paint')
    k.add(rod('horn_stem', (-0.79, 1.88, gz), (-0.79, 1.88, gz + 0.05), 0.012, segs=6), 'paint')
    # Right guard: axe forward, fire extinguisher, wire cutters; tail lamp on the left rear guard
    T.tool_axe(k, (1.07, 0.75, gz + 0.02), along=(0, 1, 0), flip=True)
    extinguisher(k, (1.02, -0.35, gz + 0.065))
    wire_cutter(k, (1.03, -1.25, gz + 0.015))
    k.add(cyl('tail_lamp', 0.04, 0.06, (-0.80, -2.27, gz + 0.06), axis='Y', segs=12, bev=0.004), 'paint')
    k.add(cyl('tail_lens', 0.03, 0.01, (-0.80, -2.303, gz + 0.06), axis='Y', segs=12), 'glass')
    k.add(box('tail_lamp_foot', (0.04, 0.04, 0.06), (-0.80, -2.27, gz + 0.005)), 'paint')


def shovel(k, base, along):
    """German Spaten lying on the guard: T-grip, wooden haft, 18 cm blade, two clamps."""
    b, a, z = V(base), V(along).normalized(), V((0, 0, 1))
    side = a.cross(z)
    k.add(rod('shovel_handle', b, b + a * 0.74, 0.017, segs=8), 'wood')
    k.add(rod('shovel_grip', b - side * 0.055, b + side * 0.055, 0.014, segs=6), 'wood')
    s = b + a * 0.74
    k.add(rod('shovel_socket', s - a * 0.05, s + a * 0.04, 0.021, segs=8), 'steel')
    blade = T.plate('shovel_blade', [(-0.085, 0), (0.085, 0), (0.09, 0.2), (0.055, 0.27), (0, 0.285), (-0.055, 0.27), (-0.09, 0.2)],
                    s + a * 0.03 - z * 0.012, side, a, 0.004)
    k.add(blade, 'steel')
    for t in (0.18, 0.6):
        T.clamp(k, b + a * t, a, z, 0.05)


def extinguisher(k, c):
    """Fire extinguisher lying in two clamp brackets."""
    c = V(c)
    k.add(T.revolve('extinguisher', [(-0.22, 0), (-0.22, 0.045), (-0.205, 0.058), (0.2, 0.058), (0.22, 0.045), (0.24, 0.02), (0.27, 0.02), (0.27, 0)],
                  segs=12, axis='Y', closed=False), 'paint', xform=(c, V((0, 1, 0)), V((0, 0, 1))))
    k.add(box('ext_valve', (0.03, 0.05, 0.04), c + V((0, 0.28, 0.0)), bev=0.004), 'brass')
    for dy in (-0.12, 0.12):
        T.clamp(k, c + V((0, dy, -0.065)), (0, 1, 0), (0, 0, 1), 0.12)


def wire_cutter(k, c):
    """Wire cutters lying flat: two handles and the jaws."""
    c = V(c)
    for dx in (-0.018, 0.018):
        k.add(rod('cutter_handle', c + V((dx * 0.4, -0.25, 0)), c + V((dx, 0.12, 0)), 0.011, segs=6), 'steel')
    k.add(box('cutter_jaw', (0.05, 0.12, 0.022), c + V((0, 0.18, 0)), bev=0.006), 'steel')
    T.clamp(k, c + V((0, -0.1, -0.01)), (0, 1, 0), (0, 0, 1), 0.04)


def antenna(k):
    """FuG 5 rod antenna: insulated base on the right of the superstructure, the 2 m mast lowered back into its
    wooden trough (raised, it would make the tank too tall for the hit box)."""
    base = V((SX + 0.05, -0.62, 1.22))
    k.add(box('ant_bracket', (0.06, 0.12, 0.1), (SX + 0.03, base.y, base.z - 0.03), bev=0.006), 'paint')
    k.add(cyl('ant_base', 0.04, 0.07, base + V((0.01, 0, 0.0)), axis='Y', segs=10, bev=0.004), 'paint')
    k.add(cyl('ant_insul', 0.022, 0.06, base + V((0.01, -0.06, -0.003)), axis='Y', segs=8), 'dark')
    m0 = base + V((0.01, -0.09, -0.004))
    tip = V((SX + 0.06, -2.28, 1.012))
    k.add(rod('ant_mast', m0, tip, 0.006, segs=5), 'steel')
    yt = -2.08
    zt = m0.z + (tip.z - m0.z) * (yt - m0.y) / (tip.y - m0.y)   # mast height over the trough
    k.add(box('ant_trough', (0.055, 0.34, 0.035), (SX + 0.045, yt, zt - 0.006 - 0.0175 + 0.004), bev=0.004), 'wood')
    k.add(box('ant_trough_arm', (0.05, 0.03, 0.1), (SX + 0.03, yt + 0.08, zt - 0.06)), 'paint')


# ------------------------------------------------------------------------------------------------
def turret_rings():
    """Horizontal sections of the turret (local to the ring centre): narrow front plate behind the mantlet,
    large angled cheeks, sloped side walls and a faceted rear."""
    def ring(z, fw, fy, sx, cy, ry, r1x, r1y, r2x, r2y):
        pts = [(fw, fy), (-fw, fy), (-sx, cy), (-sx, ry), (-r1x, r1y), (-r2x, r2y), (r2x, r2y), (r1x, r1y), (sx, ry), (sx, cy)]
        return [(x, y, z) for x, y in pts]
    return [
        ring(0.012, 0.305, 0.605, 0.63, 0.30, -0.40, 0.53, -0.61, 0.25, -0.735),
        ring(0.50, 0.285, 0.585, 0.505, 0.285, -0.355, 0.43, -0.53, 0.205, -0.64),
    ]


def wall_frame(r0, r1, i, j, t=0.5):
    """Frame on turret wall i -> j at fraction t along it: u along the wall (outward normal), v up the wall."""
    a, b = V(r0[i]), V(r0[j])
    a1, b1 = V(r1[i]), V(r1[j])
    o = a.lerp(b, t)
    up = a1.lerp(b1, t) - o
    u = (b - a).normalized()
    f = Frame(TUR + o, u, up)
    if f.n.dot(V((o.x, o.y, 0))) < 0:
        f = Frame(TUR + o, -u, up)
    return f, up.length


def turret(k):
    RT = k.rivets_turret
    rings = turret_rings()
    world = [[TUR + V(p) for p in r] for r in rings]
    k.add(loft_rings('turret_shell', world, bev=0.01), 'paint', group='turret')
    k.add(loft_rings('turret_shell_l', world), 'paint', group='turret', lod=1)
    top = [(x, y) for x, y, _ in rings[-1]]
    roof = T.offset_poly(top, 0.004)
    ztop = rings[-1][0][2]
    rf = Frame(TUR + V((0, 0, ztop)), (1, 0, 0), (0, 1, 0))
    k.add(rf.plate('turret_roof', roof, 0.016, h=0.01, bev=0.003), 'paint', group='turret')
    # bolts holding the roof plate
    RT.outline(rf, roof, spacing=0.15, inset=0.028, h=0.01)
    # vision flaps in both side walls (forward), with their hinge on top
    for i, j in ((2, 3), (9, 8)):
        f, L = wall_frame(rings[0], rings[1], i, j, 0.2)
        T.vision_slit(k, f.p(0, L * 0.48), f.u, f.v, 0.15, 0.03, frame=0.03, group='turret')
        k.add(rod('vp_hinge', f.p(-0.08, L * 0.48 + 0.065, 0.045), f.p(0.08, L * 0.48 + 0.065, 0.045), 0.011), 'paint', group='turret')
    # white crosses on both sides and the rear
    for i, j in ((2, 3), (9, 8)):
        f, L = wall_frame(rings[0], rings[1], i, j, 0.68)
        k.add(_cross(k, f, 0, L * 0.47, 0.30, 0.075, uv=False), 'decal_cross', group='turret', lod=2)
    f, L = wall_frame(rings[0], rings[1], 5, 6, 0.5)
    k.add(_cross(k, f, 0, L * 0.5, 0.26, 0.065, uv=False), 'decal_cross', group='turret', lod=2)
    # roof: hatch at the rear hinged at its front edge, the two commander's periscopes ahead of it, signal
    # flag port, ventilator, lifting hooks
    hz = 0.01
    T.hatch(k, rf, 0, -0.27, 0.52, 0.44, hinge_side='top', lift=hz, group='turret', chamfer=0.06)
    for x in (-0.17, 0.17):
        periscope(k, rf.p(x, 0.17, hz))
    k.add(lathe('signal_port', [(0, 0.05), (0.02, 0.05), (0.026, 0.044), (0.026, 0)], axis='Z', segs=12, loc=rf.p(0.0, 0.36, hz - 0.004)), 'paint', group='turret')
    for x, y in ((-0.4, 0.2), (0.4, 0.2), (-0.36, -0.42), (0.36, -0.42)):
        T.lifting_eye(k, rf.p(x, y, hz), group='turret')


def periscope(k, base):
    """Commander's roof periscope: armoured head on a round base, window forward, rain lip."""
    b = V(base)
    k.add(lathe('peri_base', [(0, 0.065), (0.02, 0.065), (0.026, 0.058), (0.026, 0)], axis='Z', segs=12, loc=b), 'paint', group='turret')
    k.add(box('peri_head', (0.085, 0.1, 0.075), b + V((0, 0.0, 0.06)), bev=0.01), 'paint', group='turret')
    k.add(box('peri_win', (0.062, 0.006, 0.03), b + V((0, 0.0505, 0.062)), bev=0), 'glass', group='turret')
    k.add(box('peri_lip', (0.09, 0.03, 0.008), b + V((0, 0.06, 0.092)), bev=0.002), 'paint', group='turret')


def gun(k):
    """External box mantlet (flat front face, rounded top and bottom edges) carrying the 2 cm KwK 30 L/55 on the
    left, the coaxial MG 34 on the right and the TZF 4 sight aperture between them."""
    G = k.gun_origin
    # back: deep enough that at full elevation (+20) and depression (-9) the mantlet's rear edges stay inside the
    # turret front plate (a 7 cm deep box opened a 3-5 cm gap against the plate when the gun was laid)
    fy, hz, rc, back = 0.165, 0.165, 0.065, -0.165   # front face, half height, corner radius, back (inside the turret)
    prof = [(back, -hz), (fy - rc, -hz)]
    prof += [(fy - rc + rc * math.cos(math.radians(a)), -hz + rc + rc * math.sin(math.radians(a))) for a in (-60, -30)]
    prof += [(fy, -hz + rc), (fy, hz - rc)]
    prof += [(fy - rc + rc * math.cos(math.radians(a)), hz - rc + rc * math.sin(math.radians(a))) for a in (30, 60)]
    prof += [(fy - rc, hz), (back, hz)]
    hw = 0.27
    k.add(prism('mantlet', [(G.y + y, G.z + z) for y, z in prof], G.x - hw, G.x + hw, 'X', bev=0.008), 'paint', group='mantlet')
    for x in (-0.225, 0.225):
        for z in (-0.075, 0.075):
            k.rivets_gun.add(G + V((x, fy + 0.001, z)), (0, 1, 0))
    gx = GUN_X   # KwK 30 bore axis left of the trunnion centre
    L = SPEC['barrelLength']
    g = G + V((gx, 0, 0))
    # gun: collar on the mantlet face, the barrel jacket, the thin L/55 tube, the muzzle piece, bore
    k.add(lathe('gun_collar', [(fy - 0.01, 0.066), (fy + 0.022, 0.066), (fy + 0.03, 0.056), (fy + 0.03, 0.0)], axis='Y', segs=16, loc=g), 'paint', group='mantlet')
    prof = [(0.05, 0), (0.05, 0.046), (0.50, 0.046), (0.515, 0.04), (0.53, 0.026), (0.56, 0.023), (L - 0.11, 0.021), (L - 0.105, 0.027),
            (L - 0.01, 0.027), (L, 0.024), (L, 0.0105), (L - 0.06, 0.0105), (L - 0.06, 0)]
    k.add(lathe('barrel', prof, axis='Y', segs=14, loc=g), 'paint', group='barrel')
    k.add(cyl('bore', 0.0106, 0.004, g + V((0, L - 0.058, 0)), axis='Y', segs=10), 'dark', group='barrel')
    k.add(lathe('barrel_l', [(0.15, 0.046), (0.5, 0.046), (0.53, 0.024), (L, 0.024)], axis='Y', segs=6, loc=g, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (2 * hw, fy - back, 2 * hz), G + V((0, (fy + back) / 2, 0))), 'paint', group='barrel', lod=1)
    # TZF 4 sight aperture
    sx, sz = 0.065, 0.05
    k.add(lathe('sight_collar', [(fy - 0.01, 0.03), (fy + 0.014, 0.03), (fy + 0.018, 0.024), (fy + 0.018, 0.0)], axis='Y', segs=12, loc=G + V((sx, 0, sz))), 'paint', group='mantlet')
    k.add(cyl('sight_glass', 0.017, 0.006, G + V((sx, fy + 0.016, sz)), axis='Y', segs=10), 'glass', group='mantlet')
    # MG 34: armoured collar, barrel jacket, muzzle
    m = G + V((0.175, 0, -0.02))
    k.add(lathe('mg_collar', [(fy - 0.02, 0), (fy - 0.02, 0.05), (fy + 0.01, 0.05), (fy + 0.03, 0.034), (fy + 0.03, 0)], axis='Y', segs=12, loc=m), 'paint', group='mantlet')
    k.add(lathe('mg_jacket', [(fy + 0.02, 0.0185), (fy + 0.2, 0.0185), (fy + 0.21, 0.013), (fy + 0.21, 0)], axis='Y', segs=10, loc=m), 'dark', group='mantlet')
    k.add(lathe('mg_muzzle', [(fy + 0.21, 0.008), (fy + 0.24, 0.009), (fy + 0.25, 0.011), (fy + 0.25, 0.005), (fy + 0.23, 0.005), (fy + 0.23, 0)], axis='Y', segs=8, loc=m), 'dark', group='mantlet')
    k.mg_muzzle = m + V((0, fy + 0.25, 0))
    k.muzzle = g + V((0, L, 0))


# ------------------------------------------------------------------------------------------------
def pz2_wheel(k, side, r, w, gap, tyre, segs):
    """Pz II road wheel pair: solid rubber tyres on pressed-steel dished discs; the outer disc has the raised hub
    flange with eight wheel nuts and the domed hub cap. Built at the origin, axle along X, outer side +X (the
    left side is mirrored). Faces hidden between the two discs are left out."""
    a, b = gap / 2, gap / 2 + w
    rr = r - tyre
    parts = []
    for sgn in (1, -1):
        ty = T.revolve('tyre', [(a, rr), (a + 0.01, r), (b - 0.01, r), (b, rr)], segs=segs, axis='X', closed=False)
        W.assign(ty, k.mats['rubber'])
        if sgn > 0:
            prof = [(b, rr), (b - 0.003, rr - 0.012), (b - 0.026, rr - 0.04), (b - 0.026, 0.125), (b - 0.006, 0.11),
                    (b - 0.006, 0.062), (b + 0.024, 0.05), (b + 0.036, 0.024), (b + 0.038, 0)]
        else:
            prof = [(b, rr), (b - 0.003, rr - 0.012), (b - 0.02, rr - 0.035), (b - 0.02, 0)]  # starts at the tyre's edge
        disc = T.revolve('disc', prof, segs=segs, axis='X', closed=False)
        W.assign(disc, k.mats['paint'])
        # flat back of the wheel on the guide-horn side: closes the tyre's hollow seen between the twin wheels
        back = T.revolve('disc_back', [(a + 0.002, 0), (a + 0.002, rr + 0.004)], segs=segs, axis='X', closed=False)
        W.assign(back, k.mats['paint'])
        grp = [ty, disc, back]
        if sgn > 0:
            nuts = T.Rivets(r=0.012, h=0.011, kind='bolt')
            for q in range(8):
                ang = math.tau * (q + 0.5) / 8
                nuts.add((b - 0.006, 0.086 * math.cos(ang), 0.086 * math.sin(ang)), (1, 0, 0))
            nb = nuts.build('wheel_nuts')
            W.assign(nb, k.mats['paint'])
            grp.append(nb)
        else:
            for o in grp:
                o.scale.x = -1
                W.select_only(o)
                bpy.ops.object.transform_apply(scale=True)
        parts += grp
    return _finish_spinner(f'pz2_wheel_{side}', parts, side)


def pz2_roller(k, side, r, w, gap, tyre, segs=12):
    """Return roller pair: rubber tyres on small discs with a hub cap on the outer one."""
    a, b = gap / 2, gap / 2 + w
    rr = r - tyre
    parts = []
    for sgn in (1, -1):
        ty = T.revolve('rtyre', [(a, rr), (a + 0.006, r), (b - 0.006, r), (b, rr)], segs=segs, axis='X', closed=False)
        W.assign(ty, k.mats['rubber'])
        prof = [(b, rr), (b - 0.002, rr - 0.008), (b - 0.012, rr * 0.55)]
        if sgn > 0:
            prof += [(b + 0.012, rr * 0.4), (b + 0.022, 0)]
        else:
            prof += [(b - 0.012, 0)]
        disc = T.revolve('rdisc', prof, segs=segs, axis='X', closed=False)
        W.assign(disc, k.mats['paint'])
        back = T.revolve('rdisc_back', [(a + 0.002, 0), (a + 0.002, rr + 0.003)], segs=segs, axis='X', closed=False)
        W.assign(back, k.mats['paint'])
        if sgn < 0:
            for o in (ty, disc, back):
                o.scale.x = -1
                W.select_only(o)
                bpy.ops.object.transform_apply(scale=True)
        parts += [ty, disc, back]
    return _finish_spinner(f'pz2_roller_{side}', parts, side)


def pz2_idler(k, side, r, w, gap, segs=24):
    """Rear idler: twin pressed-steel dished discs with plain steel rims (no rubber), the outer disc with the hub
    flange, six bolts and the domed cap (the same pressing as the road-wheel discs)."""
    a, b = gap / 2, gap / 2 + w
    rr = r - 0.03
    parts = []
    for sgn in (1, -1):
        rim = T.revolve('irim', [(a, rr), (a + 0.006, r), (b - 0.006, r), (b, rr)], segs=segs, axis='X', closed=False)
        W.assign(rim, k.mats['steel'])
        if sgn > 0:
            prof = [(b, rr), (b - 0.004, rr - 0.014), (b - 0.026, rr - 0.045), (b - 0.026, 0.115), (b - 0.006, 0.1),
                    (b - 0.006, 0.058), (b + 0.022, 0.046), (b + 0.033, 0.022), (b + 0.035, 0)]
        else:
            prof = [(b, rr), (b - 0.004, rr - 0.014), (b - 0.02, rr - 0.04), (b - 0.02, 0)]
        disc = T.revolve('idisc', prof, segs=segs, axis='X', closed=False)
        W.assign(disc, k.mats['paint'])
        back = T.revolve('idisc_back', [(a + 0.002, 0), (a + 0.002, rr + 0.004)], segs=segs, axis='X', closed=False)
        W.assign(back, k.mats['paint'])
        grp = [rim, disc, back]
        if sgn > 0:
            nuts = T.Rivets(r=0.012, h=0.011, kind='bolt')
            for q in range(6):
                ang = math.tau * (q + 0.5) / 6
                nuts.add((b - 0.006, 0.08 * math.cos(ang), 0.08 * math.sin(ang)), (1, 0, 0))
            nb = nuts.build('idler_nuts')
            W.assign(nb, k.mats['paint'])
            grp.append(nb)
        else:
            for o in grp:
                o.scale.x = -1
                W.select_only(o)
                bpy.ops.object.transform_apply(scale=True)
        parts += grp
    return _finish_spinner(f'pz2_idler_{side}', parts, side)


def pz2_sprocket(k, side, rp, teeth, w, gap):
    """Drive sprocket: the kit's twin toothed rings on a hub whose outer face is a flat flange carrying eight hub
    bolts square to it, with the domed final-drive cap in the middle (the kit hub set its bolts half sunk into a
    cone)."""
    parts = []
    for s in (-1, 1):
        ring = T.sprocket_ring(f'pspr{side}{s}', rp, teeth, w, gap / 2 if s > 0 else -gap / 2 - w, caps=(True, True))
        W.assign(ring, k.mats['paint'])
        parts.append(ring)
    o = gap / 2 + w
    hub = T.revolve('pspr_hub', [(-o, 0), (-o, rp - 0.07), (o, rp - 0.07), (o + 0.012, rp - 0.09), (o + 0.02, 0.17),
                                 (o + 0.02, 0.088), (o + 0.034, 0.082), (o + 0.054, 0.062), (o + 0.067, 0.032), (o + 0.07, 0)],
                   segs=20, axis='X', closed=False)
    W.assign(hub, k.mats['paint'])
    parts.append(hub)
    bolts = T.Rivets(r=0.013, h=0.014, kind='bolt')
    for q in range(8):
        ang = math.tau * (q + 0.5) / 8
        bolts.add((o + 0.02, 0.128 * math.cos(ang), 0.128 * math.sin(ang)), (1, 0, 0))
    bo = bolts.build('pspr_bolts')
    W.assign(bo, k.mats['paint'])
    parts.append(bo)
    return _finish_spinner(f'pz2_sprocket_{side}', parts, side)


def _finish_spinner(name, parts, side):
    if side == 'L':
        for o in parts:
            o.scale.x = -1
            W.select_only(o)
            bpy.ops.object.transform_apply(scale=True)
    ob = W.join(name, parts)
    W.shade_smooth(ob, 40)
    return ob


def lod1_wheels(k, g):
    """The kit's LOD1 road wheels are plain rubber cylinders; give them the painted disc and the rubber rim."""
    w = g['wheel_w'] + g['wheel_gap'] / 2
    rr = RW - g['wheel_tyre']
    for ob in [o for o in k.lod_parts['hull'] if o.name.startswith('lw')]:
        loc = ob.location.copy()
        k.lod_parts['hull'].remove(ob)
        bpy.data.objects.remove(ob)
        tyre = T.revolve('lw_tyre', [(-w, rr), (-w, RW), (w, RW), (w, rr)], segs=12, axis='X', closed=False)
        disc = T.revolve('lw_disc', [(-w + 0.004, 0), (-w + 0.004, rr + 0.002), (w - 0.004, rr + 0.002), (w + 0.03, 0.06), (w + 0.03, 0)], segs=12, axis='X', closed=False)
        for o, m in ((tyre, 'rubber'), (disc, 'paint')):
            o.location = loc
            k.add(o, m, lod=1)


def replace_wheels(k, g):
    """Swap the kit's generic wheel and roller meshes for the Pz II ones (all wheels of a side keep sharing one mesh,
    so the game still instances them), and the idler and sprocket for the Pz II pressings."""
    for side in ('L', 'R'):
        for prefix, new in (('wheel', pz2_wheel(k, side, RW, g['wheel_w'], g['wheel_gap'], g['wheel_tyre'], g['wheel_segs'])),
                            ('roller', pz2_roller(k, side, g['rollers'][0][2], g['roller_w'], g['roller_gap'], g['roller_tyre'])),
                            ('idler', pz2_idler(k, side, IDL[2], g['idler_w'], g['idler_gap'])),
                            ('sprocket', pz2_sprocket(k, side, SPR[2], SPR[3], g['sprocket_w'], g['sprocket_gap']))):
            for ob in k.spinners:
                if ob.name == f'{prefix}_{side}' or ob.name.startswith(f'{prefix}_{side}_'):
                    ob.data = new.data
            bpy.data.objects.remove(new)


def link_bm(bm, m, p, width, thick, horn=(0.04, 0.06), grouser=0.012):
    """One Kgs 67 link (300 mm, 90 mm pitch): shoe with rounded hinge ends and a transverse cleat on the ground
    side, single centre guide horn inside (the road wheels run either side of it)."""
    t = thick / 2
    prof = [(-0.5 * p, 0.0), (-0.44 * p, t), (0.44 * p, t), (0.5 * p, 0.0), (0.2 * p, -t - grouser), (-0.2 * p, -t - grouser)]
    hw = width / 2
    r0 = [bm.verts.new(m @ V((-hw, y, z))) for y, z in prof]
    r1 = [bm.verts.new(m @ V((hw, y, z))) for y, z in prof]
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)
    n = len(prof)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    hwid, hh = horn
    hp = [(-0.3 * p, t - 0.002), (0.3 * p, t - 0.002), (0.13 * p, t + hh), (-0.13 * p, t + hh)]
    a = [bm.verts.new(m @ V((-hwid / 2, y, z))) for y, z in hp]
    b = [bm.verts.new(m @ V((hwid / 2, y, z))) for y, z in hp]
    bm.faces.new(list(reversed(a)))
    bm.faces.new(b)
    for i in (1, 2, 3):
        j = (i + 1) % 4
        bm.faces.new((a[i], a[j], b[j], b[i]))


def replace_tracks(k, g):
    """Rebuild the link template with the lighter Kgs 67 link; the path, pitch and link count the game animates
    with stay as the kit exported them."""
    from mathutils import Matrix
    mats, pitch = T.link_frames(k.track_path, 0.0, g['pitch'])

    def mesh(name, xforms):
        bm = bmesh.new()
        for m in xforms:
            link_bm(bm, m, pitch, g['track_w'], g['thick'], g['horn'], g['grouser'])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(k.mats['steel'])
        for poly in me.polygons:
            poly.use_smooth = False
        return me
    k.track_link.data = mesh('track_link', [Matrix.Identity(4)])  # track_L / track_R are data-only empties


# ------------------------------------------------------------------------------------------------
def preview(glb, outdir, views=None, camo=False, res=(1200, 800)):
    """Preview renders like tank_lib.render_previews, but the importer's vertex-colour attribute keeps its name
    (the kit renames it, which leaves the imported decal/steel/rubber materials reading nothing and rendering
    black), the paint stays the plain Panzergrau unless camo=True, and there are extra close-ups for this tank."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    scn = bpy.context.scene
    for o in list(scn.objects):
        if o.name.endswith('_lod1') or o.name == 'track_link':
            o.hide_render = True
    if camo:
        cm = T.camo_material()
        for n in cm.node_tree.nodes:
            if n.type == 'ATTRIBUTE':
                n.attribute_name = 'Color'
        for o in scn.objects:
            if o.type == 'MESH':
                if not len(o.data.color_attributes):
                    a = o.data.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='POINT')
                    for d in a.data:
                        d.color = (1, 1, 1, 1)
                for i, sl in enumerate(o.material_slots):
                    if sl.material and sl.material.name.startswith('paint'):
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
        scn.eevee.taa_render_samples = 32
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
    allv = {
        'front': ((0, 14, 1.05), (0, 0, 1.05), 2.7),
        'back': ((0, -14, 1.05), (0, 0, 1.05), 2.7),
        'left': ((-14, 0, 1.0), (0, 0, 1.0), 5.3),
        'right': ((14, 0, 1.0), (0, 0, 1.0), 5.3),
        'top': ((0, 0, 16), (0, 0.001, 0), 5.4),
        'q_front': ((5.4, 6.4, 3.0), (0, 0.1, 0.85), None),
        'q_front_l': ((-5.6, 5.8, 2.2), (0, 0.2, 0.8), None),
        'q_rear': ((-5.6, -6.2, 3.2), (0, -0.2, 0.85), None),
        'gear': ((3.4, 0.4, 0.55), (1.0, 0.0, 0.42), None),
        'sprocket': ((2.6, 3.4, 0.8), (1.0, 1.8, 0.5), None),
        'turret': ((1.9, 3.1, 2.6), (0, 0.35, 1.65), None),
        'deck': ((-1.7, -3.9, 3.0), (0, -1.3, 1.35), None),
        'low_front': ((-2.4, 4.8, 0.55), (0, 0.6, 0.85), None),
        'rear_low': ((1.4, -4.4, 0.7), (0, -2.1, 0.7), None),
    }
    os.makedirs(outdir, exist_ok=True)
    for name in (views or list(allv)):
        loc, tgt, ortho = allv[name]
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho
        cam.data.lens = 35 if name in ('gear', 'sprocket', 'rear_low') else 50
        cam.location = loc
        d = V(tgt) - V(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.resolution_x, scn.render.resolution_y = res
        scn.render.filepath = os.path.join(outdir, f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scn.render.filepath)


# ------------------------------------------------------------------------------------------------
def build():
    k = T.Kit('pz2c', SPEC, paint=0x4b4f4d)
    k.turret_origin = TUR.copy()
    k.gun_origin = TUR + V((0, 0.665, 0.255))
    t = TRK_T
    wheels = [(y, Z_W, RW) for y in WHEEL_Y]
    # return rollers sit just above the straight line between the sprocket and idler tops
    ztop_s, ztop_i = SPR[1] + SPR[2], IDL[1] + IDL[2] + t / 2
    rollers = []
    rr = 0.095
    for y in (1.10, 0.36, -0.36, -1.10):
        zl = ztop_i + (ztop_s - ztop_i) * (y - IDL[0]) / (SPR[0] - IDL[0])
        rollers.append((y, zl + 0.005 - rr - t / 2, rr))
    hull(k)
    suspension(k, rollers)
    guards(k)
    antenna(k)
    turret(k)
    gun(k)
    g = dict(track_x=TX, track_w=0.30, pitch=0.09, thick=t, horn=(0.04, 0.06), grouser=GROUSER,
             wheels=wheels, wheel_w=0.09, wheel_gap=0.06, wheel_tyre=0.036, wheel_segs=24,
             sprocket=SPR, sprocket_w=0.035, sprocket_gap=0.07, idler=IDL, idler_w=0.05, idler_gap=0.07,
             rollers=rollers, roller_w=0.042, roller_gap=0.07, roller_tyre=0.02, sag=0.01)
    k.running_gear(g)
    replace_wheels(k, g)
    replace_tracks(k, g)
    lod1_wheels(k, g)
    path = k.finish(lod1_ratio=1.0)
    return barrel_on_bore(path)


def barrel_on_bore(path):
    """The KwK 30 sits 7.5 cm left of the trunnion centre (the MG on the right). The kit puts the barrel's origin on
    the trunnion, so the game, which takes the barrel radius from its vertices' distance to that origin, read the
    barrel as 12 cm thick and held the gun 3-4 degrees above the true depression limit over the whole front. Move
    the origin of the barrel meshes onto the bore axis (still a child of 'gun', recoil along its own axis) and
    export again with the same settings."""
    from mathutils import Matrix
    gx = GUN_X
    for name in ('barrel', 'barrel_lod1'):
        ob = bpy.data.objects.get(name)
        if ob is None:
            continue
        ob.data.transform(Matrix.Translation((-gx, 0, 0)))
        ob.location.x += gx
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
                              export_image_format='JPEG', export_jpeg_quality=90, export_yup=True, export_vertex_color='ACTIVE')
    print('barrel origin moved onto the bore axis, re-exported', path)
    return path


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        preview(path, out, views=views, camo='--camo' in argv)
