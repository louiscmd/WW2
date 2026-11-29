"""pl_wartownia - guardhouse of the Polish Military Transit Depot (Wojskowa Skladnica Tranzytowa) at
Westerplatte, built 1933-1936, as in September 1939 (Guardhouse No. 1 is an objective of the battle).

A reinforced-concrete blockhouse disguised as an ordinary single-storey house with an attic: 0.9 m concrete
walls plastered and lime-washed cream like a residence over a grey cement plinth, a steep hipped roof of
beaver-tail tiles laid over a 0.55 m concrete ceiling, a brick chimney, a wall dormer (facjata) over the
entrance with the attic observation window, and a small gabled porch on two posts before a double door.
Small windows with deep reveals: steel shutters fold into the reveals on the inside (closed, with firing
slits, at the store). Two stepped concrete machine-gun embrasures at ground level betray the purpose
(front and right side of the MG room); a ckm wz. 30 stands at the front one.

Ground floor (floor = ground level): a hall (korytarz) from the front door to the back with the steep
stair to the attic; left the guard room (izba wartownicza) with two-tier bunks, table and benches, tiled
stove and rifle rack; right the MG room behind a steel double door, and the ammunition store behind it.
Attic: unfinished, concrete floor and knee walls, the underside of the boarded roof with rafters, the
chimney stack and the observation post in the dormer. Light battle damage: shell scars and spalled plaster
showing the concrete, bullet pocks round the openings, a few broken panes and slipped tiles.

Historical notes (from memory, not checked against plans): the Westerplatte guardhouses were concrete
blockhouses camouflaged as houses, about 11 x 9 m, with a cellar shelter, ground-floor MG positions and an
attic post; the cellar is not modelled (floor at ground level). The exact roof form, window pattern,
porch and dormer of Guardhouse No. 1 are plausible period choices, not a survey.

AI notes: the game's navigation grid is 2 m and only carves straight lanes 3 m in and out through DOOR_
points (axis chosen from the door's position in the footprint). The front door's lane runs up the hall;
the guard-room and MG-room doors sit opposite each other at y = -1.05 so their lanes form one cross lane
through both rooms, and the left window and the right embrasure lie on it: the two COVER_ points, with
the right outward direction and reachable in about 85 % of placements (offline replica of the nav grid
over 96 yaws/offsets; the misses are diagonal breaks in the carved lanes). The front window has no
COVER_: a point there gets a sideways outward direction from the game's position heuristic (it lies
near the corner) and is reachable only about half the time. The store door gets no DOOR_ point (its
lane would run along the partition, into the wall).

    blender -b --factory-startup --python tools/blender/buildings/pl_wartownia.py -- [--damaged] [--preview <dir>] [--only a,b] [--no-export]

--damaged builds pl_wartownia_damaged (same footprint, front, doors and cover points): the concrete shell after
the September 1939 shelling - two breaches through the walls with the torn reinforcement, heavy scarring,
a holed roof with battens and rafters showing, hanging gutters, broken windows, concrete and plaster debris.

Frame: origin at the ground-floor floor level in the middle of the footprint, front (door) toward -Y.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402

ID = 'pl_wartownia'
W, D, T = 11.0, 9.0, 0.9                  # footprint, concrete wall thickness
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
H1 = 2.75                                 # ground floor clear height (soffit of the concrete ceiling)
ZA = 3.3                                  # attic floor (top of the 0.55 m concrete ceiling)
ZWT = 4.0                                 # wall top at the outer face line (roof underside)
PL_TOP = 0.45                             # grey cement plinth
DADO_Z = 1.45                             # oil-painted dado (lamperia) in the rooms
PITCH = 44.0
TM = math.tan(math.radians(PITCH))
RT = 0.18                                 # roof slab thickness (normal to the slope)
VT = RT / math.cos(math.radians(PITCH))   # vertical thickness
OV = 0.5                                  # eave overhang
EX0, EX1, EY0, EY1 = X0 - OV, X1 + OV, Y0 - OV, Y1 + OV
ZE = ZWT + VT - OV * TM                   # roof surface at the eave edge
RUN = (EY1 - EY0) / 2
ZR = ZE + RUN * TM                        # ridge (roof surface)
RX0, RX1 = EX0 + RUN, EX1 - RUN           # ridge ends

# wall dormer (facjata) over the entrance: the facade rises through the eaves
DWO, DWI, DOV = 1.5, 1.2, 0.25            # half width outside / inside the cheeks, roof overhang
ZDW = 5.25                                # dormer roof underside at the cheek's outer face


def dtop(x):
    return ZDW + VT + (DWO - abs(x)) * TM


def dund(x):
    return ZDW + (DWO - abs(x)) * TM


YV0 = EY0 + (dtop(0.0) - ZE) / TM         # valley apex (dormer ridge meets the main roof)


def yval(x):
    return YV0 - abs(x)


def mund(y):
    """Underside of the main front slope at y (inside the walls)."""
    return ZWT + (y - Y0) * TM


YF = Y0 - DOV

# partitions (concrete, 0.3 m, plastered)
PLX, PRX, PMY = -1.4, 1.4, 0.75           # hall walls (x) and MG room / store wall (y)
PT = 0.3
DOOR_Y = -1.05                       # guard room and MG room doors face each other here
# steep stair (16 x 0.206 m, going 0.2 m) against the left hall wall, rising toward the front
NR, RISE, GOING = 16, ZA / 16, 0.2
ST_X0, ST_X1 = PLX + PT / 2, -0.3          # -1.25 .. -0.3
ST_FOOT = 2.6                             # first riser
ST_TOP = ST_FOOT - (NR - 1) * GOING       # -0.4 (top riser, edge of the attic floor)
HOLE = (ST_X0, ST_X1, ST_TOP, 2.35)

WALL = 'bld_plaster_cream'
PLINTH = 'bld_plaster_grey'
INNER = 'bld_interior_plaster'
DADO = 'bld_wood_paint'                   # dark green oil paint
CONC = 'bld_concrete'
TRIM = 'bld_plaster_white'
TILES = 'bld_roof_tiles'
UNDER = 'bld_wood_planks'
FASCIA = 'bld_wood_paint'
TIN = 'bld_roof_tin'
IRON = 'bld_iron'
WOOD = 'bld_door'

WIN = dict(kind='window', w=1.0, h=1.3, sill=0.85, style='cross', surround=TRIM)

# ---- battle-damaged variant (pl_wartownia_damaged: build(damaged=True)) ------------------------------
DM = None   # the B.Damage shared by roof, gutters and windows while the damaged variant is built
# Shell breaches through the 0.9 m reinforced concrete (centre along the side in building coordinates,
# height of the centre, half width, half height). Placed above the dado, clear of the openings, into the
# MG room (right) and the front of the guard room (left), where nothing stands against the wall inside.
BREACHES = {
    'right': [(-2.9, 2.02, 0.38, 0.28)],
    'left': [(-2.8, 2.0, 0.36, 0.27)],
}


def U(side, c):
    """Building coordinate along a side -> wall u (front walks +x, right +y, back -x, left -y)."""
    return {'front': c - X0, 'right': c - Y0, 'back': X1 - c, 'left': Y1 - c}[side]


SIDES = {
    'front': ((X0, Y0), (X1, Y0)),
    'right': ((X1, Y0), (X1, Y1)),
    'back': ((X1, Y1), (X0, Y1)),
    'left': ((X0, Y1), (X0, Y0)),
}


# ---- openings ------------------------------------------------------------------------------------
def openings():
    """Per side: list of dict(kind, c, w, h, sill, ...). kind 'embrasure' is the stepped MG port."""
    return {
        'front': [
            dict(WIN, c=-3.0, cover=False, glass='broken'),   # no COVER_: see AI notes
            dict(kind='door', c=0.0, w=1.3, h=2.3, sill=0.0),
            dict(kind='embrasure', c=3.1, cover=False),
        ],
        'left': [
            dict(WIN, c=DOOR_Y, cover=True),
            dict(WIN, c=1.15, cover=False),
        ],
        'back': [
            dict(WIN, c=-3.07, w=0.9, cover=False),
            dict(WIN, c=0.45, w=0.8, h=1.05, sill=1.15, style='casement2', cover=False, glass='broken'),
            dict(WIN, c=3.1, cover=False, closed=True),
        ],
        'right': [
            dict(kind='embrasure', c=DOOR_Y, cover=True),
            dict(WIN, c=2.25, cover=False, closed=True),
        ],
    }


# embrasure: outer mouth -> three steps -> throat at the inner side (heights above the floor)
EMB_MOUTH = (0.7, 0.55, 1.4)      # half width, bottom, top at the outer face
EMB_THROAT = (0.25, 0.85, 1.2)
EMB_STEPS = (0.2, 0.4, 0.6)       # depths of the steps (throat from 0.6 to the inner face)


def emb_rect(k):
    """Opening rectangle (half width, zb, zt) after step k (0 = mouth, 3 = throat)."""
    f = k / 3.0
    return tuple(a + (c - a) * f for a, c in zip(EMB_MOUTH, EMB_THROAT))


# ---- helpers ---------------------------------------------------------------------------------------
def _rect_polys(xs, zs, cells):
    """Grid cells -> merged rectangles with the vertices of their neighbours inserted (no T-junctions)."""
    rects = B.merge_rects(cells)
    polys = [[(xs[i0], zs[j0]), (xs[i1], zs[j0]), (xs[i1], zs[j1]), (xs[i0], zs[j1])] for (i0, i1, j0, j1) in rects]
    return fix_tjunctions(polys)


def _region(self, mat, F, xs, zs, cells, y, normal_y, plane='xz'):
    """Robust replacement for Building.region in this script. The kit fills the boundary loops with
    mathutils' tessellate_polygon (scanfill), which mis-fills regions where an opening notches the edge
    (a door from the floor, a window cut by a face split): it covered the notch and left holes elsewhere.
    Here the cells are merged into rectangles and each is emitted as one convex polygon."""
    for poly in _rect_polys(xs, zs, cells):
        if plane == 'xz':
            self.fpoly(mat, F, [(p[0], y, p[1]) for p in poly], (0, normal_y, 0))
        else:
            self.fpoly(mat, F, [(p[0], p[1], y) for p in poly], (0, 0, normal_y))


B.Building.region = _region


def dado(b, F, L, ops, y, nrm, u0=0.0, u1=None):
    """Oil-painted dado from the floor to DADO_Z on a wall face (frame F, plane y), round the openings.
    Laid 3 mm in front of the full plaster face (no seam to crack open)."""
    u1 = L if u1 is None else u1
    us = sorted({u0, u1, *[min(max(o.u0, u0), u1) for o in ops], *[min(max(o.u1, u0), u1) for o in ops]})
    zs = sorted({0.0, DADO_Z, *[o.zb for o in ops if 0.0 < o.zb < DADO_Z], *[o.zt for o in ops if 0.0 < o.zt < DADO_Z]})
    cells = set()
    for i in range(len(us) - 1):
        for j in range(len(zs) - 1):
            um, zm = (us[i] + us[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
            if us[i + 1] - us[i] < 1e-6:
                continue
            if any(o.u0 < um < o.u1 and o.zb < zm < o.zt for o in ops):
                continue
            cells.add((i, j))
    if cells:
        b.region(DADO, F, us, zs, cells, y + 0.003 * nrm, nrm)


def pwall(b, x0, y0, x1, y1, doors, t=PT, z1=H1):
    """Interior concrete wall centred on (x0, y0)-(x1, y1), plastered, dado on both faces.
    doors: [(u_centre, width, height)] from (x0, y0). Returns the wall frame (y = 0 / t faces)."""
    a, c = Vector((x0, y0, 0)), Vector((x1, y1, 0))
    dv = (c - a).normalized()
    nrm = Vector((dv.y, -dv.x, 0))
    p0, p1 = a + nrm * (t / 2), c + nrm * (t / 2)
    ops = [B.Opening('door', uc - wd / 2, uc + wd / 2, 0.0, hd, reveal_mat=INNER, reveal_mat_in=INNER, frame_y=t / 2)
           for (uc, wd, hd) in doors]
    F = B.wall(b, (p0.x, p0.y), (p1.x, p1.y), t, 0.0, z1, ops, out=INNER, inn=INNER, caps=(False, False), top=False,
               col='concrete')
    L = (c - a).length
    dado(b, F, L, ops, 0.0, -1)
    dado(b, F, L, ops, t, 1)
    return F


def frame_ring(b, mat, F, outer, inner, y0, y1, back=False, back_mat=None):
    """Step of a stepped embrasure: the face at y0 between rectangles outer and inner (u0, u1, zb, zt) and
    the reveal of `inner` from y0 to y1 (optionally the back face at y1)."""
    o0, o1, ob, ot = outer
    i0, i1, ib, it = inner
    for (pts) in (
            [(o0, ob), (o1, ob), (i1, ib), (i0, ib)], [(i0, it), (i1, it), (o1, ot), (o0, ot)],
            [(o0, ob), (i0, ib), (i0, it), (o0, ot)], [(i1, ib), (o1, ob), (o1, ot), (i1, it)]):
        b.fpoly(mat, F, [(u, y0, z) for (u, z) in pts], (0, -1, 0))
        if back:
            b.fpoly(back_mat or mat, F, [(u, y1, z) for (u, z) in pts], (0, 1, 0))
    b.fpoly(mat, F, [(i0, y0, ib), (i1, y0, ib), (i1, y1, ib), (i0, y1, ib)], (0, 0, 1))
    b.fpoly(mat, F, [(i0, y0, it), (i0, y1, it), (i1, y1, it), (i1, y0, it)], (0, 0, -1))
    b.fpoly(mat, F, [(i0, y0, ib), (i0, y1, ib), (i0, y1, it), (i0, y0, it)], (1, 0, 0))
    b.fpoly(mat, F, [(i1, y0, ib), (i1, y0, it), (i1, y1, it), (i1, y1, ib)], (-1, 0, 0))


def embrasure(b, F, uc):
    """Stepped concrete MG embrasure (the wall opening is the mouth): three steps narrowing to the
    throat, a steel frame round the throat on the inner face. Colliders round every step."""
    rects = []
    for k in range(4):
        hw, zb, zt = emb_rect(k)
        rects.append((uc - hw, uc + hw, zb, zt))
    ys = list(EMB_STEPS) + [T]
    for k in range(1, 4):
        last = k == 3
        frame_ring(b, CONC, F, rects[k - 1], rects[k], ys[k - 1], ys[k] if not last else T)
        o0, o1, ob, ot = rects[k - 1]
        i0, i1, ib, it = rects[k]
        yA = ys[k - 1]
        for (a0, a1, c0, c1) in ((o0, o1, ob, ib), (o0, o1, it, ot), (o0, i0, ib, it), (i1, o1, ib, it)):
            b.col('concrete', F, a0, a1, yA, T, c0, c1)
    # inner face round the throat (the wall's inner face has the mouth-size hole)
    m0, m1, mb, mt = rects[0]
    i0, i1, ib, it = rects[3]
    for pts in ([(m0, mb), (m1, mb), (i1, ib), (i0, ib)], [(i0, it), (i1, it), (m1, mt), (m0, mt)],
                [(m0, mb), (i0, ib), (i0, it), (m0, mt)], [(i1, ib), (m1, mb), (m1, mt), (i1, it)]):
        # dado below DADO_Z: the whole patch lies below it (in the plane of the dado overlay)
        b.fpoly(DADO, F, [(u, T + 0.003, z) for (u, z) in pts], (0, 1, 0))
    # steel frame (armour plate) round the throat
    b.ring(IRON, F, i0 - 0.09, i1 + 0.09, ib - 0.09, it + 0.09, 0.09, T, T + 0.025, outer=True, front=False, inner=False)
    b.box(IRON, F, i0 - 0.015, i0, T - 0.15, T, ib, it, skip='-x-y+y')
    b.box(IRON, F, i1, i1 + 0.015, T - 0.15, T, ib, it, skip='+x-y+y')


def steel_shutters(b, F, u0, u1, zb, zt, closed=False, fy=0.12, fd=0.075):
    """Steel shutters of a window on the inside: open = two leaves folded flat against the reveal sides;
    closed = two leaves behind the window with a horizontal firing slit (colliders above and below it)."""
    y0 = fy + fd + 0.015
    lw = (u1 - u0) / 2
    th = 0.014
    if not closed:
        for (ua, sg) in ((u0, 1), (u1, -1)):
            S = F.sub(ua, y0, 0.0, math.pi / 2)    # leaf x runs into the room (+y of the wall), against the reveal
            # leaf in its own frame: x from 0 (hinge) to lw (into the room), y = distance from the reveal
            ys = (-th - 0.004, -0.004) if sg > 0 else (0.004, th + 0.004)
            b.box(IRON, S, 0.0, lw - 0.01, ys[0], ys[1], zb + 0.03, zt - 0.03)
            # slit cover (raised plate) and hinge knuckles
            yo = ys[0] - 0.008 if sg > 0 else ys[1] + 0.008
            yo0, yo1 = (yo, ys[0]) if sg > 0 else (ys[1], yo)
            b.box(IRON, S, 0.12, lw - 0.1, yo0, yo1, zb + 0.62, zb + 0.72, skip='+y' if sg > 0 else '-y')
            for zh in (zb + 0.2, zt - 0.25):
                b.box(IRON, S, -0.02, 0.02, ys[0] - 0.006, ys[1] + 0.006, zh, zh + 0.1, skip='-z+z')
        return
    zs0, zs1 = zb + 0.62, zb + 0.72                        # firing slit
    for (a0, a1) in ((u0 + 0.004, (u0 + u1) / 2 - 0.003), ((u0 + u1) / 2 + 0.003, u1 - 0.004)):
        for (c0, c1) in ((zb + 0.02, zs0), (zs1, zt - 0.02)):
            b.box(IRON, F, a0, a1, y0, y0 + th, c0, c1)
        # stiffening flat bars
        b.box(IRON, F, a0 + 0.03, a1 - 0.03, y0 + th, y0 + th + 0.01, zt - 0.2, zt - 0.16, skip='-y')
        b.box(IRON, F, a0 + 0.03, a1 - 0.03, y0 + th, y0 + th + 0.01, zb + 0.25, zb + 0.29, skip='-y')
    # locking bar across
    b.box(IRON, F, u0 + 0.02, u1 - 0.02, y0 + th + 0.01, y0 + th + 0.03, zs1 + 0.18, zs1 + 0.23)
    b.col('steel', F, u0, u1, y0, y0 + th + 0.03, zb, zs0)
    b.col('steel', F, u0, u1, y0, y0 + th + 0.03, zs1, zt)


def _ragged(u, z, rx, rz, k, jag, rng, a0=0.0, torn=True):
    """Irregular star-ish outline: radius jittered per vertex, alternate vertices pulled in (torn edge)."""
    pts = []
    for i in range(k):
        a = a0 + 2 * math.pi * (i + 0.35 * (rng.random() - 0.5)) / k
        j = 1.0 - jag / 2 + jag * rng.random()
        if torn and i % 2:
            j *= 0.8 + 0.15 * rng.random()
        pts.append((u + math.cos(a) * rx * j, z + math.sin(a) * rz * j))
    return pts


def scar(b, F, u, z, rx, rz, rng, k=9, jag=0.45, core=0.68, coat=PLINTH, y=0.0, torn=True, clips=()):
    """Shell scar / spall on a plastered face (frame F, outer face at y, outward = -y): rough grey base
    coat at the torn edge with the concrete showing in the middle, a few mm proud so they never z-fight.
    Both outlines are star-shaped about (u, z), so they triangulate cleanly."""
    a0 = rng.random() * 6.28
    ring = clip(_ragged(u, z, rx, rz, k, jag, rng, a0, torn), clips)
    inner = clip(_ragged(u, z, rx * core, rz * core, k, jag * 0.8, rng, a0 + 0.2, torn), clips)
    if ring:
        b.fpoly(coat, F, [(x, y - 0.004, zz) for (x, zz) in ring], (0, -1, 0))
    if inner:
        b.fpoly(CONC, F, [(x, y - 0.007, zz) for (x, zz) in inner], (0, -1, 0))


def pock(b, F, u, z, r, rng, y=0.0):
    """Bullet strike: a small irregular crater of bare concrete."""
    k = 6
    a0 = rng.random() * 6.28
    pts = [(u + math.cos(a0 + 2 * math.pi * i / k) * r * (0.55 + 0.7 * rng.random()),
            z + math.sin(a0 + 2 * math.pi * i / k) * r * (0.55 + 0.7 * rng.random())) for i in range(k)]
    b.fpoly(CONC, F, [(x, y - 0.005, zz) for (x, zz) in pts], (0, -1, 0))


def clear_of(ops, u, z, rx, rz, L, z0, z1, pad=0.12):
    if u - rx < 0.25 or u + rx > L - 0.25 or z - rz < z0 or z + rz > z1:
        return False
    return not any(o.u0 - rx - pad < u < o.u1 + rx + pad and o.zb - rz - pad < z < o.zt + rz + pad for o in ops)


def texture_spalls(b, F, L, z0, z1, ops, mat, zclip=None, zbox=False):
    """The shared plaster textures carry one small spall per 4 m repeat with red brick in it (they were made
    for brick houses). This one is concrete: find where that spall lands on the face (world-space UVs, the
    building's UV offset) and cover it with a concrete spall of our own."""
    cx, cy, rx, rz = _brick_spall(mat)
    per = B.period(mat)
    ou, ov = b.uv_off
    n = -F.uy
    Uax, Vax = B._uv_axes(Vector((n.x, n.y, 0.0)))
    du = F.ux.dot(Uax)
    rng = B._rng(int(abs(F.o.x * 100 + F.o.y * 37)) + 7)
    rx, rz = rx * per + 0.05, rz * per + 0.05
    for k in range(-40, 40):
        uw = ((k + cx - ou) * per - F.o.dot(Uax)) / du
        if not (-rx < uw < L + rx):
            continue
        for m in range(-10, 10):
            z = (m + cy - ov) * per
            if not (z0 - rz < z < z1 + rz):
                continue
            if zclip and z > zclip(uw) + 0.05:
                continue
            # keep the patch on the face: the wall ends and the nearest edge of any opening it overlaps
            clips = [(-1.0, 0.0, 0.0), (1.0, 0.0, L)] + ([(0.0, -1.0, -z0), (0.0, 1.0, z1)] if zbox else [])
            for o in ops:
                if o.u0 - rx < uw < o.u1 + rx and o.zb - rz < z < o.zt + rz:
                    if o.get('so'):
                        # breach (damaged variant): its fill is plastered too, so cover up to the line
                        # tangent to the knocked-off plaster outline So on the patch's side
                        hu, hz = o.get('c')
                        dx, dz = uw - hu, z - hz
                        ln = math.hypot(dx, dz) or 1.0
                        dx, dz = dx / ln, dz / ln
                        h = max(p[0] * dx + p[1] * dz for p in o.get('so'))
                        clips.append((-dx, -dz, -h))
                        continue
                    side = max(((o.u0 - uw), (1.0, 0.0, o.u0)), ((uw - o.u1), (-1.0, 0.0, -o.u1)),
                               ((o.zb - z), (0.0, 1.0, o.zb)), ((z - o.zt), (0.0, -1.0, -o.zt)), key=lambda s: s[0])
                    clips.append(side[1])
            scar(b, F, uw, z, rx / 0.9, rz / 0.9, rng, k=11, jag=0.18, core=0.7, torn=False, clips=clips)


def cover_rect(b, mat, o, ea, eb, la, lb, normal):
    """Cover the plaster texture's brick spall wherever it lands on the rectangle o + ea*s + eb*t
    (s in 0..la, t in 0..lb; ea, eb unit vectors in the face, `normal` outward): a small concrete patch
    clipped to the rectangle, 3 mm proud."""
    o, ea, eb, n = Vector(o), Vector(ea), Vector(eb), Vector(normal).normalized()
    cx, cy, rx, rz = _brick_spall(mat)
    per = B.period(mat)
    ou, ov = b.uv_off
    Uax, Vax = B._uv_axes(n)
    # texture coords: tu = (o.U + s ea.U + t eb.U)/per + ou ; same for tv -> invert the 2x2 map
    a11, a12, a21, a22 = ea.dot(Uax) / per, eb.dot(Uax) / per, ea.dot(Vax) / per, eb.dot(Vax) / per
    det = a11 * a22 - a12 * a21
    if abs(det) < 1e-9:
        return
    tu0, tv0 = o.dot(Uax) / per + ou, o.dot(Vax) / per + ov
    r = max(rx, rz) * per + 0.04
    rng = B._rng(int(abs(o.x * 131 + o.y * 71 + o.z * 17)) % 100000)
    for k in range(math.floor(tu0 - 3), math.ceil(tu0 + 3) + 1):
        for m in range(math.floor(tv0 - 3), math.ceil(tv0 + 3) + 1):
            du, dv = k + cx - tu0, m + cy - tv0
            s = (a22 * du - a12 * dv) / det
            t = (-a21 * du + a11 * dv) / det
            if not (-r < s < la + r and -r < t < lb + r):
                continue
            ring = [(s + math.cos(2 * math.pi * i / 10) * r * (0.95 + 0.15 * rng.random()),
                     t + math.sin(2 * math.pi * i / 10) * r * (0.95 + 0.15 * rng.random())) for i in range(10)]
            ring = clip(ring, [(-1, 0, 0), (1, 0, la), (0, -1, 0), (0, 1, lb)])
            if len(ring) >= 3:
                b.poly(CONC, [o + ea * p[0] + eb * p[1] + n * 0.003 for p in ring], normal=n)


def reveal_spalls(b, F, o, depth, mat=WALL):
    """Cover the texture spalls on the outer reveal faces (jambs and head) of an opening of wall F."""
    h = o.zt - o.zb
    cover_rect(b, mat, F.p(o.u0, 0.0, o.zb), F.dir(0, 1, 0), (0, 0, 1), depth, h, F.dir(1, 0, 0))
    cover_rect(b, mat, F.p(o.u1, 0.0, o.zb), F.dir(0, 1, 0), (0, 0, 1), depth, h, F.dir(-1, 0, 0))
    cover_rect(b, mat, F.p(o.u0, 0.0, o.zt), F.dir(1, 0, 0), F.dir(0, 1, 0), o.u1 - o.u0, depth, (0, 0, -1))


def surround_spalls(b, F, u0, u1, zb, zt, mat=TRIM):
    """Same cover for the plaster band round a window (kit window(): 0.14 wide, 0.12 under, 0.025 proud)."""
    sb = 0.14
    a0, a1, c0, c1 = u0 - sb, u1 + sb, zb - 0.12, zt + sb
    F2 = F.sub(a0, -0.025, 0.0)
    F2.length = a1 - a0
    op = B.Opening('window', u0 - a0, u1 - a0, zb, zt)
    texture_spalls(b, F2, a1 - a0, c0, c1, [op], mat, zbox=True)


_SPALL_CACHE = {}


def _brick_spall(mat):
    """Centre and half extents (texture units) of the brick-coloured core of the one spall the library's
    plaster texture of `mat` carries (recomputed with the library's own pattern code)."""
    if mat in _SPALL_CACHE:
        return _SPALL_CACHE[mat]
    seed = {'bld_plaster_cream': 22, 'bld_plaster_grey': 23, 'bld_plaster_white': 24, 'bld_plaster_ochre': 21}[mat] + 6
    n = 512
    uu, vv = B._grid(n)
    sp = B.blobs(uu, vv, 1, 0.02, 0.03, seed, warp=0.55)
    core = sp > 0.17
    r0 = B._rng(seed)
    c0u, c0v = r0.random(), r0.random()
    # unwrap round the nominal centre (the blob may straddle the texture edge)
    du = (uu - c0u + 0.5) % 1.0 - 0.5
    dv = (vv - c0v + 0.5) % 1.0 - 0.5
    au, av = du[core], dv[core]
    res = (c0u + (au.min() + au.max()) / 2, c0v + (av.min() + av.max()) / 2, (au.max() - au.min()) / 2, (av.max() - av.min()) / 2)
    _SPALL_CACHE[mat] = res
    return res


def damage(b, frames, ops_by_side):
    """Battle damage of the walls: shell scars, spalled plaster, bullet pocks round the openings (light in
    the intact model, heavy in the damaged variant, whose breaches are drawn by breach_draw)."""
    rng = B._rng(1939)
    plan = {'front': (2, 4, 1.0), 'right': (2, 3, 1.0), 'left': (1, 3, 0.6), 'back': (1, 2, 0.4)}
    if DM is not None:
        plan = {'front': (4, 7, 2.2), 'right': (3, 6, 2.0), 'left': (3, 5, 1.5), 'back': (3, 5, 1.2)}
    for side, (n_scar, n_spall, pk) in plan.items():
        F = frames[side]
        L = F.length
        ops = ops_by_side[side]
        placed = 0
        tries = 0
        while placed < n_scar and tries < 200:
            tries += 1
            rx = (0.32 + 0.3 * rng.random()) * (1.3 if DM is not None else 1.0)
            rz = rx * (0.7 + 0.3 * rng.random())
            u = rng.random() * L
            z = PL_TOP + 0.3 + rng.random() * (ZWT - PL_TOP - 0.9)
            if clear_of(ops, u, z, rx, rz, L, PL_TOP + 0.05, ZWT - 0.45):
                scar(b, F, u, z, rx, rz, rng, k=16, jag=0.55, core=0.66)
                # splinter pocks round the scar
                for _ in range(9):
                    a, d = rng.random() * 6.28, (1.15 + 1.4 * rng.random())
                    pu, pz = u + math.cos(a) * rx * d, z + math.sin(a) * rz * d
                    if clear_of(ops, pu, pz, 0.04, 0.04, L, PL_TOP + 0.02, ZWT - 0.4, pad=0.04):
                        pock(b, F, pu, pz, 0.012 + 0.02 * rng.random(), rng)
                placed += 1
        placed = tries = 0
        while placed < n_spall and tries < 200:
            tries += 1
            rx, rz = 0.12 + 0.2 * rng.random(), 0.08 + 0.14 * rng.random()
            u = rng.random() * L
            z = PL_TOP + 0.2 + rng.random() * (ZWT - PL_TOP - 0.6)
            if clear_of(ops, u, z, rx, rz, L, PL_TOP + 0.05, ZWT - 0.35):
                scar(b, F, u, z, rx, rz, rng, k=12, jag=0.5, core=0.58)
                placed += 1
        # bullet pocks clustered round windows, the door and embrasures (they drew the fire)
        for o in ops:
            n = int((16 if o.kind == 'embrasure' else 10) * pk)
            for _ in range(n):
                for _try in range(6):
                    a = rng.random() * 6.28
                    rr = 0.2 + 0.7 * rng.random() ** 0.8
                    pu = (o.u0 + o.u1) / 2 + math.cos(a) * ((o.u1 - o.u0) / 2 + rr)
                    pz = (o.zb + o.zt) / 2 + math.sin(a) * ((o.zt - o.zb) / 2 + rr * 0.8)
                    if clear_of(ops, pu, pz, 0.04, 0.04, L, PL_TOP + 0.03, ZWT - 0.3, pad=0.17):
                        pock(b, F, pu, pz, 0.01 + 0.022 * rng.random(), rng)
                        break


# ---- shell breaches through the concrete (damaged variant) -----------------------------------------
def _scaled(poly, u, z, k):
    return [(u + (p[0] - u) * k, z + (p[1] - z) * k) for p in poly]


def _line_hits(poly, axis, val):
    """Intervals of the line (u = val for axis 0, z = val for axis 1) inside the polygon (u, z): returns
    (start, end) along the other coordinate."""
    hits = []
    n = len(poly)
    for i in range(n):
        a, c = poly[i], poly[(i + 1) % n]
        if (a[axis] > val) != (c[axis] > val):
            t = (val - a[axis]) / (c[axis] - a[axis])
            hits.append(a[1 - axis] + (c[1 - axis] - a[1 - axis]) * t)
    hits.sort()
    return [(hits[k], hits[k + 1]) for k in range(0, len(hits) - 1, 2)]


K_OUT, K_IN = 1.25, 1.4      # crater mouth on the outer face / scabbing cone on the inner face, x the bore


def breach_plan(side):
    """Breaches of one wall: ragged bore H through the concrete, a crater cone to K_OUT x H at the outer
    face with the plaster knocked off round it (So), a wider scabbing cone on the inside (K_IN x H, plaster
    off out to Si). R: the wall rectangle left out of the wall (filled here); core: open part (colliders
    round it)."""
    out = []
    rng = B._rng(4401 + len(side) * 17)
    for (c, z, rx, rz) in BREACHES.get(side, ()):
        u = U(side, c)
        H = B._star(u, z, rx, rz, rng, n=18, jit=0.28, spikes=0.22)
        Ho, Hi = _scaled(H, u, z, K_OUT), _scaled(H, u, z, K_IN)
        So = B._around(Ho, u, z, rng, 1.12, 1.3, n=15, jit=0.2)
        Si = B._around(Hi, u, z, rng, 1.08, 1.22, n=14, jit=0.2)
        bx = B._bbox(So + Si)
        R = (bx[0] - 0.03, bx[1] + 0.03, bx[2] - 0.03, bx[3] + 0.03)
        assert R[2] > DADO_Z and R[3] < H1 - 0.1, ('breach outside the plain plaster band', side, R)
        core = (u - rx * 0.38, u + rx * 0.38, z - rz * 0.38, z + rz * 0.38)
        out.append(dict(H=H, Ho=Ho, Hi=Hi, So=So, Si=Si, R=R, core=core, u=u, z=z, rx=rx, rz=rz, side=side,
                        op=B.Opening('hole', R[0], R[1], R[2], R[3], filled=True, so=So, c=(u, z))))
    return out


def _cone(b, F, outer, inner, y_out, y_in, mat, inward):
    """Sloped ring between two corresponding loops (outer at depth y_out, inner at y_in), facing the
    hole's axis and the open side (inward = +1: toward +y, the room; -1: toward -y, outside)."""
    n = len(outer)
    for i in range(n):
        a, c = outer[i], outer[(i + 1) % n]
        ai, ci = inner[i], inner[(i + 1) % n]
        du, dz = c[0] - a[0], c[1] - a[1]
        ln = math.hypot(du, dz) or 1.0
        nrm = (-dz / ln, inward * -0.8, du / ln)
        b.fpoly(mat, F, [(a[0], y_out, a[1]), (c[0], y_out, c[1]), (ci[0], y_in, ci[1]), (ai[0], y_in, ai[1])], nrm)


def _rebar(b, F, hole, u, z, y, outward, rng):
    """One layer of the reinforcement mesh (bars 12 mm, 0.2 m apart both ways) at depth y where it crosses
    the hole: cut bars sticking out of the broken edge, bent toward the open side by the blast (outward =
    -1: out of the building, +1: into the room); some bars still span the hole, bowed."""
    x0, x1, z0, z1 = B._bbox(hole)
    for axis in (0, 1):
        lo, hi = (x0, x1) if axis == 0 else (z0, z1)
        ph = rng.random() * 0.2
        v = lo - (lo % 0.2) + ph
        while v < hi:
            for (s0, s1) in _line_hits(hole, axis, v):
                span = s1 - s0
                if span < 0.05:
                    continue

                def P(s, dy, _v=v, _axis=axis):
                    return F.p(_v, y + dy, s) if _axis == 0 else F.p(s, y + dy, _v)
                if span < 0.32 and rng.random() < 0.45:
                    # still whole, bowed by the blast
                    m = (s0 + s1) / 2
                    bow = outward * (0.05 + 0.1 * rng.random())
                    b.cyl(IRON, P(s0 - 0.02, 0.0), P(m, bow), 0.007, segs=4, caps=(False, False))
                    b.cyl(IRON, P(m, bow), P(s1 + 0.02, 0.0), 0.007, segs=4, caps=(False, False))
                    continue
                for (e, sg) in ((s0, 1), (s1, -1)):
                    if rng.random() < 0.25:
                        continue          # broken off flush
                    L = min(span * 0.45, 0.08 + 0.22 * rng.random())
                    k = 0.03 + 0.04 * rng.random()
                    ang = math.radians(20 + 45 * rng.random())
                    p0 = P(e - sg * 0.02, 0.0)
                    p1 = P(e + sg * k, 0.0)
                    q = P(e + sg * (k + (L - k) * math.cos(ang)), outward * (L - k) * math.sin(ang))
                    b.cyl(IRON, p0, p1, 0.007, segs=4, caps=(False, False))
                    b.cyl(IRON, p1, q, 0.007, segs=4, caps=(False, True))
            v += 0.2


def breach_draw(b, F, hl):
    """Fill of one breach: outer plaster face round it, the plaster knocked off (grey base coat edge,
    concrete behind) and the crater cone, the bore, the scabbed cone on the inside and the plaster off
    round it, the torn reinforcement, colliders round the open core."""
    rng = B._rng(int(hl['u'] * 1000 + hl['z'] * 77))
    H, Ho, Hi, So, Si, R = hl['H'], hl['Ho'], hl['Hi'], hl['So'], hl['Si'], hl['R']
    u, z = hl['u'], hl['z']
    rect = [(R[0], R[2]), (R[1], R[2]), (R[1], R[3]), (R[0], R[3])]
    dp, yo = 0.025, 0.24          # plaster coat; depth where the crater cone reaches the bore
    di, yi = 0.015, T - 0.3       # inner plaster; depth where the scabbing cone reaches the bore
    B._tess_face(b, WALL, F, [rect, So], 0.0, -1)
    B._tess_face(b, CONC, F, [So, Ho], dp, -1)
    B._loop_wall(b, F, So, 0.0, dp, PLINTH)
    _cone(b, F, Ho, H, dp, yo, CONC, -1)
    B._loop_wall(b, F, H, yo, yi, CONC)
    _cone(b, F, Hi, H, T - di, yi, CONC, 1)
    B._tess_face(b, CONC, F, [Si, Hi], T - di, 1)
    B._loop_wall(b, F, Si, T - di, T, INNER)
    B._tess_face(b, INNER, F, [rect, Si], T, 1)
    _rebar(b, F, _scaled(H, u, z, 1.0 + (K_OUT - 1.0) * (1 - 0.07 / yo)), u, z, 0.07, -1, rng)
    _rebar(b, F, _scaled(H, u, z, 1.0 + (K_IN - 1.0) * (1 - 0.07 / 0.3)), u, z, T - 0.07, 1, rng)
    c = hl['core']
    b.col('concrete', F, R[0], c[0], 0.0, T, R[2], R[3])
    b.col('concrete', F, c[1], R[1], 0.0, T, R[2], R[3])
    b.col('concrete', F, c[0], c[1], 0.0, T, R[2], c[2])
    b.col('concrete', F, c[0], c[1], 0.0, T, c[3], R[3])


def concrete_debris(b, F, u, y0, y1, spread, n, rng, z0=0.0):
    """What a breach threw out: concrete lumps (some with a bar sticking out), slabs of plaster, grit, a
    dust patch, on the ground in frame F between depths y0 and y1 (negative: outside), round u."""
    ym = (y0 + y1) / 2
    k = 12
    dust = [F.p(u + math.cos(2 * math.pi * i / k) * spread * (0.8 + 0.4 * rng.random()),
                ym + math.sin(2 * math.pi * i / k) * abs(y1 - y0) / 2 * (0.8 + 0.4 * rng.random()), z0 + 0.004) for i in range(k)]
    b.poly(CONC, dust, normal=(0, 0, 1))
    for i in range(n):
        uu = u + (rng.random() - 0.5) * 2 * spread * 0.9
        yy = y0 + (y1 - y0) * rng.random()
        r = rng.random()
        if r < 0.62:
            sx, sy, sz = 0.07 + 0.26 * rng.random(), 0.06 + 0.18 * rng.random(), 0.05 + 0.14 * rng.random()
            rot = B._rot(rng.random() * 6.283, (rng.random() - 0.5) * 0.5, (rng.random() - 0.5) * 0.5)
            cz = z0 + sz * 0.42
            B._piece(b, CONC, F.p(uu, yy, cz), (sx, sy, sz), rot, off=(rng.random() * 3, rng.random() * 3), skip=('-z',))
            if sx > 0.24 and rng.random() < 0.6:
                d = rot.col[0]
                p0 = F.p(uu, yy, cz) + d * sx * 0.4
                p1 = p0 + (d + Vector((0, 0, 0.6 * rng.random()))).normalized() * (0.12 + 0.25 * rng.random())
                b.cyl(IRON, p0, p1, 0.007, segs=4, caps=(False, True))
        elif r < 0.85:
            sx, sy = 0.12 + 0.22 * rng.random(), 0.1 + 0.16 * rng.random()
            rot = B._rot(rng.random() * 6.283, (rng.random() - 0.5) * 0.2, (rng.random() - 0.5) * 0.2)
            B._piece(b, WALL if rng.random() < 0.7 else PLINTH, F.p(uu, yy, z0 + 0.016), (sx, sy, 0.028), rot,
                     off=(rng.random() * 3, rng.random() * 3), skip=('-z',))
        else:
            s = 0.03 + 0.04 * rng.random()
            B._piece(b, CONC, F.p(uu, yy, z0 + s * 0.4), (s, s * 0.8, s * 0.7), B._rot(rng.random() * 6.283, 0.3, 0.2),
                     off=(rng.random() * 3, rng.random() * 3), skip=('-z',))


# ---- roof ------------------------------------------------------------------------------------------
def clip(poly, planes):
    for (a, bb, c) in planes:
        poly = B.clip_poly(poly, a, bb, c)
        if len(poly) < 3:
            return []
    return poly


def fix_tjunctions(polys):
    """Inserts into every polygon edge the vertices of the other (coplanar) polygons lying on it."""
    pts = [p for poly in polys for p in poly]
    out = []
    for poly in polys:
        res = []
        n = len(poly)
        for i in range(n):
            a, c = poly[i], poly[(i + 1) % n]
            res.append(a)
            dx, dy = c[0] - a[0], c[1] - a[1]
            l2 = dx * dx + dy * dy
            if l2 < 1e-12:
                continue
            ins = []
            for p in pts:
                t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2
                if 1e-5 < t < 1 - 1e-5:
                    qx, qy = a[0] + t * dx, a[1] + t * dy
                    if (qx - p[0]) ** 2 + (qy - p[1]) ** 2 < 1e-10 and all(abs(t - s) > 1e-6 for s, _ in ins):
                        ins.append((t, p))
            res += [p for _, p in sorted(ins)]
        out.append(res)
    return out


def slope_z(kind, x, y):
    return ZE + {'front': y - EY0, 'back': EY1 - y, 'left': x - EX0, 'right': EX1 - x}[kind] * TM


def minus_convex(poly, hole):
    """Convex polygon minus a convex hole (both CCW, 2D): convex pieces, one outside each hole edge."""
    pieces = []
    n = len(hole)
    for i in range(n):
        a, c = hole[i], hole[(i + 1) % n]
        # outside of edge i (CCW: interior on the left) -> keep cross <= 0 ... as a*x + b*y <= c form
        ex, ey = c[0] - a[0], c[1] - a[1]
        planes = [(-ey, ex, -ey * a[0] + ex * a[1])]         # right of edge i (outside the hole)
        for j in range(i):
            p, q = hole[j], hole[(j + 1) % n]
            fx, fy = q[0] - p[0], q[1] - p[1]
            planes.append((fy, -fx, fy * p[0] - fx * p[1]))   # left of edge j (inside)
        pc = clip(poly, planes)
        if len(pc) >= 3:
            pieces.append(pc)
    return pieces


# shell hole in the back slope (plan polygon, CCW) and its centre
ROOF_HOLE = [(1.45, 2.55), (2.3, 2.35), (2.75, 2.85), (2.55, 3.45), (1.75, 3.5), (1.3, 3.05)]


def main_roof(b):
    """Hipped roof (custom, so the front slope can be opened for the wall dormer): tiled slab with a boarded
    underside, painted fascia, half-round ridge and hip tiles, gutters and downpipes."""
    front = [(EX0, EY0), (EX1, EY0), (RX1, 0.0), (RX0, 0.0)]
    back = [(EX1, EY1), (EX0, EY1), (RX0, 0.0), (RX1, 0.0)]
    left = [(EX0, EY1), (EX0, EY0), (RX0, 0.0)]
    right = [(EX1, EY0), (EX1, EY1), (RX1, 0.0)]
    # front slope minus the dormer hole (|x| < DWO below the valley lines): four convex pieces
    fparts = [
        clip(front, [(1, 0, -DWO)]),
        clip(front, [(-1, 0, DWO), (1, 0, 0.0), (1, -1, -YV0)]),     # y >= YV0 + x  (x <= 0)
        clip(front, [(-1, 0, 0.0), (1, 0, DWO), (-1, -1, -YV0)]),    # y >= YV0 - x  (x >= 0)
        clip(front, [(-1, 0, -DWO)]),
    ]
    fparts = fix_tjunctions([p for p in fparts if p])
    bparts = fix_tjunctions(minus_convex(back, ROOF_HOLE)) if DM is None else [back]
    slopes = [('front', p) for p in fparts] + [('back', p) for p in bparts] + [('left', left), ('right', right)]
    for kind, poly in slopes:
        top = [Vector((x, y, slope_z(kind, x, y))) for (x, y) in poly]
        if DM is not None:
            # damaged variant: the kit tears holes along the tile courses (battens and rafters showing,
            # some broken, slipped tiles, fallen tiles below the eaves) in every slope that reaches the
            # eave; the slope polygon is passed with its eave edge first
            k = next((i for i in range(len(top)) if abs(top[i].z - ZE) < 1e-4 and abs(top[(i + 1) % len(top)].z - ZE) < 1e-4), None)
            if k is not None:
                rot = top[k:] + top[:k]
                flags = [None] * len(rot)          # the fascia boards are drawn below, as in the intact roof
                # record the hole centres the kit draws (slope coordinates, same frame as _damaged_slope)
                # so the tiles and battens that fell through can lie on the attic floor below them
                e = Vector((rot[1].x - rot[0].x, rot[1].y - rot[0].y, 0.0)).normalized()
                n = B._newell(rot).normalized()
                n = -n if n.z < 0 else n
                v = n.cross(e)
                v = -v if v.z < 0 else v
                found, star = [], B._star

                def rec(cx, cz, rx, rz, rng, *a, _f=found, **kw):
                    _f.append((cx, cz, max(rx, rz)))
                    return star(cx, cz, rx, rz, rng, *a, **kw)
                B._star = rec
                try:
                    hit = B._damaged_slope(b, rot, VT, flags, DM, TILES, UNDER, None)
                finally:
                    B._star = star
                for (cu, cv, rr) in found:
                    p = rot[0] + e * cu + v * cv
                    attic_fall(b, p.x, p.y, rr)
                if hit:
                    continue
        b.poly(TILES, top, normal=(0, 0, 1))
        b.poly(UNDER, [p - Vector((0, 0, VT)) for p in top], normal=(0, 0, -1))
    # fascia along the eaves (front interrupted by the dormer) and the cut eave ends beside the dormer
    eaves = [((EX0, EY0), (-DWO, EY0), (0, -1)), ((DWO, EY0), (EX1, EY0), (0, -1)), ((EX1, EY1), (EX0, EY1), (0, 1)),
             ((EX0, EY1), (EX0, EY0), (-1, 0)), ((EX1, EY0), (EX1, EY1), (1, 0))]
    for (a, c, n) in eaves:
        b.poly(FASCIA, [(a[0], a[1], ZE), (c[0], c[1], ZE), (c[0], c[1], ZE - VT), (a[0], a[1], ZE - VT)], normal=(n[0], n[1], 0))
    for sx in (-1, 1):
        x = sx * DWO
        zf = slope_z('front', x, Y0)
        b.poly(FASCIA, [(x, EY0, ZE), (x, Y0, zf), (x, Y0, zf - VT), (x, EY0, ZE - VT)], normal=(-sx, 0, 0))
    # ridge and hips (half-round tiles)
    arc = (-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi)
    b.cyl(TILES, (RX0 - 0.05, 0.0, ZR - 0.02), (RX1 + 0.05, 0.0, ZR - 0.02), 0.13, segs=6, arc=arc, caps=(False, False))
    for (cx, cy, rx) in ((EX0, EY0, RX0), (EX1, EY0, RX1), (EX1, EY1, RX1), (EX0, EY1, RX0)):
        b.cyl(TILES, (cx, cy, ZE - 0.02), (rx, 0.0, ZR - 0.02), 0.11, segs=4, arc=arc, caps=(False, False))
    # gutters (half-round, sheet metal) and downpipes on the front and back facades near the corners
    gr = 0.075
    zg = ZE - VT * 0.45
    for (a, c) in (((EX0 - gr, EY0 - gr), (-DWO - 0.05, EY0 - gr)), ((DWO + 0.05, EY0 - gr), (EX1 + gr, EY0 - gr)),
                   ((EX0 - gr, EY1 + gr), (EX1 + gr, EY1 + gr)), ((EX0 - gr, EY0 - gr), (EX0 - gr, EY1 + gr)),
                   ((EX1 + gr, EY0 - gr), (EX1 + gr, EY1 + gr))):
        pa, pc = Vector((a[0], a[1], zg)), Vector((c[0], c[1], zg))
        if DM is not None:
            B._gutter_damaged(b, DM, TIN, pa, pc, gr)     # lengths hanging down or fallen
            continue
        b.cyl(TIN, pa, pc, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
        b.cyl(TIN, pa, pc, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)
    for sx in (-1, 1):   # end caps of the front gutter beside the dormer (half discs)
        xe = sx * (DWO + 0.05)
        b.poly(TIN, [(xe, EY0 - gr - gr * math.cos(math.pi * i / 6), zg - gr * math.sin(math.pi * i / 6)) for i in range(7)],
               normal=(sx, 0, 0))
    for (px, side) in ((X0 + 0.3, -1), (X1 - 0.3, -1), (X0 + 0.3, 1), (X1 - 0.3, 1)):
        ye = (EY0 - gr) if side < 0 else (EY1 + gr)
        yw = (Y0 - 0.1) if side < 0 else (Y1 + 0.1)
        zt = ZWT - 0.6
        b.cyl(TIN, (px, ye, zg - 0.03), (px, ye, zt + 0.3), 0.05, segs=6, caps=(False, False))
        b.cyl(TIN, (px, ye, zt + 0.3), (px, yw, zt), 0.05, segs=6, caps=(False, False))
        b.cyl(TIN, (px, yw, zt), (px, yw, 0.25), 0.05, segs=6, caps=(False, False))
        b.cyl(TIN, (px, yw, 0.25), (px, yw + side * 0.22, 0.05), 0.05, segs=6, caps=(False, True))
        for zz in (1.2, 2.6):
            y_in = Y0 if side < 0 else Y1
            b.box(IRON, b.F, px - 0.06, px + 0.06, min(yw, y_in), max(yw, y_in), zz, zz + 0.025, skip='-z')
    roof_colliders(b)
    if DM is not None:
        return
    # shell hole in the back slope: broken edge of the boarding, two snapped battens, loose tiles round it
    hp = ROOF_HOLE
    for i in range(len(hp)):
        a, c = hp[i], hp[(i + 1) % len(hp)]
        ta = Vector((a[0], a[1], slope_z('back', *a)))
        tc = Vector((c[0], c[1], slope_z('back', *c)))
        mid = (ta + tc) / 2
        cen = Vector((sum(p[0] for p in hp) / len(hp), sum(p[1] for p in hp) / len(hp), mid.z))
        b.poly(UNDER, [ta, tc, tc - Vector((0, 0, VT)), ta - Vector((0, 0, VT))], normal=cen - mid)
    for (y, x0, x1) in ((2.75, 1.38, 2.05), (3.15, 2.2, 2.62)):
        p0 = Vector((x0, y, slope_z('back', x0, y) - 0.04))
        p1 = Vector((x1, y + 0.05, slope_z('back', x1, y + 0.05) - 0.08))
        d = p1 - p0
        b.obox(UNDER, (p0 + p1) / 2, (d.length, 0.05, 0.03), d.to_track_quat('X', 'Z').to_matrix())
    rng = B._rng(44)
    for (x, y, kind) in ((1.2, 2.4, 'back'), (2.9, 3.3, 'back'), (2.0, 2.15, 'back'), (1.1, 3.6, 'back'), (3.1, 2.6, 'back'),
                         (-5.25, 1.2, 'left'), (4.95, -1.6, 'right'), (-3.4, -4.1, 'front')):
        n = Vector({'front': (0, -TM, 1), 'back': (0, TM, 1), 'left': (-TM, 0, 1), 'right': (TM, 0, 1)}[kind]).normalized()
        z = slope_z(kind, x, y) + 0.025
        rot = n.to_track_quat('Z', 'Y').to_matrix() @ Matrix.Rotation(rng.random() * 1.4 - 0.7, 3, 'Z')
        rot = rot @ Matrix.Rotation(rng.random() * 0.3 - 0.15, 3, 'X')
        b.obox(TILES, (x, y, z), (0.18, 0.38, 0.016), rot)


def attic_fall(b, x, y, r):
    """Damaged variant: tiles, broken battens and dust that fell through a roof hole onto the concrete attic
    floor (kept on the floor, off the stair hole and the chimney; no collider)."""
    rx = min(0.45 + 0.35 * r, 0.9)
    m = rx * 1.2 + 0.25                       # the spread and the battens lying on it stay off the knee walls
    x = min(max(x, IX0 + m), IX1 - m)
    y = min(max(y, IY0 + m), IY1 - m)
    x0, x1, y0, y1 = HOLE
    if x0 - 0.7 < x < x1 + 0.7 and y0 - 0.7 < y < y1 + 0.7:
        return
    if math.hypot(x - (PLX - PT / 2 - 0.33), y - 0.35) < 0.9:
        return
    rng = B._rng(int(abs(x * 977 + y * 131)) + 3)
    B.scatter(b, x, y, rx, rx * 0.8, rng, yaw=rng.random() * 3.14, z0=ZA + 0.004, n=int(10 + 6 * r),
              kinds=('tile', 'tile', 'tile', 'batten'), skirt=0.0)


def roof_colliders(b):
    """Stepped thin bands following the slopes (the attic stays walkable), with the dormer opening and
    (intact model) the shell hole in the back slope."""
    h = 0.35
    z = ZE - VT
    while z < ZR - 0.02:
        za, zb = z, min(ZR, z + h)
        sa = max(0.0, (za - ZE) / TM)
        sb = (zb - ZE) / TM + VT / TM
        sb = min(sb, RUN)
        # dormer hole half width at this height (front slope only)
        if za < dtop(DWO):
            hw = DWO
        elif za < dtop(0.0):
            hw = DWO - (za - dtop(DWO)) / TM
        else:
            hw = 0.0
        yf0, yf1 = EY0 + sa, EY0 + sb
        if hw > 0.05:
            b.col('brick', b.F, EX0 + sa, -hw, yf0, yf1, za, zb)
            b.col('brick', b.F, hw, EX1 - sa, yf0, yf1, za, zb)
        else:
            b.col('brick', b.F, EX0 + sa, EX1 - sa, yf0, yf1, za, zb)
        hx0, hx1 = min(p[0] for p in ROOF_HOLE), max(p[0] for p in ROOF_HOLE)
        hy0, hy1 = min(p[1] for p in ROOF_HOLE), max(p[1] for p in ROOF_HOLE)
        ov_y = min(EY1 - sa, hy1) - max(EY1 - sb, hy0)
        if ov_y > 0.5 * (sb - sa) and DM is None:
            b.col('brick', b.F, EX0 + sa, hx0, EY1 - sb, EY1 - sa, za, zb)
            b.col('brick', b.F, hx1, EX1 - sa, EY1 - sb, EY1 - sa, za, zb)
        else:
            b.col('brick', b.F, EX0 + sa, EX1 - sa, EY1 - sb, EY1 - sa, za, zb)
        b.col('brick', b.F, EX0 + sa, EX0 + sb, EY0 + sa, EY1 - sa, za, zb)
        b.col('brick', b.F, EX1 - sb, EX1 - sa, EY0 + sa, EY1 - sa, za, zb)
        z = zb


def dormer(b):
    """Wall dormer over the entrance: the 0.9 m front wall carried up into a small gable with the
    observation window; plank-clad cheeks; its own little tiled gable roof running back into the main
    slope (valleys); colliders."""
    ops = [B.Opening('window', DWO - 0.55, DWO + 0.55, 4.15, 5.4, frame_y=0.12, reveal_mat=WALL, reveal_mat_in=CONC)]
    Fd = B.wall(b, (-DWO, Y0), (DWO, Y0), T, ZWT, dund(0.0) + 0.01, ops, out=WALL, inn=CONC, caps=(False, False), top=True,
                clip=[(-TM, 1.0, ZDW), (TM, 1.0, ZDW + 2 * DWO * TM)], col=None)
    B.window(b, Fd, DWO - 0.55, DWO + 0.55, 4.15, 5.4, T, style='cross', surround=TRIM, cover_z=None, transom=0.28, inner_sill=None,
             damage=DM)
    steel_shutters(b, Fd, DWO - 0.55, DWO + 0.55, 4.15, 5.4)
    surround_spalls(b, Fd, DWO - 0.55, DWO + 0.55, 4.15, 5.4)
    reveal_spalls(b, Fd, ops[0], 0.12)
    texture_spalls(b, Fd, 2 * DWO, ZWT, dund(0.0), ops, WALL, zclip=lambda u: dund(u - DWO))
    # colliders of the dormer front wall round the window
    b.col('concrete', Fd, 0.0, DWO - 0.55, 0.0, T, ZWT, ZDW + 0.35)
    b.col('concrete', Fd, DWO + 0.55, 2 * DWO, 0.0, T, ZWT, ZDW + 0.35)
    b.col('concrete', Fd, DWO - 0.55, DWO + 0.55, 0.0, T, ZWT, 4.15)
    b.col('concrete', Fd, DWO - 0.55, DWO + 0.55, 0.0, T, 5.4, dund(0.55) - 0.05)
    for sx in (-1, 1):
        # cheek outer face (also the end of the dormer front wall above the main roof)
        yc = EY0 + (ZDW - ZE) / TM
        zf = slope_z('front', 0, Y0)
        b.poly(WALL, [(sx * DWO, Y0, zf), (sx * DWO, Y0, ZDW), (sx * DWO, yc, ZDW)], normal=(sx, 0, 0))
        # cheek inner face and its bottom (on the main roof's underside)
        yi = Y0 + T
        yci = Y0 + (dund(DWI) - ZWT) / TM
        yco = Y0 + (ZDW - ZWT) / TM
        b.poly(UNDER, [(sx * DWI, yi, mund(yi)), (sx * DWI, yi, dund(DWI)), (sx * DWI, yci, dund(DWI))], normal=(-sx, 0, 0))
        b.poly(UNDER, [(sx * DWI, yi, mund(yi)), (sx * DWO, yi, mund(yi)), (sx * DWO, yco, ZDW), (sx * DWI, yci, dund(DWI))], normal=(0, 0, -1))
        b.col('wood', b.F, min(sx * DWI, sx * DWO), max(sx * DWI, sx * DWO), yi, yci, mund(yi), dund(DWI))
        # roof slope: top (to the valley), boarded underside (inside the cheeks to the main underside,
        # beyond them to the main roof surface), front verge board and eave fascia
        xe = DWO + DOV
        top = [(0.0, YF, dtop(0)), (sx * xe, YF, dtop(xe)), (sx * xe, yval(xe), dtop(xe)), (0.0, YV0, dtop(0))]
        b.poly(TILES, top, normal=(sx * TM, 0, 1))
        b.poly(UNDER, [(0.0, YF, dund(0)), (sx * DWO, YF, dund(DWO)), (sx * DWO, yval(DWO), dund(DWO)), (0.0, YV0, dund(0))],
               normal=(-sx * TM, 0, -1))
        b.poly(UNDER, [(sx * DWO, YF, dund(DWO)), (sx * xe, YF, dund(xe)), (sx * xe, yval(xe) - VT / TM, dund(xe)),
                       (sx * DWO, yval(DWO) - VT / TM, dund(DWO))], normal=(-sx * TM, 0, -1))
        b.poly(FASCIA, [(0.0, YF, dtop(0)), (sx * xe, YF, dtop(xe)), (sx * xe, YF, dund(xe)), (0.0, YF, dund(0))], normal=(0, -1, 0))
        b.poly(FASCIA, [(sx * xe, YF, dtop(xe)), (sx * xe, yval(xe), dtop(xe)), (sx * xe, yval(xe) - VT / TM, dund(xe)),
                        (sx * xe, YF, dund(xe))], normal=(sx, 0, 0))
        # valley flashing (sheet metal) along the line where the dormer roof meets the main slope
        va = Vector((sx * xe, yval(xe), dtop(xe)))
        vb = Vector((0.0, YV0, dtop(0)))
        d = (vb - va).normalized()
        n = Vector((0, -TM, 1)).normalized()
        side = d.cross(n).normalized() * 0.13
        b.poly(TIN, [va + side + n * 0.006, vb + side + n * 0.006, vb - side + n * 0.006, va - side + n * 0.006], normal=n)
    arc = (-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi)
    b.cyl(TILES, (0.0, YF - 0.03, dtop(0) - 0.02), (0.0, YV0, dtop(0) - 0.02), 0.11, segs=4, arc=arc, caps=(True, False))
    # dormer roof colliders (bands down each slope)
    h = 0.3
    z = dtop(DWO + DOV) - VT
    while z < dtop(0) - 0.02:
        za, zb = z, min(dtop(0), z + h)
        xa = min(DWO + DOV, DWO + (dtop(DWO) - za) / TM)
        xb = max(0.0, DWO + (dtop(DWO) - zb) / TM - VT / TM)
        y1 = yval(xb)
        for sx in (-1, 1):
            b.col('brick', b.F, min(sx * xa, sx * xb), max(sx * xa, sx * xb), YF, y1, za, zb)
        z = zb
    return Fd


# ---- furniture ---------------------------------------------------------------------------------------
def bunk(b, F, x, y, yaw=0.0, L=1.95, w=0.82, h=1.62):
    """Two-tier wooden bunk (lozko pietrowe) with straw mattresses (sienniki) and folded blankets."""
    S = F.sub(x, y, 0, yaw)
    p = 0.07
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = sx * (w / 2 - p / 2), sy * (L / 2 - p / 2)
            b.box(WOOD, S, cx - p / 2, cx + p / 2, cy - p / 2, cy + p / 2, 0.0, h, skip='-z')
    for zl in (0.32, 1.2):
        for sx in (-1, 1):
            b.box(WOOD, S, sx * (w / 2 - p / 2) - 0.025, sx * (w / 2 - p / 2) + 0.025, -L / 2 + p, L / 2 - p, zl - 0.14, zl, skip='-y+y')
        for sy in (-1, 1):
            b.box(WOOD, S, -w / 2 + p, w / 2 - p, sy * (L / 2 - p / 2) - 0.02, sy * (L / 2 - p / 2) + 0.02, zl - 0.14, zl + 0.12, skip='-x+x')
        b.box(UNDER, S, -w / 2 + p, w / 2 - p, -L / 2 + p, L / 2 - p, zl - 0.03, zl, skip='-x+x-y+y')
        b.box('bld_textile', S, -w / 2 + p + 0.02, w / 2 - p - 0.02, -L / 2 + p + 0.02, L / 2 - p - 0.02, zl, zl + 0.11)
        b.box('bld_textile', S, -w / 2 + p + 0.06, w / 2 - p - 0.06, L / 2 - p - 0.5, L / 2 - p - 0.08, zl + 0.11, zl + 0.2, skip='-z')
    # ladder rungs on one end
    for k in range(3):
        zr = 0.55 + k * 0.28
        b.box(WOOD, S, -w / 2 + p, w / 2 - p, -L / 2 + p / 2 - 0.02, -L / 2 + p / 2 + 0.02, zr, zr + 0.04, skip='-x+x')
    b.col('wood', S, -w / 2, w / 2, -L / 2, L / 2, 0.0, h)


def bench(b, F, x, y, w=1.4, yaw=0.0, mat=WOOD):
    S = F.sub(x, y, 0, yaw)
    b.box(mat, S, -w / 2, w / 2, -0.15, 0.15, 0.42, 0.46)
    for sx in (-1, 1):
        b.box(mat, S, sx * (w / 2 - 0.12) - 0.03, sx * (w / 2 - 0.12) + 0.03, -0.12, 0.12, 0.0, 0.42, skip='-z+z')
    b.col('wood', S, -w / 2, w / 2, -0.15, 0.15, 0.0, 0.46)


def crate(b, F, x, y, w, d, h, yaw=0.0, mat='bld_wood_paint', z=0.0, col=True):
    S = F.sub(x, y, z, yaw)
    b.box(mat, S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h, skip='-z')
    # lid battens / rope handles
    b.box(WOOD if mat != WOOD else UNDER, S, -w / 2 - 0.012, w / 2 + 0.012, -0.03, 0.03, h - 0.06, h - 0.02, skip='-z')
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def rifle(b, S, x, y, z0, lean=0.12):
    """Kbk wz. 29 standing in a rack: stock, fore-end and barrel, leaning back a little."""
    from mathutils import Matrix
    rot = Matrix.Rotation(lean, 3, 'X')
    base = S.p(x, y, z0)
    up = S.dir(0, math.sin(lean), math.cos(lean))
    R = Matrix((S.ux, S.uy, Vector((0, 0, 1)))).transposed() @ rot
    b.obox(WOOD, base + up * 0.18, (0.05, 0.11, 0.36), R)
    b.obox(WOOD, base + up * 0.66, (0.04, 0.05, 0.62), R)
    b.obox(IRON, base + up * 1.08, (0.018, 0.02, 0.24), R)


def rifle_rack(b, F, x, y, yaw=0.0, n=6, w=1.5):
    S = F.sub(x, y, 0, yaw)
    b.box(WOOD, S, -w / 2, w / 2, 0.16, 0.2, 0.0, 1.35, skip='-z')
    b.box(WOOD, S, -w / 2, w / 2, -0.12, 0.2, 0.0, 0.12)
    b.box(WOOD, S, -w / 2, w / 2, -0.04, 0.16, 1.05, 1.12)
    for sx in (-1, 1):
        b.box(WOOD, S, sx * w / 2 - 0.03, sx * w / 2 + 0.03, -0.12, 0.2, 0.0, 1.35, skip='-z')
    for i in range(n):
        if i == 2:
            continue                           # one rifle out with its owner
        rifle(b, S, -w / 2 + 0.15 + (w - 0.3) * i / (n - 1), -0.04, 0.12)
    b.col('wood', S, -w / 2, w / 2, -0.12, 0.2, 0.0, 1.35)


def ckm(b, F, x, y, z_axis, yaw=0.0):
    """Ckm wz. 30 (Polish water-cooled Browning) on its tripod, muzzle toward -y of its frame."""
    S = F.sub(x, y, 0.0, yaw)
    za = z_axis
    b.cyl(IRON, S.p(0, -0.06, za), S.p(0, -0.92, za), 0.058, segs=8)                    # water jacket
    b.cyl(IRON, S.p(0, -0.92, za), S.p(0, -0.97, za), 0.042, segs=8, caps=(False, True))  # jacket front cap
    b.cyl(IRON, S.p(0, -0.97, za), S.p(0, -1.1, za), 0.016, segs=6)                     # barrel / muzzle booster
    b.cyl(IRON, S.p(0, -0.15, za + 0.058), S.p(0, -0.15, za + 0.1), 0.018, segs=6)      # filler plug
    b.box(IRON, S, -0.06, 0.06, -0.06, 0.38, za - 0.085, za + 0.065)                     # receiver
    b.box(IRON, S, -0.06, 0.06, -0.06, 0.3, za + 0.065, za + 0.08, skip='-z')            # top cover
    b.box(IRON, S, -0.035, 0.035, 0.38, 0.48, za - 0.07, za + 0.03, skip='-y')           # back plate
    b.box(WOOD, S, -0.02, 0.02, 0.44, 0.52, za - 0.16, za - 0.04, skip='+z')             # spade grip
    b.box(IRON, S, 0.06, 0.1, 0.02, 0.14, za - 0.02, za + 0.04, skip='-x')               # feed block
    b.box(WOOD, S, 0.1, 0.36, -0.04, 0.16, za - 0.24, za - 0.04)                         # 250-round box
    b.box(IRON, S, -0.05, 0.05, 0.0, 0.14, za - 0.22, za - 0.085, skip='+z')             # cradle
    b.cyl(IRON, S.p(0, 0.07, za - 0.22), S.p(0, 0.07, za - 0.32), 0.05, segs=6, caps=(False, True))  # pintle head
    for (lx, ly) in ((0.0, -0.75), (-0.5, 0.48), (0.5, 0.48)):
        p0 = S.p(0, 0.07, za - 0.3)
        p1 = S.p(lx, ly, 0.0)
        b.cyl(IRON, p0, p1, 0.024, segs=4, caps=(False, False))
        b.box(IRON, S, lx - 0.05, lx + 0.05, ly - 0.05, ly + 0.05, 0.0, 0.02, skip='-z')
    b.cyl(IRON, S.p(-0.19, 0.22, 0.45), S.p(0.19, 0.22, 0.45), 0.012, segs=4, caps=(False, False))  # traversing bar
    b.col('steel', S, -0.12, 0.12, -1.1, 0.52, za - 0.3, za + 0.1)


def lamp(b, x, y, z_ceiling):
    """Enamelled pendant lamp: flex, holder and a shallow conical shade (white enamel, dark rim)."""
    zt = z_ceiling
    b.cyl(IRON, (x, y, zt), (x, y, zt - 0.45), 0.006, segs=4, caps=(False, False))
    b.cyl(IRON, (x, y, zt - 0.45), (x, y, zt - 0.55), 0.025, segs=6, caps=(False, True))
    k = 10
    r0, r1, z0, z1 = 0.04, 0.2, zt - 0.5, zt - 0.6
    for i in range(k):
        a, c = 2 * math.pi * i / k, 2 * math.pi * (i + 1) / k
        q = [(x + math.cos(a) * r0, y + math.sin(a) * r0, z0), (x + math.cos(c) * r0, y + math.sin(c) * r0, z0),
             (x + math.cos(c) * r1, y + math.sin(c) * r1, z1), (x + math.cos(a) * r1, y + math.sin(a) * r1, z1)]
        b.poly('bld_window_frame', q, normal=(math.cos(a) + math.cos(c), math.sin(a) + math.sin(c), 0.9))
        b.poly('bld_window_frame', q, normal=(-(math.cos(a) + math.cos(c)), -(math.sin(a) + math.sin(c)), -0.9))


def stool(b, F, x, y, h=0.48):
    S = F.sub(x, y, 0.0)
    b.box(WOOD, S, -0.18, 0.18, -0.18, 0.18, h - 0.04, h)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box(WOOD, S, sx * 0.13 - 0.02, sx * 0.13 + 0.02, sy * 0.13 - 0.02, sy * 0.13 + 0.02, 0.0, h - 0.04, skip='-z+z')
    b.col('wood', S, -0.18, 0.18, -0.18, 0.18, 0.0, h)


def telephone(b, F, x, y, z, yaw=0.0):
    """Wall telephone (field exchange line to the depot's command post) on the wall facing +y."""
    S = F.sub(x, y, z, yaw)
    b.box(WOOD, S, -0.12, 0.12, 0.0, 0.11, 0.0, 0.32, skip='-y')
    b.box(IRON, S, -0.13, -0.09, 0.11, 0.16, 0.18, 0.3)
    b.box(IRON, S, 0.12, 0.15, 0.03, 0.07, 0.12, 0.2, skip='-x')


# ---- building --------------------------------------------------------------------------------------
def build(damaged=False):
    """The guardhouse, or (damaged=True) its battle-damaged variant pl_wartownia_damaged: same footprint,
    front, doors, cover points and rooms, so maps can swap one for the other. The concrete shell held
    (as the Westerplatte guardhouses did): two shell breaches through the 0.9 m walls with the torn
    reinforcement, heavy scarring and pocking, the roof holed by the kit's damage (battens and rafters
    showing, fallen tiles), gutters hanging, nearly every pane gone, concrete lumps and plaster below."""
    global DM
    DM = B.Damage('heavy', seed=39, collapse=False, holes=0, roof=2.4, roof_size=1.45, glass=0.95, doors=0.0,
                  rubble=0, inside=False) if damaged else None
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=31)
    F0 = b.F
    sides = openings()
    frames, ops_by_side, fits = {}, {}, []
    breaches = []
    # --- exterior walls: ground floor part (plaster outside, dado + plaster inside), attic knee wall
    for side, (p0, p1) in SIDES.items():
        long_side = side in ('front', 'back')
        caps = (True, True) if long_side else (False, False)
        ops = []
        for o in sides[side]:
            uc = U(side, o['c'])
            if o['kind'] == 'embrasure':
                hw, zb, zt = emb_rect(0)
                op = B.Opening('embrasure', uc - hw, uc + hw, zb, zt, reveal_mat=CONC, reveal_mat_in=CONC, frame_y=0.2, sill_mat=CONC)
            else:
                zb = o.get('sill', 0.0)
                kw = dict(frame_y=0.12 if o['kind'] == 'window' else 0.1)
                if o['kind'] == 'door':
                    kw['sill_mat'] = PLINTH
                op = B.Opening(o['kind'], uc - o['w'] / 2, uc + o['w'] / 2, zb, zb + o['h'], **kw)
            op.spec = o
            ops.append(op)
        hls = breach_plan(side) if damaged else []
        hops = [hl['op'] for hl in hls]
        F = B.wall(b, p0, p1, T, -0.6, H1, ops + hops, out=WALL, inn=INNER, caps=caps, top=False, out_from=PL_TOP,
                   in_from=0.0, col='concrete')
        breaches += [(F, hl) for hl in hls]
        B.wall(b, p0, p1, T, H1, ZWT, [], out=WALL, inn=CONC, caps=caps, top=True, col='concrete')
        L = F.length
        dado(b, F, L, ops + hops, T, 1, u0=T, u1=L - T)
        frames[side] = F
        ops_by_side[side] = ops + hops
        # plinth band (grey cement plaster) with the doorway
        pr = 0.04
        dvec = Vector((p1[0] - p0[0], p1[1] - p0[1], 0)).normalized()
        nout = Vector((dvec.y, -dvec.x, 0))
        ext = pr if long_side else 0.0
        q0 = Vector((p0[0], p0[1], 0)) + nout * pr - dvec * ext
        q1 = Vector((p1[0], p1[1], 0)) + nout * pr + dvec * ext
        pops = [B.Opening(o.kind, o.u0 + ext, o.u1 + ext, o.zb, o.zt, reveal_mat=PLINTH, sill_mat=PLINTH) for o in ops if o.zb < PL_TOP]
        Fp = B.wall(b, (q0.x, q0.y), (q1.x, q1.y), pr, -0.6, PL_TOP, pops, out=PLINTH, inn=None, caps=(long_side, long_side), col=None,
                    inner=False)
        texture_spalls(b, F, L, PL_TOP, ZWT - 0.3, ops + hops, WALL)
        texture_spalls(b, Fp, Fp.length, 0.0, PL_TOP, pops, PLINTH)
        for o in ops:
            fits.append((side, F, o))
    # --- fittings
    for side, F, o in fits:
        s = o.spec
        if o.kind == 'window':
            glass = s.get('glass', True)
            B.window(b, F, o.u0, o.u1, o.zb, o.zt, T, style=s.get('style', 'cross'), surround=s.get('surround'),
                     glass=(glass is True), cover_z=None, bars=1, transom=0.3, inner_sill=None, damage=DM)
            if s.get('cover'):
                # firing position: on the cross lane for the side windows, a little back from the front one
                b.cover(F, (o.u0 + o.u1) / 2, T + s.get('cover_depth', 0.55), 0.0)
            if glass == 'broken':
                # a few shards left in the lower casements
                for (a0, a1) in ((o.u0 + 0.12, (o.u0 + o.u1) / 2 - 0.05), ((o.u0 + o.u1) / 2 + 0.05, o.u1 - 0.12)):
                    zg = o.zb + 0.15
                    b.fpoly(B.GLASS, F, [(a0, 0.14, zg), (a1, 0.14, zg), (a0 + 0.08, 0.14, zg + 0.32)], (0, -1, 0))
            steel_shutters(b, F, o.u0, o.u1, o.zb, o.zt, closed=s.get('closed', False))
            if s.get('surround'):
                surround_spalls(b, F, o.u0, o.u1, o.zb, o.zt)
            reveal_spalls(b, F, o, 0.12)
        elif o.kind == 'door':
            B.door(b, F, o.u0, o.u1, o.zb, o.zt, T, leaves=2, leaf='bld_wood_paint', frame='bld_window_frame',
                   panels=(1, [1.0, 1.5, 0.9]), opens=(88, 84), marker=True)
            reveal_spalls(b, F, o, 0.1)
        elif o.kind == 'embrasure':
            embrasure(b, F, (o.u0 + o.u1) / 2)
            if s.get('cover'):
                b.cover(F, (o.u0 + o.u1) / 2, T + 0.55, 0.0)
    # --- floors: ground slab (boards in the guard room, concrete elsewhere), concrete ceiling with the
    #     stair hole (plastered soffit, concrete attic floor)
    B.slab(b, IX0, IX1, IY0, IY1, 0.0, 0.6, top=CONC, regions=[((IX0, PLX - PT / 2, IY0, IY1), 'bld_floor_boards')],
           bottom=None, col='concrete')
    B.slab(b, IX0, IX1, IY0, IY1, ZA, ZA - H1, holes=[HOLE], top=CONC, bottom=INNER, edge=CONC, col='concrete')
    interior(b)
    main_roof(b)
    dormer(b)
    porch(b, frames['front'])
    attic(b)
    damage(b, frames, ops_by_side)
    if damaged:
        for (F, hl) in breaches:
            breach_draw(b, F, hl)
            rng = B._rng(int(hl['u'] * 313) + 5)
            # thrown out: most of it inside (the shell came from outside), some fell back outside
            # (MG room: kept short of the ckm tripod, whose right rear leg stands 0.9 m from the wall)
            reach = 0.75 if hl['side'] == 'right' else 1.05
            concrete_debris(b, F, hl['u'], T + 0.12, T + reach, 0.62, 30, rng)
            concrete_debris(b, F, hl['u'], -0.25, -0.9, 0.55, 12, rng)
        DM.finish(b)
    return b, frames


def interior(b):
    F0 = b.F
    # hall walls with the doors (guard room and MG room doors face each other at DOOR_Y), store door
    Fl = pwall(b, PLX, IY0, PLX, IY1, [(DOOR_Y - IY0, 1.2, 2.15)])
    Fr = pwall(b, PRX, IY1, PRX, IY0, [(IY1 - DOOR_Y, 1.2, 2.15), (IY1 - 2.25, 0.9, 2.05)])
    Fm = pwall(b, IX1, PMY, PRX + PT / 2, PMY, [])
    # guard room door: two panelled leaves open into the guard room (frame y: +y of Fl is toward -x?)
    B.door(b, Fl, DOOR_Y - IY0 - 0.6, DOOR_Y - IY0 + 0.6, 0.0, 2.15, PT, leaves=2, fy=0.1, fd=0.1, frame=WOOD, leaf=WOOD,
           panels=(1, [1.0, 1.4]), opens=(95, 95), swing=1, marker=True)
    # MG room: steel double door
    B.door(b, Fr, IY1 - DOOR_Y - 0.6, IY1 - DOOR_Y + 0.6, 0.0, 2.15, PT, leaves=2, fy=0.1, fd=0.1, frame=IRON, leaf=IRON,
           panels=(1, [1.0, 1.0]), opens=(93, 93), swing=1, handle=None, marker=True)
    B.interior_door(b, Fr, IY1 - 2.25, wd=0.9, hd=2.05, t=PT, open_deg=85, swing=1, hinge='left')
    # stair to the attic (wooden, steep), rising toward the front along the left hall wall
    Fs = B.Frame((ST_X1, ST_FOOT, 0.0), math.pi)
    B.stairs(b, Fs, 0.0, ST_X1 - ST_X0, 0.0, NR, RISE, GOING, 0.0, tread='bld_floor_boards', side='bld_wood_paint',
             rail=WOOD, open_side='-x')
    # --- guard room (x IX0..-1.55): bunks at the back, table under the second left window, stove,
    #     rifle rack by the hall door, telephone
    gx1 = PLX - PT / 2
    bunk(b, F0, IX0 + 0.43, 2.55, 0.0)
    bunk(b, F0, gx1 - 0.43, 2.55, 0.0)
    B.table(b, F0, IX0 + 0.75, 0.95, w=1.3, d=0.72, yaw=math.pi / 2)
    bench(b, F0, IX0 + 0.75 + 0.62, 0.95, w=1.3, yaw=math.pi / 2)
    bench(b, F0, IX0 + 0.22, 0.95, w=1.2, yaw=math.pi / 2)
    B.tiled_stove(b, F0, gx1 - 0.33, 0.35, yaw=-math.pi / 2, w=0.7, d=0.58, h=2.2)
    rifle_rack(b, F0, PLX + PT / 2 + 0.2, -2.88, yaw=math.pi / 2, w=1.3)   # in the hall by the guard room door
    telephone(b, F0, gx1, -0.15, 1.35, yaw=math.pi / 2)
    # --- MG room (x 1.55..IX1, y IY0..0.6): ckm at the front embrasure, ammunition boxes
    mx0 = PRX + PT / 2
    ckm(b, F0, 3.1, IY0 + 1.1, 1.02)
    for (cx, cy, yw, zz) in ((IX1 - 0.4, 0.3, 0.0, 0.0), (IX1 - 0.95, 0.33, 0.1, 0.0), (IX1 - 0.55, 0.3, -0.06, 0.3),
                             (mx0 + 0.45, 0.32, 0.0, 0.0)):
        crate(b, F0, cx, cy, 0.5, 0.32, 0.3, yaw=yw, z=zz, col=(zz == 0.0))
    b.col('wood', F0, IX1 - 1.2, IX1, 0.12, PMY - PT / 2, 0.0, 0.6)
    stool(b, F0, 3.95, IY0 + 1.75)        # beside the gunner, clear of the tripod's rear legs
    # --- store (x 1.55..IX1, y 0.9..IY1): shelves with boxes, stacked ammunition crates, water barrel
    sy0 = PMY + PT / 2
    B.shelves(b, F0, 3.05, IY1 - 0.21, w=2.4, d=0.38, h=2.0, n=4, seed=9)
    for (cx, cy, zz) in ((IX1 - 0.3, sy0 + 0.45, 0.0), (IX1 - 0.3, sy0 + 0.45, 0.3), (IX1 - 0.3, sy0 + 1.0, 0.0),
                         (IX1 - 0.85, sy0 + 0.35, 0.0)):
        crate(b, F0, cx, cy, 0.32, 0.5, 0.3, yaw=0.0, z=zz, col=False)
    b.col('wood', F0, IX1 - 1.05, IX1, sy0 + 0.1, sy0 + 1.25, 0.0, 0.6)
    b.cyl(WOOD, (mx0 + 0.4, sy0 + 0.45, 0.0), (mx0 + 0.4, sy0 + 0.45, 0.85), 0.27, segs=10, caps=(False, True))
    for zz in (0.12, 0.73):
        b.cyl(IRON, (mx0 + 0.4, sy0 + 0.45, zz), (mx0 + 0.4, sy0 + 0.45, zz + 0.04), 0.275, segs=10, caps=(False, False))
    b.col('wood', F0, mx0 + 0.13, mx0 + 0.67, sy0 + 0.18, sy0 + 0.72, 0.0, 0.85)
    for (lx, ly) in ((-3.1, -1.4), (-3.1, 2.0), (0.45, -2.2), (0.6, 2.3), (3.1, -1.6), (3.1, 2.25)):
        lamp(b, lx, ly, H1)
    # --- hall: telephone over a bench by the MG room door
    telephone(b, F0, PRX - PT / 2, -2.6, 1.35, yaw=math.pi / 2)
    bench(b, F0, PRX - PT / 2 - 0.17, -2.75, w=1.2, yaw=math.pi / 2)


def porch(b, Ff):
    """Small porch: concrete platform with a step, two posts, a gabled tiled roof with a boarded gable."""
    u = lambda x: x - X0  # noqa: E731
    pw, pd = 1.5, 1.3                  # half width, depth from the wall
    b.box(CONC, Ff, u(-pw), u(pw), -pd, 0.0, -0.6, -0.03, skip='+y')
    b.col('concrete', Ff, u(-pw), u(pw), -pd, 0.0, -0.6, -0.03)
    B.steps(b, Ff, u(-1.1), u(1.1), -pd, 1, rise=0.17, going=0.3, z_top=-0.2, mat=CONC)
    zp = 2.45                          # top of the posts / eave beams
    yp = -pd + 0.18
    for sx in (-1, 1):
        xp = u(sx * (pw - 0.17))
        b.box(WOOD, Ff, xp - 0.07, xp + 0.07, yp - 0.07, yp + 0.07, -0.03, zp, skip='-z')
        b.box(CONC, Ff, xp - 0.1, xp + 0.1, yp - 0.1, yp + 0.1, -0.03, 0.08, skip='-z')
        b.col('wood', Ff, xp - 0.07, xp + 0.07, yp - 0.07, yp + 0.07, -0.03, zp)
        # eave beam from the post back to the wall, with a brace
        b.box(WOOD, Ff, xp - 0.07, xp + 0.07, yp - 0.12, 0.0, zp, zp + 0.16, skip='+y')
        S = Ff.sub(xp, yp, 0)
        p0, p1 = S.p(0, 0.07, zp - 0.5), S.p(0, 0.55, zp)
        d = p1 - p0
        b.obox(WOOD, (p0 + p1) / 2, (0.07, 0.07, d.length), d.to_track_quat('Z', 'X').to_matrix())
    # tie beam across the front
    b.box(WOOD, Ff, u(-pw) + 0.05, u(pw) - 0.05, yp - 0.07, yp + 0.07, zp, zp + 0.16)
    # gable roof (ridge along y, toward the wall), boarded front gable
    pp = 35.0
    tp = math.tan(math.radians(pp))
    th = 0.11 / math.cos(math.radians(pp))
    ov = 0.22
    xe = pw + ov - 0.17                # eave edge half width
    ze = zp + 0.16 + th - (xe - (pw - 0.17)) * tp
    zr = ze + xe * tp
    yfr = -pd - 0.12
    for sx in (-1, 1):
        top = [Ff.p(u(0), yfr, zr), Ff.p(u(sx * xe), yfr, ze), Ff.p(u(sx * xe), 0.0, ze), Ff.p(u(0), 0.0, zr)]
        b.poly(TILES, top, normal=(sx * tp, 0, 1))
        b.poly(UNDER, [p - Vector((0, 0, th)) for p in top], normal=(-sx * tp, 0, -1))
        b.poly(FASCIA, [top[0], top[1], top[1] - Vector((0, 0, th)), top[0] - Vector((0, 0, th))], normal=(0, -1, 0))
        b.poly(FASCIA, [top[1], top[2], top[2] - Vector((0, 0, th)), top[1] - Vector((0, 0, th))], normal=(sx, 0, 0))
    arc = (-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi)
    b.cyl(TILES, Ff.p(u(0), yfr - 0.02, zr - 0.02), Ff.p(u(0), 0.0, zr - 0.02), 0.09, segs=4, arc=arc, caps=(True, False))
    # boarded gable triangle over the tie beam
    zg0 = zp + 0.16
    xg = pw - 0.17
    b.fpoly(UNDER, Ff, [(u(-xg), yp, zg0), (u(xg), yp, zg0), (u(0), yp, zg0 + xg * tp)], (0, -1, 0))
    b.fpoly(UNDER, Ff, [(u(-xg), yp + 0.02, zg0), (u(0), yp + 0.02, zg0 + xg * tp), (u(xg), yp + 0.02, zg0)], (0, 1, 0))
    b.col('wood', Ff, u(-xe), u(xe), yfr, 0.0, zp, zr)
    # lamp over the door
    b.box(IRON, Ff, u(0) - 0.04, u(0) + 0.04, -0.25, 0.0, 2.48, 2.52, skip='+y')
    b.cyl(IRON, Ff.p(u(0), -0.25, 2.5), Ff.p(u(0), -0.25, 2.36), 0.09, segs=8, caps=(False, False))
    b.cyl(B.GLASS, Ff.p(u(0), -0.25, 2.36), Ff.p(u(0), -0.25, 2.26), 0.06, segs=8, caps=(False, True))


def attic(b):
    """Attic: chimney stack, railing round the stair hole, wall plates and rafters, the observation post."""
    FA = B.Frame((0, 0, ZA))
    # chimney from the guard-room stove: stack on the attic floor through the roof
    cx, cy = PLX - PT / 2 - 0.33, 0.35
    zr = max(slope_z(k, cx, cy) for k in ('left', 'back'))
    B.chimney(b, cx, cy, 0.5, 0.5, ZA, ZR + 0.65, mat='bld_brick_red')
    # railing round the stair hole (open at the stair head)
    x0, x1, y0, y1 = HOLE
    B.balustrade(b, b.F, [(x1 + 0.04, y0 + 0.05), (x1 + 0.04, y1 + 0.04), (x0 - 0.04, y1 + 0.04), (x0 - 0.04, y0 + 0.4)], ZA,
                 rail=WOOD, spacing=0.9)
    # wall plates (murlata) on the knee walls
    for (a0, a1, c0, c1) in ((X0 + 0.25, X1 - 0.25, Y0 + T - 0.2, Y0 + T - 0.04), (X0 + 0.25, X1 - 0.25, Y1 - T + 0.04, Y1 - T + 0.2),
                             (X0 + T - 0.2, X0 + T - 0.04, Y0 + T, Y1 - T), (X1 - T + 0.04, X1 - T + 0.2, Y0 + T, Y1 - T)):
        if a0 < -DWO < a1 and c0 < Y0 + T:
            for (s0, s1) in ((a0, -DWO), (DWO, a1)):
                b.box(UNDER, b.F, s0, s1, c0, c1, ZWT, ZWT + 0.14, skip='-z')
            continue
        b.box(UNDER, b.F, a0, a1, c0, c1, ZWT, ZWT + 0.14, skip='-z')
    # rafters under the front and back slopes and the hips, a ridge beam and collar ties
    from mathutils import Matrix
    rd = 0.14

    def rafter(p0, p1, w=0.08):
        d = p1 - p0
        R = d.to_track_quat('X', 'Z').to_matrix()
        b.obox(UNDER, (p0 + p1) / 2, (d.length, w, rd), R)

    def under(kind, x, y):
        return slope_z(kind, x, y) - VT - rd / 2

    xs = [-4.4, -3.3, -2.2, 2.2, 3.3, 4.4]
    for x in xs:
        ya, yb = Y0 + 0.3, -max(0.0, abs(x) - RX1) - 0.02
        if abs(x) < DWO + 0.2:
            continue
        rafter(Vector((x, ya, under('front', x, ya))), Vector((x, yb, under('front', x, yb))))
        rafter(Vector((x, -ya, under('back', x, -ya))), Vector((x, -yb, under('back', x, -yb))))
    for x in (-1.0, 0.0, 1.0):
        ya = Y1 - 0.3
        rafter(Vector((x, ya, under('back', x, ya))), Vector((x, 0.02, under('back', x, 0.02))))
    for (cx_, cy_) in ((X0 + 0.3, Y0 + 0.3), (X1 - 0.3, Y0 + 0.3), (X1 - 0.3, Y1 - 0.3), (X0 + 0.3, Y1 - 0.3)):
        k = 'front' if cy_ < 0 else 'back'
        rx = RX0 if cx_ < 0 else RX1
        za = slope_z(k, cx_, cy_) - VT - rd / 2
        rafter(Vector((cx_, cy_, za)), Vector((rx, 0.0, ZR - VT - rd / 2)), w=0.1)
    rafter(Vector((RX0 - 0.1, 0.0, ZR - VT - rd / 2)), Vector((RX1 + 0.1, 0.0, ZR - VT - rd / 2)), w=0.12)
    zc = ZA + 2.35
    for x in (-2.2, 2.2):
        ya = EY0 + (zc + VT + rd - ZE) / TM
        b.box(UNDER, b.F, x - 0.04, x + 0.04, ya, -ya, zc - 0.14, zc)
    # observation post at the dormer window: stool, ammunition box, field telephone, sandbag-like
    stool(b, FA, 0.88, Y0 + T + 0.5, h=0.5)
    crate(b, FA, -1.05, Y0 + T + 0.45, 0.32, 0.5, 0.3, yaw=0.1)
    telephone(b, FA, -0.65, Y0 + T, 0.55, yaw=0.0)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    b, frames = build(damaged=damaged)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        B.build_meshes(b)
    else:
        B.export(b, path=out_path, budget=22000 if damaged else 12000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        B.previews(b, out, size=(W, D, ZR), levels=[0.0, ZA], only=only, interiors=[
            ('hall', (0.6, -3.3, 1.65), (-0.6, 2.0, 1.4)),
            ('guardroom', (-1.9, -3.2, 1.7), (-3.8, 2.0, 0.9)),
            ('guardroom_back', (-2.6, 3.2, 1.7), (-3.2, -3.0, 1.0)),
            ('mgroom', (1.9, 0.2, 1.6), (3.4, -3.6, 0.9)),
            ('store', (1.75, 2.3, 1.6), (4.4, 1.2, 0.8)),
            ('attic', (-0.8, 2.0, ZA + 1.65), (0.0, -4.5, ZA + 1.2)),
            ('attic_back', (0.3, -3.0, ZA + 1.65), (-1.0, 3.0, ZA + 0.8)),
            ('stairhead', (-0.75, -2.2, ZA + 1.6), (-0.75, 2.0, ZA - 1.0)),
        ])
        cam = bpy.context.scene.camera
        sun = bpy.data.objects.get('sun')
        extra = [
            ('closeup_embrasure', (3.6, -7.2, 1.3), (3.1, -4.5, 1.0), 32),
            ('closeup_embrasure_side', (8.3, -1.6, 1.3), (5.5, -1.05, 1.0), 32),
            ('closeup_dormer', (1.8, -8.5, 4.6), (0.0, -4.5, 4.9), 35),
            ('closeup_porch', (-2.4, -8.0, 1.7), (0.0, -4.8, 1.6), 30),
            ('closeup_corner', (-7.6, -6.8, 3.4), (-5.5, -4.5, 3.6), 30),
            ('int_mg_embrasure', (3.1, -1.2, 1.4), (3.1, -4.0, 1.0), 24),
            ('int_window_shutters', (-3.0, -1.6, 1.6), (-3.0, -4.2, 1.4), 24),
            ('int_dormer_view', (0.0, -2.5, ZA + 1.64), (0.0, -6.0, ZA + 1.1), 24),
            ('aerial', (14.0, -16.0, 16.0), (0.0, 0.0, 3.0), 30),
        ]
        if damaged:
            extra += [
                ('breach_right', (8.0, -4.2, 1.6), (5.5, -2.9, 1.9), 30),
                ('breach_left', (-8.0, -1.6, 1.5), (-5.5, -2.8, 1.9), 30),
                ('int_breach_right', (1.9, -1.4, 1.5), (4.6, -2.9, 1.4), 26),
                ('int_breach_left', (-1.9, -1.0, 1.5), (-4.6, -2.8, 1.3), 26),
                ('roof_back', (2.0, 13.0, 9.0), (0.0, 1.5, 5.0), 30),
            ]
        for (name, loc, tgt, lens) in extra:
            if only and name not in only:
                continue
            B.shot(cam, os.path.join(out, name + '.png'), loc, tgt, lens=lens, sun=sun)
