"""pl_station - small railway station (PKP) of a Polish town near the western border, as in September 1939.

A two-storey building of red facing brick of about 1910, taken over and kept by the Polish State Railways
(PKP) after 1919: 18 x 9 m, stone plinth, cream plastered string course and crowning cornice, segmental
plaster window heads with keystones, a hipped roof of beaver-tail tiles (karpiowka) with two chimneys on the ridge. The street
(town) side has the main entrance with a fanlight; the platform side has a wooden canopy on brackets
(daszek peronowy) the length of the building, with a fretwork valance (lambrekin), a boarded soffit and a
sheet-steel cover, a hanging double-sided platform clock and the station name board (black letters on a
white board, as PKP used) on the facade and both gable ends. Concrete paving under the canopy.

Ground floor (floor 0.0, storey 3.6 m):
- waiting room (poczekalnia) in the middle, a through room from the street door to the platform door,
  benches with backs, a tiled stove, a timetable board and the ticket window (kasa) in the right wall;
- right: ticket and traffic office (kasa biletowa / dyzurny ruchu), its own door to the platform, the
  ticket desk under the ticket window, the dispatcher's desk with telephone and telegraph, ticket cabinet,
  cupboard and tiled stove;
- left, platform side: baggage room (przechowalnia bagazu) with a platform door, a door from the waiting
  room, counter, shelves with luggage, decimal scale and trunks;
- left, street side: the stair hall of the station master's flat with its own door in the left gable and
  a dog-leg stair (schody dwubiegowe) of 2 x 10 risers (0.18 m rise, 0.26 m treads, about 35 degrees) with
  a half landing at 1.8 m against the gable wall, a plastered spine wall between the flights and a boarded
  closet under the upper flight.
First floor (3.6 m): station master's flat (mieszkanie zawiadowcy stacji): hall with the stairwell railing,
living room (tiled stove, table, four chairs, wardrobe, sideboard), bedroom (bed, wardrobe, stove, chair),
kitchen (coal range, table, chairs, dresser).

Historical notes (from general knowledge of period stations, not a survey of one building): Prussian-built
brick stations of this size stood in the towns of Wielkopolska taken over by PKP in 1919-1920; the
platform canopy on timber brackets with a sawn valance, the separate flat for the station master upstairs,
the ticket window between waiting room and office and the black-on-white name boards are typical. The
station name BORKOWO is invented (the battle's town is fictional).

The ground floor sits at grade (the game puts the floor 0.03 m above the highest ground under the
footprint), so the stone plinth is a low band (0.22 m) and the street and gable doors have a flush stone
threshold slab instead of steps.

AI notes: the game's 2 m navigation grid carves straight 3 m lanes through DOOR_ points; it picks the
door's axis from its position in the footprint, and the canopy makes the footprint deep, so the front and
platform doors are kept within |x| < 5.2 m. Every ground-floor room has its own outside door (street,
platform or gable), so every COVER_ point at a ground-floor window can be reached. Every ground-floor
window has a COVER_ point (the game finds its firing direction by probing the colliders); upper-floor
windows have none (the AI navigates in 2D only).

    blender -b --factory-startup --python tools/blender/buildings/pl_station.py -- [--damaged] [--preview <dir>] [--only a,b] [--no-export]

--damaged builds and exports pl_station_damaged: the same station after the bombing of September 1939
(see damage_spec()): same footprint, front and doors, so a map can swap it for the intact one.

Frame: origin at the ground-floor floor level in the middle of the footprint, street front toward -Y,
platform toward +Y.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402

ID = 'pl_station'
NAME = 'BORKOWO'
W, D, T = 18.0, 9.0, 0.5
GF, FF = 3.6, 3.2                      # storey heights (floor to floor)
SLAB = 0.3
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
PA, PB = -3.0, 3.0                     # load-bearing cross walls (0.3 m): waiting room between them
PT = 0.3
PC = 0.0                               # stair hall / baggage room wall (0.15 m), left block
PA_IN, PB_IN = PA + PT / 2, PB - PT / 2  # waiting-room faces of the cross walls
# stair: along the baggage-room wall on the hall side, foot near the waiting room, rising toward the gable
# dog-leg stair (schody dwubiegowe) in the stair hall: 2 x 10 risers of 0.18 m, 0.26 m treads, a half
# landing at 1.8 m against the gable wall, a plastered spine wall with a sloping wooden cap between the
# flights and a boarded closet under the upper flight. Lower flight along the partition (y -1.075..-0.075)
# rising toward the gable, upper flight beside it (y -2.175..-1.175) rising back toward the waiting room.
# (A straight flight does not fit: the game's soldier is a 0.34 m radius cylinder that needs ~0.7 m clear
# at both ends of a flight.)
RISERS, GOING = 10, 0.26                 # per flight
RISE = GF / (2 * RISERS)
ST_FOOT = -4.5                           # first riser of the lower flight = last riser of the upper (x)
ST_TURN = ST_FOOT - (RISERS - 1) * GOING  # landing edge (x) = -6.84
SA = (PC - 0.075 - 1.0, PC - 0.075)      # lower flight strip (y)
SPINE = (SA[0] - 0.1, SA[0])             # spine wall (y)
SB = (SPINE[0] - 1.0, SPINE[0])          # upper flight strip (y)
HOLE = (-W / 2 + T, ST_FOOT, SB[0], PC - 0.075)
GD = -3.0                                # flat's door in the left gable (y)
# platform canopy
CX0, CX1 = -8.55, 8.55
CD = 2.8                                # depth from the back wall
CY0, CY1 = Y1, Y1 + CD
Z_IN, Z_OUT = 4.22, 3.8                 # canopy cover at the wall / at the outer edge
CTH = 0.15                              # cover + boarding thickness
BRICK = 'bld_brick_red'
TRIM = 'bld_plaster_cream'
WOOD = 'bld_door'                       # dark stained timber (brackets, beams, benches)
PAINT = 'bld_window_frame'              # cream paint (valance, fascia, boards)
IRON = 'bld_iron'
TIN = 'bld_roof_tin'
INNER = 'bld_interior_plaster'
PLINTH = 0.22                           # top of the stone plinth band above the floor
PITCH, OVERHANG, RTHICK = 40.0, 0.55, 0.18   # roof (RTHICK: the kit's slab thickness, square to the slope)
DM = None                               # B.Damage of the variant being built (None: the intact station)

AX = (-7.0, -4.8, -1.9, 0.0, 1.9, 4.8, 7.0)     # street-front axes
BX = (-7.2, -4.6, -1.9, 0.0, 1.9, 4.6, 7.2)     # platform-side axes

GW = dict(kind='window', w=1.25, h=2.15, sill=0.9, storey=0, transom=0.28)
UW = dict(kind='window', w=1.15, h=1.55, sill=0.9, storey=1, transom=0.3)


def spec():
    front = [
        dict(GW, c=AX[0]), dict(GW, c=AX[1]), dict(GW, c=AX[2]),
        dict(kind='door', c=AX[3], w=1.6, h=3.0, storey=0, fan=0.62, leaves=2, glazed=True, panels=(1, [1.0, 1.4]),
             opens=(96, 92)),
        dict(GW, c=AX[4]), dict(GW, c=AX[5]), dict(GW, c=AX[6]),
    ] + [dict(UW, c=c, double=True) for c in AX]
    back = [
        dict(GW, c=BX[0]),
        dict(kind='door', c=BX[1], w=1.5, h=2.75, storey=0, leaves=2, panels=(2, [1.0, 1.0, 1.0]), opens=(94, 88)),
        dict(GW, c=BX[2]),
        dict(kind='door', c=BX[3], w=1.6, h=2.75, storey=0, fan=0.5, leaves=2, glazed=True, panels=(1, [1.0, 1.4]),
             opens=(92, 95)),
        dict(GW, c=BX[4]),
        dict(kind='door', c=BX[5], w=1.1, h=2.75, storey=0, fan=0.5, leaves=1, glazed=True, panels=(1, [1.0, 1.4]),
             open=95),
        dict(GW, c=BX[6]),
    ] + [dict(UW, c=c) for c in BX if c != 0.0]
    left = [
        dict(kind='door', c=GD, w=1.1, h=2.85, storey=0, fan=0.5, leaves=1, panels=(1, [1.0, 1.5]), open=92),
        dict(GW, c=2.0),
        dict(UW, c=-2.0), dict(UW, c=2.0),
    ]
    right = [
        dict(GW, c=-1.8), dict(GW, c=1.8),
        dict(UW, c=-1.8), dict(UW, c=1.8),
    ]
    return dict(
        w=W, d=D, t=T, storeys=[GF, FF], slab=SLAB,
        wall=BRICK, inner=INNER,
        plinth=dict(mat='bld_stone_plinth', top=PLINTH, proj=0.05),
        string=dict(mat=TRIM, levels=[1]),
        cornice=dict(mat=TRIM, proj=0.3),
        quoins=BRICK,
        # plastered eave soffit all round (cream, as the cornice); own roof colliders (roof_colliders())
        roof=dict(kind='hip', pitch=PITCH, overhang=OVERHANG, mat='bld_roof_tiles', under=TRIM, col=None,
                  downpipes=[(X0 + 0.2, Y0), (X1 - 0.2, Y0), (X0 + 0.2, Y1), (X1 - 0.2, Y1)]),
        openings=dict(front=front, back=back, left=left, right=right),
        ground=dict(top='bld_floor_boards', regions=[((PA_IN, PB_IN, IY0, IY1), 'bld_concrete'),
                                                     ((IX0, PA - PT / 2, IY0, IY1), 'bld_concrete')]),
        floors=[dict(holes=[HOLE], top='bld_floor_boards')],
        chimneys=[(PA, 0.0, 0.52, 0.52), (PB, 0.0, 0.52, 0.52)],
    )


# ------------------------------------------------------------------------------------------------
# small helpers
# ------------------------------------------------------------------------------------------------
def plate(b, mat, F, pts, x0, x1):
    """A flat piece cut to the outline pts [(y, z), ...] (frame y-z plane), thickness from x0 to x1."""
    b.fpoly(mat, F, [(x0, y, z) for (y, z) in pts], (-1, 0, 0))
    b.fpoly(mat, F, [(x1, y, z) for (y, z) in pts], (1, 0, 0))
    n = len(pts)
    cy = sum(p[0] for p in pts) / n
    cz = sum(p[1] for p in pts) / n
    for i in range(n):
        (ya, za), (yb, zb) = pts[i], pts[(i + 1) % n]
        ny, nz = (zb - za), -(yb - ya)
        my, mz = (ya + yb) / 2 - cy, (za + zb) / 2 - cz
        if ny * my + nz * mz < 0:
            ny, nz = -ny, -nz
        b.fpoly(mat, F, [(x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb)], (0, ny, nz))


def beam(b, mat, p0, p1, w, h, up=(0, 0, 1)):
    """Timber of section w x h between two points (w horizontal across, h in the vertical plane)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.to_track_quat('X', 'Z').to_matrix()
    b.obox(mat, (p0 + p1) / 2, (d.length, w, h), rot)


def pwall(b, x0, y0, x1, y1, z0, z1, t, ops, mat=INNER):
    """Interior wall centred on (x0, y0)-(x1, y1) with openings [(uc, w, zb, zt)] (u from (x0, y0))."""
    a, c = Vector((x0, y0, 0)), Vector((x1, y1, 0))
    dv = (c - a).normalized()
    nrm = Vector((dv.y, -dv.x, 0))
    p0, p1 = a + nrm * (t / 2), c + nrm * (t / 2)
    o = [B.Opening('door', uc - w / 2, uc + w / 2, zb, zt, reveal_mat=mat, reveal_mat_in=mat, frame_y=t / 2) for (uc, w, zb, zt) in ops]
    return B.wall(b, (p0.x, p0.y), (p1.x, p1.y), t, z0, z1, o, out=mat, inn=mat, caps=(False, False), top=False, col='brick')


def broken(F, u0, u1, z0, z1):
    """True if the collapsed corner of the damaged variant takes away any of the outer wall rectangle
    u0..u1, z0..z1 of wall frame F (fittings on it fell with the masonry: leave them out)."""
    return DM is not None and DM.c is not None and DM.cuts(F, u0, u1, z0, z1, y=T / 2)


def board(b, F, uc, zc, w, h, text, size, y=0.0, face=PAINT, edge=IRON, letters=IRON, depth=0.04):
    """Name board on a wall (frame F, outside -y): white painted board with a dark iron edge, letters."""
    if broken(F, uc - w / 2 - 0.05, uc + w / 2 + 0.05, zc - h / 2, zc + h / 2 + 0.05):
        return
    b.box(face, F, uc - w / 2, uc + w / 2, y - depth, y, zc - h / 2, zc + h / 2, skip='+y')
    e = 0.035
    for (a0, a1, c0, c1) in ((uc - w / 2 - e, uc + w / 2 + e, zc - h / 2 - e, zc - h / 2), (uc - w / 2 - e, uc + w / 2 + e, zc + h / 2, zc + h / 2 + e),
                             (uc - w / 2 - e, uc - w / 2, zc - h / 2, zc + h / 2), (uc + w / 2, uc + w / 2 + e, zc - h / 2, zc + h / 2)):
        b.box(edge, F, a0, a1, y - depth - 0.012, y, c0, c1, skip='+y')
    if text:
        B.text(b, F, text, uc, zc, y - depth - 0.003, letters, size=size)


def seg_lintel(b, F, u0, u1, zt, ext=0.1, h=0.12, rise=0.085, proud=0.035, segs=8, mat=TRIM):
    """Cement-plaster window head (Sturz) over an opening of the outer wall face (frame F, outside -y), as
    on the brick stations of the Prussian railways: flat underside on the opening head, segmental top
    (rise x span above the ends), a tapered keystone in the middle standing further out."""
    x0, x1 = u0 - ext, u1 + ext
    s = x1 - x0
    a, f = s / 2, rise * s
    R = (a * a + f * f) / (2 * f)
    uc = (x0 + x1) / 2
    zc = zt + h + f - R
    t0 = math.asin(a / R)
    ang = [-t0 + 2 * t0 * i / segs for i in range(segs + 1)]
    top = [(uc + R * math.sin(t), zc + R * math.cos(t)) for t in ang]
    y = -proud
    b.fpoly(mat, F, [(x0, y, zt), (x1, y, zt)] + [(u, y, z) for (u, z) in reversed(top)], (0, -1, 0))
    for i in range(segs):
        tm = (ang[i] + ang[i + 1]) / 2
        b.fpoly(mat, F, [(top[i][0], y, top[i][1]), (top[i + 1][0], y, top[i + 1][1]), (top[i + 1][0], 0.0, top[i + 1][1]),
                         (top[i][0], 0.0, top[i][1])], (math.sin(tm), 0, math.cos(tm)))
    b.fpoly(mat, F, [(x0, y, zt), (x0, 0.0, zt), (x0, 0.0, zt + h), (x0, y, zt + h)], (-1, 0, 0))
    b.fpoly(mat, F, [(x1, y, zt), (x1, 0.0, zt), (x1, 0.0, zt + h), (x1, y, zt + h)], (1, 0, 0))
    b.fpoly(mat, F, [(x0, y, zt), (x1, y, zt), (x1, 0.0, zt), (x0, 0.0, zt)], (0, 0, -1))
    # keystone: tapered, from the underside to 6 cm above the crown, 2 cm further out
    kb, kt, ky = 0.075, 0.1, -proud - 0.02
    zk = zt + h + f + 0.06
    pts = [(uc - kb, zt), (uc + kb, zt), (uc + kt, zk), (uc - kt, zk)]
    b.fpoly(mat, F, [(u, ky, z) for (u, z) in pts], (0, -1, 0))
    for (pa, pb) in zip(pts, pts[1:] + pts[:1]):
        nu, nz = (pb[1] - pa[1]), -(pb[0] - pa[0])
        if nu * ((pa[0] + pb[0]) / 2 - uc) + nz * ((pa[1] + pb[1]) / 2 - (zt + zk) / 2) < 0:
            nu, nz = -nu, -nz
        b.fpoly(mat, F, [(pa[0], ky, pa[1]), (pb[0], ky, pb[1]), (pb[0], 0.0, pb[1]), (pa[0], 0.0, pa[1])], (nu, 0, nz))


def arches(b, sh, sp):
    """A segmental plaster head over every opening of the outer walls."""
    to_u = {'front': lambda c: c - X0, 'right': lambda c: c - Y0, 'back': lambda c: X1 - c, 'left': lambda c: Y1 - c}
    for side, ops in sp['openings'].items():
        F = sh['frames'][side]
        for o in ops:
            uc = to_u[side](o['c'])
            zt = sh['levels'][o.get('storey', 0)] + o.get('sill', 0.0) + o['h']
            if broken(F, uc - o['w'] / 2 - 0.15, uc + o['w'] / 2 + 0.15, zt, zt + 0.35):
                continue
            seg_lintel(b, F, uc - o['w'] / 2, uc + o['w'] / 2, zt)


def frustum(b, mat, c, z0, z1, r0, r1, segs=10, inside=None, cap=False):
    """Cone frustum about a vertical axis through c (x, y): radius r0 at z0, r1 at z1 (a lamp shade).
    inside: material of the inner face."""
    pts = [(math.cos(2 * math.pi * i / segs), math.sin(2 * math.pi * i / segs)) for i in range(segs)]
    for i in range(segs):
        (ca, sa), (cb, sb) = pts[i], pts[(i + 1) % segs]
        q = [(c[0] + ca * r0, c[1] + sa * r0, z0), (c[0] + cb * r0, c[1] + sb * r0, z0), (c[0] + cb * r1, c[1] + sb * r1, z1),
             (c[0] + ca * r1, c[1] + sa * r1, z1)]
        # outward normal of the cone surface (radial part positive whichever way the frustum runs)
        k = 1.0 if z1 > z0 else -1.0
        nm = ((ca + cb) / 2 * (z1 - z0) * k, (sa + sb) / 2 * (z1 - z0) * k, (r0 - r1) * k)
        b.poly(mat, q, normal=nm)
        if inside:
            # inner face 4 mm inside the outer one (no coincident faces)
            qi = [(c[0] + (p[0] - c[0]) * (1 - 0.004 / max(0.02, math.hypot(p[0] - c[0], p[1] - c[1]))),
                   c[1] + (p[1] - c[1]) * (1 - 0.004 / max(0.02, math.hypot(p[0] - c[0], p[1] - c[1]))), p[2]) for p in q]
            b.poly(inside, qi, normal=(-nm[0], -nm[1], -nm[2]))
    if cap:
        b.poly(mat, [(c[0] + ca * r1, c[1] + sa * r1, z1) for (ca, sa) in pts], normal=(0, 0, 1))


def lantern(b, F, u, z_mount, reach=0.5):
    """Wall lamp (gooseneck arm with an enamel reflector shade and a bulb) on the outer face (frame F,
    outside -y) mounted at z_mount."""
    if broken(F, u - 0.15, u + 0.15, z_mount - 0.15, z_mount + 0.25):
        return
    b.box(IRON, F, u - 0.06, u + 0.06, -0.025, 0.0, z_mount - 0.12, z_mount + 0.12, skip='+y')
    pts = []
    for i in range(7):
        t = i / 6
        a = t * math.pi / 2
        pts.append(F.p(u, -0.025 - reach * math.sin(a) * 0.9 - reach * 0.1 * t, z_mount + 0.18 * math.sin(math.pi * t) * 0.8 + 0.0 * t))
    for p0, p1 in zip(pts, pts[1:]):
        b.cyl(IRON, p0, p1, 0.014, segs=5, caps=(False, False))
    end = pts[-1]
    b.cyl(IRON, end, end - Vector((0, 0, 0.12)), 0.014, segs=5, caps=(False, False))
    zs = end.z - 0.12
    b.cyl(IRON, (end.x, end.y, zs + 0.03), (end.x, end.y, zs - 0.02), 0.035, segs=8, caps=(True, True))
    frustum(b, IRON, (end.x, end.y), zs - 0.02, zs - 0.13, 0.05, 0.2, segs=12, inside='bld_plaster_white')
    b.cyl(B.GLASS, (end.x, end.y, zs - 0.03), (end.x, end.y, zs - 0.12), 0.04, segs=8, caps=(False, True))


def dado(b, segs, h=0.85, mat='bld_wood_paint', cap=WOOD, th=0.02):
    """Painted board wainscot (lamperia) on inner wall faces: segs = [(x0, y0, x1, y1, (nx, ny))] wall-face
    lines with the room-side normal; a moulded cap rail on top."""
    for (x0, y0, x1, y1, n) in segs:
        d = Vector((x1 - x0, y1 - y0, 0))
        L = d.length
        S = B.Frame((x0, y0, 0), math.atan2(d.y, d.x))
        sg = 1 if (S.uy.x * n[0] + S.uy.y * n[1]) > 0 else -1
        ya, yb = (0.0, th) if sg > 0 else (-th, 0.0)
        b.box(mat, S, 0.0, L, ya, yb, 0.0, h, skip=('-y' if sg > 0 else '+y') + '-z')
        ya2, yb2 = (0.0, th + 0.02) if sg > 0 else (-th - 0.02, 0.0)
        b.box(cap, S, 0.0, L, ya2, yb2, h, h + 0.05, skip=('-y' if sg > 0 else '+y'))
        ya3, yb3 = (0.0, th + 0.012) if sg > 0 else (-th - 0.012, 0.0)
        b.box(cap, S, 0.0, L, ya3, yb3, 0.0, 0.12, skip=('-y' if sg > 0 else '+y') + '-z')


# ------------------------------------------------------------------------------------------------
# platform canopy
# ------------------------------------------------------------------------------------------------
def ztop(y):
    return Z_IN + (Z_OUT - Z_IN) * (y - CY0) / CD


def piers(ops, x_lo, x_hi):
    """Centres of the solid wall piers between the ground-floor openings of the platform side."""
    spans = sorted((o['c'] - o['w'] / 2, o['c'] + o['w'] / 2) for o in ops if o.get('storey', 0) == 0)
    out, x = [], x_lo
    for (a, c) in spans + [(x_hi, x_hi)]:
        if a - x > 0.3:
            out.append((x + a) / 2)
        x = c
    return out


def canopy(b, xs):
    F = b.F
    # cover (sheet steel), boarded soffit, edges
    b.fpoly(TIN, F, [(CX0, CY0, Z_IN), (CX1, CY0, Z_IN), (CX1, CY1, Z_OUT), (CX0, CY1, Z_OUT)], (0, 0, 1))
    b.fpoly('bld_wood_planks', F, [(CX0, CY0, Z_IN - CTH), (CX0, CY1, Z_OUT - CTH), (CX1, CY1, Z_OUT - CTH), (CX1, CY0, Z_IN - CTH)], (0, 0, -1))
    for xe, sg in ((CX0, -1), (CX1, 1)):
        b.fpoly(PAINT, F, [(xe, CY0, Z_IN - CTH), (xe, CY1, Z_OUT - CTH), (xe, CY1, Z_OUT), (xe, CY0, Z_IN)], (sg, 0, 0))
    # front fascia board and the tin drip
    b.box(PAINT, F, CX0, CX1, CY1, CY1 + 0.03, Z_OUT - CTH - 0.06, Z_OUT + 0.015)
    b.box(TIN, F, CX0 - 0.02, CX1 + 0.02, CY1 - 0.02, CY1 + 0.05, Z_OUT + 0.005, Z_OUT + 0.02, skip='-z')
    # flashing up the wall
    b.box(TIN, F, CX0, CX1, CY0, CY0 + 0.025, Z_IN - 0.02, Z_IN + 0.14, skip='-y')
    # wall plate under the soffit, front beam (purlin) carried by the brackets
    zw = Z_IN - CTH
    b.box(WOOD, F, CX0, CX1, CY0, CY0 + 0.14, zw - 0.2, zw, skip='-y+z')
    yb = CY1 - 0.32
    zb = ztop(yb) - CTH
    b.box(WOOD, F, CX0 + 0.02, CX1 - 0.02, yb - 0.07, yb + 0.07, zb - 0.2, zb, skip='+z')
    # brackets: cantilever joist, wall post, curved strut, knee plate
    for xb in xs:
        hw = 0.06
        ya, yt = CY0 + 0.14, CY1 - 0.05
        za, zt = ztop(ya) - CTH, ztop(yt) - CTH
        jd = 0.2
        # joist (top under the soffit, tapered end)
        plate(b, WOOD, F, [(CY0 + 0.0, za - jd), (yt - 0.25, zt - jd), (yt, zt - 0.08), (yt, zt), (CY0, za)], xb - hw, xb + hw)
        # wall post
        b.box(WOOD, F, xb - hw - 0.01, xb + hw + 0.01, CY0, CY0 + 0.12, 2.3, za - jd, skip='-y')
        b.box(WOOD, F, xb - hw - 0.03, xb + hw + 0.03, CY0, CY0 + 0.15, 2.22, 2.3, skip='-y')
        # curved strut from the post foot to the joist (polyline of short timbers)
        p0 = (CY0 + 0.12, 2.45)
        p1 = (CY0 + 1.75, ztop(CY0 + 1.75) - CTH - jd + 0.02)
        segs = 4
        pts = []
        for i in range(segs + 1):
            t = i / segs
            yy = p0[0] + (p1[0] - p0[0]) * t
            zz = p0[1] + (p1[1] - p0[1]) * t + 0.22 * math.sin(math.pi * t)
            pts.append((yy, zz))
        for (q0, q1) in zip(pts, pts[1:]):
            beam(b, WOOD, (xb, q0[0], q0[1]), (xb, q1[0], q1[1]), 0.1, 0.11)
        # knee plate in the corner between the post and the joist (concave quarter-circle edge)
        r = 0.42
        cz = za - jd
        arc = [(CY0 + 0.12 + r - r * math.cos(a), cz - r + r * math.sin(a)) for a in [k * math.pi / 2 / 6 for k in range(7)]]
        knee = [(CY0 + 0.12, cz)] + [(CY0 + 0.12, cz - r)] + arc[1:-1] + [(CY0 + 0.12 + r, cz)]
        plate(b, WOOD, F, knee, xb - 0.03, xb + 0.03)
        # turned drop under the joist end
        b.cyl(WOOD, (xb, yt - 0.27, zt - jd + 0.03), (xb, yt - 0.27, zt - jd - 0.2), 0.04, segs=6)
    # fretwork valance (lambrekin) along the front and both ends
    vh, tip, pitch = 0.3, 0.13, 0.16
    vy = CY1 + 0.03

    def valance_front():
        top = Z_OUT + 0.0
        x0, x1 = CX0 - 0.02, CX1 + 0.02
        n = int(round((x1 - x0) / pitch))
        st = (x1 - x0) / n
        bottom = []
        for i in range(n + 1):
            x = x1 - i * st
            bottom.append((x, top - vh))
            if i < n:
                bottom.append((x - st / 2, top - vh - tip))
        outline = [(x0, top), (x1, top)] + bottom
        for yy, ny in ((vy + 0.025, 1), (vy, -1)):
            b.fpoly(PAINT, F, [(x, yy, z) for (x, z) in outline], (0, ny, 0))
        for (a, c) in zip(bottom, bottom[1:]):
            b.fpoly(PAINT, F, [(a[0], vy, a[1]), (c[0], vy, c[1]), (c[0], vy + 0.025, c[1]), (a[0], vy + 0.025, a[1])], (0, 0, -1))
        for (x, sg) in ((x0, -1), (x1, 1)):
            b.fpoly(PAINT, F, [(x, vy, top - vh), (x, vy + 0.025, top - vh), (x, vy + 0.025, top), (x, vy, top)], (sg, 0, 0))

    valance_front()
    for xe, sg in ((CX0 - 0.03, -1), (CX1 + 0.03, 1)):
        S = B.Frame((xe, CY0, 0.0), math.pi / 2)   # local x along +y (from the wall out), local y = -x
        L = CD + 0.05
        n = int(round(L / pitch))
        st = L / n
        bottom = []
        for i in range(n + 1):
            u = L - i * st
            bottom.append((u, ztop(CY0 + u) - vh))
            if i < n:
                bottom.append((u - st / 2, ztop(CY0 + u - st / 2) - vh - tip))
        outline = [(0.05, ztop(CY0)), (L, ztop(CY0 + L))] + bottom[:-1] + [(0.05, ztop(CY0) - vh)]
        y_out = -0.025 if sg > 0 else 0.0
        for yy, ny in ((y_out, -1), (y_out + 0.025, 1)):
            b.fpoly(PAINT, S, [(u, yy, z) for (u, z) in outline], (0, ny, 0))
        for (a, c) in zip(bottom, bottom[1:]):
            b.fpoly(PAINT, S, [(a[0], y_out, a[1]), (c[0], y_out, c[1]), (c[0], y_out + 0.025, c[1]), (a[0], y_out + 0.025, a[1])], (0, 0, -1))
    # gutter along the front edge with a downpipe at each end, back along the end joist to the wall
    gr = 0.07
    yg = CY1 + 0.06 + gr
    zg = Z_OUT - 0.07
    b.cyl(TIN, (CX0 - 0.05, yg, zg), (CX1 + 0.05, yg, zg), gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
    b.cyl(TIN, (CX0 - 0.05, yg, zg), (CX1 + 0.05, yg, zg), gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)
    for xe in (CX0 + 0.12, CX1 - 0.12):
        # outlet drop below the valance points, then a level pipe back to the wall hung from the soffit on
        # iron straps, an elbow and the downpipe down the wall
        zp = Z_OUT - vh - tip - 0.09
        zw2 = zp - 0.03
        b.cyl(TIN, (xe, yg, zg - 0.04), (xe, yg, zp + 0.045), 0.045, segs=6, caps=(False, False))
        b.cyl(TIN, (xe, yg, zp + 0.045), (xe, yg - 0.06, zp), 0.045, segs=6, caps=(False, False))
        b.cyl(TIN, (xe, yg - 0.06, zp), (xe, CY0 + 0.16, zw2), 0.045, segs=6, caps=(False, False))
        b.cyl(TIN, (xe, CY0 + 0.16, zw2), (xe, CY0 + 0.09, zw2 - 0.07), 0.045, segs=6, caps=(False, False))
        for yy in (CY0 + 0.6, CY0 + 1.5, CY1 - 0.45):
            zz = zp + (zw2 - zp) * (yy - (yg - 0.06)) / ((CY0 + 0.16) - (yg - 0.06))
            b.cyl(IRON, (xe, yy, zz + 0.04), (xe, yy, ztop(yy) - CTH + 0.005), 0.008, segs=4, caps=(False, False))
            b.cyl(IRON, (xe - 0.05, yy, zz), (xe + 0.05, yy, zz), 0.012, segs=4)
        b.cyl(TIN, (xe, CY0 + 0.09, zw2 - 0.07), (xe, CY0 + 0.09, 0.22), 0.045, segs=6, caps=(False, False))
        b.cyl(TIN, (xe, CY0 + 0.09, 0.22), (xe, CY0 + 0.32, 0.04), 0.045, segs=6, caps=(False, True))
        for zz in (1.2, 2.6):
            b.box(IRON, F, xe - 0.055, xe + 0.055, CY0, CY0 + 0.09, zz, zz + 0.025, skip='-y-z')
    # colliders: the cover in two steps, the valance
    ym = CY0 + CD / 2
    b.col('wood', F, CX0, CX1, CY0, ym, ztop(ym) - CTH, Z_IN)
    b.col('wood', F, CX0, CX1, ym, CY1 + 0.06, Z_OUT - CTH - 0.06, ztop(ym))
    b.col('wood', F, CX0, CX1, CY1 + 0.03, CY1 + 0.06, Z_OUT - vh - tip * 0.5, Z_OUT)


def clock(b, x, y, z_hang):
    """Double-sided platform clock hanging from the canopy on an iron rod; faces look along the platform
    (+-x). Hands at a quarter to five."""
    r = 0.34
    zc = z_hang - 0.28 - r
    b.cyl(IRON, (x, y, z_hang + 0.01), (x, y, zc + r - 0.02), 0.018, segs=5, caps=(False, False))
    b.box(IRON, b.F, x - 0.08, x + 0.08, y - 0.08, y + 0.08, z_hang - 0.025, z_hang + 0.005)
    b.box(IRON, b.F, x - 0.05, x + 0.05, y - 0.03, y + 0.03, zc + r - 0.04, zc + r + 0.05)
    b.cyl(IRON, (x - 0.08, y, zc), (x + 0.08, y, zc), r + 0.03, segs=16)
    for sg in (-1, 1):
        xf = x + sg * 0.081
        F = B.Frame((xf, y, 0.0), math.pi / 2 if sg > 0 else -math.pi / 2)   # local -y = outward (+-x), local +x = viewer's right
        ring = [(math.cos(2 * math.pi * i / 16) * r, math.sin(2 * math.pi * i / 16) * r) for i in range(16)]
        b.fpoly('bld_plaster_white', F, [(u, 0.0, zc + v) for (u, v) in ring], (0, -1, 0))
        for k in range(12):
            a = 2 * math.pi * k / 12
            L = 0.07 if k % 3 == 0 else 0.04
            wd = 0.022 if k % 3 == 0 else 0.012
            cu, cv = math.sin(a), math.cos(a)
            r0, r1 = r - 0.03 - L, r - 0.03
            pu, pv = cv, -cu
            pts = [(cu * r0 + pu * wd / 2, cv * r0 + pv * wd / 2), (cu * r1 + pu * wd / 2, cv * r1 + pv * wd / 2),
                   (cu * r1 - pu * wd / 2, cv * r1 - pv * wd / 2), (cu * r0 - pu * wd / 2, cv * r0 - pv * wd / 2)]
            b.fpoly(IRON, F, [(u, -0.003, zc + v) for (u, v) in pts], (0, -1, 0))
        # hands: hour at 4:45 (142.5 deg), minute at 45 min (270 deg); clockwise seen from outside
        for ang, L, wd, dy in ((142.5, 0.17, 0.028, -0.006), (270.0, 0.26, 0.018, -0.009)):
            a = math.radians(ang)
            cu, cv = math.sin(a), math.cos(a)
            pu, pv = cv, -cu
            pts = [(-cu * 0.04 + pu * wd / 2, -cv * 0.04 + pv * wd / 2), (cu * L, cv * L), (-cu * 0.04 - pu * wd / 2, -cv * 0.04 - pv * wd / 2)]
            b.fpoly(IRON, F, [(u, dy, zc + v) for (u, v) in pts], (0, -1, 0))
        b.cyl(IRON, F.p(0, -0.012, zc), F.p(0, 0.0, zc), 0.018, segs=6, caps=(True, False))


# ------------------------------------------------------------------------------------------------
# furniture and fittings of a station
# ------------------------------------------------------------------------------------------------
def station_bench(b, F, x, y, L, yaw=0.0, mat=WOOD, col=True):
    """Waiting-room bench with a backrest (slatted seat and back); back toward -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    for (y0, y1) in ((-0.2, -0.07), (-0.05, 0.08), (0.1, 0.22)):
        b.box(mat, S, -L / 2, L / 2, y0, y1, 0.43, 0.46)
    for (z0, z1) in ((0.55, 0.66), (0.72, 0.83)):
        b.box(mat, S, -L / 2, L / 2, -0.25, -0.22, z0, z1)
    k = max(2, int(round(L / 1.1)) + 1)
    for i in range(k):
        xx = -L / 2 + 0.06 + (L - 0.12) * i / (k - 1)
        b.box(mat, S, xx - 0.025, xx + 0.025, 0.14, 0.2, 0.0, 0.43, skip='-z+z')
        b.box(mat, S, xx - 0.025, xx + 0.025, -0.22, -0.16, 0.0, 0.43, skip='-z+z')
        b.box(mat, S, xx - 0.03, xx + 0.03, -0.25, -0.19, 0.46, 0.9, skip='-z')
        b.box(mat, S, xx - 0.025, xx + 0.025, -0.2, 0.22, 0.38, 0.43, skip='-x+x')
    if col:
        b.col('wood', S, -L / 2, L / 2, -0.25, 0.22, 0.0, 0.46)
        b.col('wood', S, -L / 2, L / 2, -0.25, -0.19, 0.46, 0.9)


def crate(b, F, x, y, w, d, h, yaw=0.0, mat='bld_wood_planks', z=0.0, col=True, lid=WOOD):
    S = F.sub(x, y, z, yaw)
    b.box(mat, S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h, skip='-z')
    for xx in (-w / 2 + 0.02, w / 2 - 0.02):
        b.box(lid, S, xx - 0.02, xx + 0.02, -d / 2 - 0.01, d / 2 + 0.01, 0.0, h + 0.005, skip='-z')
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def suitcase(b, F, x, y, w, d, h, yaw=0.0, z=0.0, mat='bld_wood_paint'):
    S = F.sub(x, y, z, yaw)
    b.box(mat, S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h, skip='-z')
    b.box(IRON, S, -0.06, 0.06, -0.012, 0.012, h, h + 0.035, skip='-z')


def scale(b, F, x, y, yaw=0.0):
    """Decimal platform scale (waga dziesietna) for baggage."""
    S = F.sub(x, y, 0, yaw)
    b.box('bld_wood_paint', S, -0.35, 0.35, -0.3, 0.3, 0.0, 0.16)
    b.box(IRON, S, -0.33, 0.33, -0.28, 0.28, 0.16, 0.175, skip='-z')
    b.box('bld_wood_paint', S, -0.3, -0.16, 0.18, 0.3, 0.16, 1.05, skip='-z')
    b.box(IRON, S, -0.3, 0.32, 0.22, 0.26, 1.0, 1.04)
    b.box(IRON, S, 0.24, 0.3, 0.2, 0.28, 0.9, 1.0)
    b.col('wood', S, -0.35, 0.35, -0.3, 0.3, 0.0, 0.175)


def phone(b, F, x, y, z, yaw=0.0):
    """Wall-less desk telephone and a Morse telegraph key on a desk."""
    S = F.sub(x, y, z, yaw)
    b.box(IRON, S, -0.09, 0.09, -0.07, 0.07, 0.0, 0.09)
    b.box(IRON, S, -0.1, 0.1, -0.025, 0.025, 0.12, 0.15)
    b.box(IRON, S, -0.02, 0.02, -0.02, 0.02, 0.09, 0.12, skip='-z+z')
    b.box(WOOD, S, 0.25, 0.5, -0.08, 0.08, 0.0, 0.03)
    b.box('bld_roof_tin', S, 0.3, 0.46, -0.015, 0.015, 0.03, 0.06)


def notice(b, F, u, zc, y, w, h, title=None, yaw_in=1, lines=6):
    """Framed timetable / notice board on a wall face at y (frame F), facing -y if yaw_in < 0 else +y."""
    sgn = 1 if yaw_in > 0 else -1
    y0, y1 = (y, y + 0.03) if sgn > 0 else (y - 0.03, y)
    face_y = y1 if sgn > 0 else y0
    b.box(WOOD, F, u - w / 2, u + w / 2, y0, y1, zc - h / 2, zc + h / 2, skip=('-y' if sgn > 0 else '+y'))
    pf = face_y + sgn * 0.002
    b.fpoly('bld_textile', F, [(u - w / 2 + 0.05, pf, zc - h / 2 + 0.05), (u + w / 2 - 0.05, pf, zc - h / 2 + 0.05),
                               (u + w / 2 - 0.05, pf, zc + h / 2 - 0.05), (u - w / 2 + 0.05, pf, zc + h / 2 - 0.05)], (0, sgn, 0))
    top = zc + h / 2 - 0.1 - (0.1 if title else 0)
    for i in range(lines):
        zz = top - i * (h - 0.25 - (0.1 if title else 0)) / max(1, lines - 1)
        for (a0, a1) in ((u - w / 2 + 0.1, u - 0.04), (u + 0.04, u + w / 2 - 0.1)):
            b.fpoly(IRON, F, [(a0, pf + sgn * 0.001, zz - 0.006), (a1, pf + sgn * 0.001, zz - 0.006), (a1, pf + sgn * 0.001, zz + 0.006),
                              (a0, pf + sgn * 0.001, zz + 0.006)], (0, sgn, 0))


def ticket_window(b, Fw, uc, zb, zt, t):
    """Ticket window (okienko kasowe) through the waiting-room / office wall: frame, glazed upper part,
    open slot over a ledge on both sides. Fw: wall frame of the partition (y 0..t)."""
    w = 0.05
    u0, u1 = uc - 0.35, uc + 0.35
    b.ring(PAINT, Fw, u0, u1, zb, zt, w, t / 2 - 0.03, t / 2 + 0.03)
    zg = zb + 0.24
    b.box(PAINT, Fw, u0 + w, u1 - w, t / 2 - 0.025, t / 2 + 0.025, zg - 0.03, zg, skip='-x+x')
    b.fpoly(B.GLASS, Fw, [(u0 + w, t / 2, zg), (u1 - w, t / 2, zg), (u1 - w, t / 2, zt - w), (u0 + w, t / 2, zt - w)], (0, -1, 0))
    b.box(PAINT, Fw, uc - 0.012, uc + 0.012, t / 2 - 0.02, t / 2 + 0.02, zg, zt - w, skip='-z+z')
    # ledges
    b.box(WOOD, Fw, u0 - 0.1, u1 + 0.1, -0.25, 0.0, zb - 0.04, zb, skip='+y')
    b.box(WOOD, Fw, u0 - 0.15, u1 + 0.15, t, t + 0.3, zb - 0.04, zb, skip='-y')
    b.col('glass', Fw, u0, u1, t / 2 - 0.03, t / 2 + 0.03, zg, zt)


# ------------------------------------------------------------------------------------------------
def stair(b, z1):
    """Dog-leg stair of the station master's flat (see the constants): two library flights, the half
    landing, the spine wall, the closet under the upper flight, the railings round the stairwell."""
    zl = RISERS * RISE                      # landing level 1.8
    xg = -W / 2 + T                         # gable wall inner face
    # lower flight: frame with local y = world -x, local x = world y; closed on both sides
    SF = B.Frame((0, 0, 0), math.pi / 2)
    B.stairs(b, SF, SA[0], SA[1] - SA[0], -ST_FOOT, RISERS, RISE, GOING, 0.0, open_side=None)
    # upper flight: local y = world x, local x = world -y; balustrade on the hall side (local +x)
    SU = B.Frame((0, 0, 0), -math.pi / 2)
    B.stairs(b, SU, -SB[1], SB[1] - SB[0], ST_TURN, RISERS, RISE, GOING, zl, open_side='+x')
    # half landing: solid block, boarded front toward the hall, floor boards on top, nosing
    b.box('bld_floor_boards', b.F, xg, ST_TURN, SB[0], SA[1], zl - 0.035, zl, skip='-x+y-z')
    b.box('bld_floor_boards', b.F, ST_TURN, ST_TURN + 0.025, SA[0], SA[1], zl - 0.035, zl, skip='-x-z')
    b.box('bld_wood_paint', b.F, xg, ST_TURN, SB[0], SB[0] + 0.02, 0.0, zl - 0.035, skip='-x+y+z')
    b.col('wood', b.F, xg, ST_TURN, SB[0], SA[1], 0.0, zl)
    # closet under the upper flight (hall side and end boarded, a small door), solid up to the landing
    pts = [(ST_TURN, 0.0), (ST_FOOT, 0.0), (ST_FOOT, z1 - RISE - 0.04), (ST_TURN, zl - 0.04)]
    b.fpoly('bld_wood_paint', b.F, [(x, SB[0], z) for (x, z) in pts], (0, -1, 0))
    b.fpoly('bld_wood_paint', b.F, [(ST_FOOT, SB[0], 0.0), (ST_FOOT, SB[1], 0.0), (ST_FOOT, SB[1], z1 - RISE - 0.04),
                                    (ST_FOOT, SB[0], z1 - RISE - 0.04)], (1, 0, 0))
    Fc = B.Frame((ST_TURN, SB[0], 0.0), 0.0)
    b.panel_grid(WOOD, Fc, 1.25, 1.95, 0.02, 1.62, -0.025, 0.0, 1, [1.0, 1.0], 0.07, 0.07, inset=0.008, back=False)
    b.box(IRON, Fc, 1.85, 1.88, -0.045, -0.025, 0.85, 0.95, skip='+y')
    b.col('wood', b.F, ST_TURN, ST_FOOT, SB[0], SB[1], 0.0, zl)
    # spine wall between the flights, plastered, sloping top 0.9 m over the upper flight's nosings, oak cap
    zs0, zs1 = zl + 0.9, z1 + 0.9
    prof = [(ST_FOOT, 0.0), (ST_TURN, 0.0), (ST_TURN, zs0), (ST_FOOT, zs1)]
    for (yy, ny) in ((SPINE[0], -1), (SPINE[1], 1)):
        b.fpoly(INNER, b.F, [(x, yy, z) for (x, z) in prof], (0, ny, 0))
    b.fpoly(INNER, b.F, [(ST_TURN, SPINE[0], 0.0), (ST_TURN, SPINE[1], 0.0), (ST_TURN, SPINE[1], zs0), (ST_TURN, SPINE[0], zs0)], (-1, 0, 0))
    b.fpoly(INNER, b.F, [(ST_FOOT, SPINE[0], 0.0), (ST_FOOT, SPINE[1], 0.0), (ST_FOOT, SPINE[1], zs1), (ST_FOOT, SPINE[0], zs1)], (1, 0, 0))
    p0, p1 = Vector((ST_TURN - 0.03, (SPINE[0] + SPINE[1]) / 2, zs0 + 0.03)), Vector((ST_FOOT + 0.03, (SPINE[0] + SPINE[1]) / 2, zs1 + 0.03))
    d = p1 - p0
    b.obox(WOOD, (p0 + p1) / 2, (d.length, 0.14, 0.06), d.to_track_quat('X', 'Z').to_matrix())
    n = RISERS - 1
    for k in range(n + 1):
        xa, xb = ST_TURN + (k - 0.5) * GOING, ST_TURN + (k + 0.5) * GOING
        xa, xb = max(xa, ST_TURN), min(xb, ST_FOOT)
        zt = zs0 + (zs1 - zs0) * (min(xb, ST_FOOT) - ST_TURN) / (ST_FOOT - ST_TURN)
        b.col('brick', b.F, xa, xb, SPINE[0], SPINE[1], 0.0, zt)
    # railings round the stairwell on the first floor: along the hall side and over the lower flight
    B.balustrade(b, b.F, [(xg + 0.04, SB[0] - 0.045), (ST_TURN + 0.25, SB[0] - 0.045)], z1)
    B.balustrade(b, b.F, [(ST_FOOT + 0.045, SA[0]), (ST_FOOT + 0.045, SA[1] - 0.04)], z1)


# ------------------------------------------------------------------------------------------------
def interior(b, sh):
    lv = sh['levels']
    z1 = lv[1]
    c1 = z1 - SLAB
    c2 = lv[2] - SLAB
    # --- cross walls ----------------------------------------------------------------------------
    # A (x = -3): ground floor door waiting room -> baggage room at y = 2.4; first floor doors hall -> living
    # room (y = -2.4) and living room -> kitchen (y = 2.0)
    ga = B.partition(b, PA, IY0, PA, IY1, 0.0, c1, t=PT, doors=[(2.4 - IY0, 1.0, 2.2)])
    B.interior_door(b, ga, 2.4 - IY0, wd=1.0, hd=2.2, z0=0.0, t=PT, open_deg=85, swing=1, hinge='left')
    fa = B.partition(b, PA, IY0, PA, IY1, z1, c2, t=PT, doors=[(-2.4 - IY0, 0.9, 2.1), (2.0 - IY0, 0.9, 2.1)])
    B.interior_door(b, fa, -2.4 - IY0, z0=z1, hd=2.1, t=PT, open_deg=88, swing=1, hinge='right')
    B.interior_door(b, fa, 2.0 - IY0, z0=z1, hd=2.1, t=PT, open_deg=86, swing=-1, hinge='left')
    # B (x = +3): ticket window on the ground floor; first floor door living room -> bedroom
    TW = -1.5
    gb = pwall(b, PB, IY0, PB, IY1, 0.0, c1, PT, [(TW - IY0, 0.7, 0.95, 1.75)])
    ticket_window(b, gb, TW - IY0, 0.95, 1.75, PT)
    fb = B.partition(b, PB, IY0, PB, IY1, z1, c2, t=PT, doors=[(-1.6 - IY0, 0.9, 2.1)])
    B.interior_door(b, fb, -1.6 - IY0, z0=z1, hd=2.1, t=PT, open_deg=88, swing=-1, hinge='right')
    # C (y = 0, left block): stair hall / baggage room; upstairs hall / kitchen (no door: kitchen off the
    # living room)
    xa = PA - PT / 2
    B.partition(b, xa, PC, IX0, PC, 0.0, c1, t=0.15)
    B.partition(b, xa, PC, IX0, PC, z1, c2, t=0.15)
    stair(b, z1)
    # --- waiting room ---------------------------------------------------------------------------
    station_bench(b, b.F, PA_IN + 0.3, -2.3, 2.4, yaw=-math.pi / 2)
    station_bench(b, b.F, PB_IN - 0.3, 1.75, 3.2, yaw=math.pi / 2)
    station_bench(b, b.F, PA_IN + 0.3, 1.05, 1.4, yaw=-math.pi / 2)
    B.tiled_stove(b, b.F, PA_IN + 0.31, -0.15, yaw=math.pi / 2, w=0.7, d=0.6, h=2.4)
    # painted board wainscot round the waiting room (not behind the stove, not across the doors)
    dado(b, [(PA_IN, IY0, -0.8, IY0, (0, 1)), (0.8, IY0, PB_IN, IY0, (0, 1)),
             (PA_IN, IY1, -0.8, IY1, (0, -1)), (0.8, IY1, PB_IN, IY1, (0, -1)),
             (PA_IN, IY0, PA_IN, -0.52, (1, 0)), (PA_IN, 0.22, PA_IN, 1.9, (1, 0)), (PA_IN, 2.9, PA_IN, IY1, (1, 0)),
             (PB_IN, IY0, PB_IN, IY1, (-1, 0))])
    Fa_w = B.Frame((PA_IN, 0, 0), math.pi / 2)      # wall face, local x = world y, local -y = +x (into room)
    notice(b, Fa_w, -2.3, 1.75, 0.0, 1.5, 0.95, yaw_in=-1, lines=8)
    Fb_w = B.Frame((PB_IN, 0, 0), -math.pi / 2)     # local x = world -y, local -y = -x (into room)
    board(b, Fb_w, -TW, 2.05, 0.75, 0.22, 'KASA', 0.13, y=0.0)
    notice(b, Fb_w, -1.75, 1.75, 0.0, 1.0, 0.8, yaw_in=-1, lines=6)
    # --- office (kasa biletowa / dyzurny ruchu) -------------------------------------------------
    OF = PB + PT / 2
    B.table(b, b.F, OF + 0.38, TW, w=1.5, d=0.7, h=0.8, yaw=math.pi / 2)
    B.chair(b, b.F, OF + 1.15, TW + 0.2, yaw=math.pi / 2)
    B.shelves(b, b.F, OF + 0.2, -3.35, w=1.0, d=0.38, h=1.9, n=6, yaw=math.pi / 2, seed=11)
    B.table(b, b.F, IX1 - 0.4, 0.0, w=1.5, d=0.75, yaw=math.pi / 2)
    phone(b, b.F, IX1 - 0.45, -0.35, 0.76, yaw=-math.pi / 2)
    B.chair(b, b.F, IX1 - 1.15, 0.15, yaw=-math.pi / 2)
    B.tiled_stove(b, b.F, OF + 0.31, 0.55, yaw=math.pi / 2, w=0.7, d=0.6, h=2.3)
    B.wardrobe(b, b.F, OF + 0.3, 2.7, yaw=math.pi / 2, w=1.0, d=0.55, h=2.0)
    # --- baggage room ---------------------------------------------------------------------------
    B.counter(b, b.F, -6.55, 1.95, w=2.6, d=0.6, yaw=math.pi / 2)
    B.shelves(b, b.F, -7.4, PC + 0.075 + 0.2, w=1.8, d=0.38, h=2.2, n=4, yaw=math.pi, seed=8)
    scale(b, b.F, -5.6, 0.75, yaw=0.0)
    for (x, y, w, d, h, yaw) in ((-8.12, 3.58, 0.6, 0.5, 0.5, 0.06), (-7.7, 2.75, 0.7, 0.45, 0.4, -0.1)):
        crate(b, b.F, x, y, w, d, h, yaw=yaw)
    suitcase(b, b.F, -7.75, 2.75, 0.6, 0.22, 0.42, yaw=-0.1, z=0.4)
    suitcase(b, b.F, -6.55, 1.4, 0.62, 0.2, 0.4, yaw=0.0, z=0.95, mat='bld_door')
    suitcase(b, b.F, -5.9, 3.45, 0.7, 0.25, 0.45, yaw=0.3, mat='bld_textile')
    # --- first floor: hall ----------------------------------------------------------------------
    F1 = B.Frame((0, 0, z1))
    B.wardrobe(b, F1, -5.875, IY0 + 0.26, yaw=math.pi, w=0.9, d=0.5, h=1.95)
    # --- living room ----------------------------------------------------------------------------
    B.tiled_stove(b, F1, PA_IN + 0.31, 0.25, yaw=math.pi / 2)
    B.table(b, F1, 0.0, -1.0, w=1.3, d=0.85)
    for (cx, cy, yaw) in ((-0.35, -1.65, 0.0), (0.35, -1.65, 0.0), (-0.35, -0.35, math.pi), (0.35, -0.35, math.pi)):
        B.chair(b, F1, cx, cy, yaw=yaw)
    B.wardrobe(b, F1, PB_IN - 0.3, 2.3, yaw=math.pi / 2 + math.pi, w=1.1)
    B.wardrobe(b, F1, 0.0, IY1 - 0.28, yaw=0.0, w=1.5, d=0.5, h=1.05)  # sideboard (kredens) under the name board
    # --- bedroom --------------------------------------------------------------------------------
    B.tiled_stove(b, F1, OF + 0.31, 0.55, yaw=math.pi / 2)
    B.bed(b, F1, 5.9, IY1 - 1.02, yaw=math.pi, w=1.4)
    B.wardrobe(b, F1, IX1 - 0.3, 0.0, yaw=-math.pi / 2)
    B.chair(b, F1, 4.0, -3.2, yaw=0.5)
    # --- kitchen --------------------------------------------------------------------------------
    B.kitchen_range(b, F1, -4.0, PC + 0.075 + 0.33, yaw=math.pi)
    # stove pipe from the range into the flue of cross wall A (the chimney stands over A)
    fx, fy, fr = -3.62, 0.24, 0.065
    b.cyl(IRON, (fx, fy, z1 + 0.84), (fx, fy, z1 + 1.72), fr, segs=8, caps=(False, False))
    b.cyl(IRON, (fx - 0.02, fy, z1 + 1.72), (PA - PT / 2 + 0.005, fy, z1 + 1.72), fr, segs=8, caps=(True, False))
    b.cyl(IRON, (PA - PT / 2 - 0.02, fy, z1 + 1.72), (PA - PT / 2 + 0.005, fy, z1 + 1.72), fr + 0.025, segs=8, caps=(True, False))
    B.table(b, F1, -6.3, 2.6, w=1.1, d=0.75)
    B.chair(b, F1, -6.3, 1.95, yaw=0.0)
    B.chair(b, F1, -6.3, 3.25, yaw=math.pi)
    B.wardrobe(b, F1, IX0 + 0.3, 0.9, yaw=-math.pi / 2 + math.pi, w=1.1, d=0.5, h=2.0)


def exterior(b, sh, back_ops):
    Ff = sh['frames']['front']
    Fb = sh['frames']['back']
    Fl = sh['frames']['left']
    Fr = sh['frames']['right']
    uf = lambda x: x - X0  # noqa: E731
    ub = lambda x: X1 - x  # noqa: E731
    ul = lambda y: Y1 - y  # noqa: E731
    ur = lambda y: y - Y0  # noqa: E731
    # stone threshold slabs flush with the floor (the floor is at grade) at the street door and the gable
    # door of the flat; each block reaches 0.6 m down so it never floats on sloping ground
    B.steps(b, Ff, uf(0.0) - 1.15, uf(0.0) + 1.15, -0.05, 1, rise=0.16, going=0.45)
    B.steps(b, Fl, ul(GD) - 0.8, ul(GD) + 0.8, -0.05, 1, rise=0.16, going=0.4)
    # paved platform under the canopy: concrete flags, granite kerb, reaching 0.6 m into the ground
    pz = 0.0
    yk = CY1 + 0.35
    b.fpoly('bld_concrete', b.F, [(X0 - 0.05, Y1 + 0.05, pz), (X1 + 0.05, Y1 + 0.05, pz), (X1 + 0.05, yk - 0.3, pz), (X0 - 0.05, yk - 0.3, pz)], (0, 0, 1))
    b.box('bld_stone_plinth', b.F, X0 - 0.05, X1 + 0.05, yk - 0.3, yk, -0.6, pz + 0.02, skip='-z')
    for xe, sg in ((X0 - 0.05, -1), (X1 + 0.05, 1)):
        b.fpoly('bld_concrete', b.F, [(xe, Y1 + 0.05, -0.6), (xe, yk - 0.3, -0.6), (xe, yk - 0.3, pz), (xe, Y1 + 0.05, pz)], (sg, 0, 0))
    b.col('concrete', b.F, X0 - 0.05, X1 + 0.05, Y1 + 0.05, yk, -0.6, pz)
    # canopy over the platform
    xs = piers(back_ops, X0 + T * 0.0 - 0.0 + 0.5, X1 - 0.5)
    canopy(b, xs)
    # platform clock in front of the waiting-room door
    yc = CY0 + 1.45
    clock(b, -2.15, yc, ztop(yc) - CTH)
    # name boards: platform facade (between the first-floor windows) and both gable ends
    zb = GF + 1.65
    board(b, Fb, ub(0.0), zb, 2.3, 0.55, NAME, 0.36)
    board(b, Fl, ul(0.0), zb, 2.2, 0.55, NAME, 0.34)
    board(b, Fr, ur(0.0), zb, 2.2, 0.55, NAME, 0.34)
    # waiting room sign over the platform door, under the canopy
    board(b, Fb, ub(0.0), 3.3, 2.1, 0.3, 'POCZEKALNIA', 0.17)
    # platform benches against the wall
    for xc, L in ((-3.2, 1.1), (3.3, 1.3)):
        station_bench(b, b.F, xc, CY0 + 0.32, L, yaw=0.0)
    # platform bell by the traffic office door, lamps under the canopy, a luggage cart
    bell(b, Fb, ub(3.65), 2.62)
    for xl in (-4.6, 0.0, 4.6):
        yl = CY0 + 1.95
        pendant(b, xl, yl, ztop(yl) - CTH, drop=0.55, r=0.19)
    cart(b, -7.35, CY0 + 1.55, 0.06)
    # gooseneck lamps either side of the street door, and one on the gable by the flat's door
    for xl in (-1.04, 1.04):
        lantern(b, Ff, uf(xl), 3.05)
    lantern(b, Fl, ul(GD) + 0.85, 2.95, reach=0.42)


def bell(b, F, u, z):
    """Platform bell (dzwon peronowy) on a wall bracket (frame F, outside -y), with its pull cord."""
    if broken(F, u - 0.15, u + 0.15, z - 0.2, z + 0.2):
        return
    b.box(IRON, F, u - 0.05, u + 0.05, -0.02, 0.0, z - 0.1, z + 0.14, skip='+y')
    b.cyl(IRON, F.p(u, -0.02, z + 0.08), F.p(u, -0.3, z + 0.08), 0.016, segs=5, caps=(False, True))
    b.cyl(IRON, F.p(u, -0.02, z - 0.06), F.p(u, -0.2, z + 0.08), 0.012, segs=4, caps=(False, False))
    c = F.p(u, -0.3, 0.0)
    b.cyl(IRON, (c.x, c.y, z + 0.08), (c.x, c.y, z + 0.02), 0.012, segs=4, caps=(False, False))
    frustum(b, IRON, (c.x, c.y), z + 0.02, z - 0.1, 0.06, 0.1, segs=10, inside=IRON, cap=False)
    b.cyl(IRON, (c.x, c.y, z + 0.035), (c.x, c.y, z + 0.015), 0.062, segs=10, caps=(True, False))
    frustum(b, IRON, (c.x, c.y), z - 0.1, z - 0.17, 0.1, 0.135, segs=10, inside=IRON)
    b.cyl(IRON, (c.x, c.y, z - 0.17), (c.x, c.y, z - 0.185), 0.135, segs=10, caps=(False, False))
    b.cyl(IRON, (c.x, c.y, z - 0.17), (c.x, c.y, z - 0.185), 0.135, segs=10, caps=(False, False), inside=True)
    b.cyl('bld_textile', (c.x, c.y, z - 0.12), (c.x, c.y, z - 0.75), 0.008, segs=4, caps=(False, True))


def cart(b, x, y, yaw):
    """Iron-wheeled platform luggage cart (wozek bagazowy) with a plank deck and a draw bar."""
    S = b.F.sub(x, y, 0.0, yaw)
    L, Wd, zd = 1.7, 0.8, 0.48
    b.box('bld_wood_planks', S, -L / 2, L / 2, -Wd / 2, Wd / 2, zd - 0.05, zd)
    for yy in (-Wd / 2 + 0.06, Wd / 2 - 0.06):
        b.box(IRON, S, -L / 2 + 0.02, L / 2 - 0.02, yy - 0.03, yy + 0.03, zd - 0.17, zd - 0.05, skip='+z')
    for xx in (-L / 2 + 0.25, L / 2 - 0.25):
        b.cyl(IRON, S.p(xx, -Wd / 2 - 0.02, 0.2), S.p(xx, Wd / 2 + 0.02, 0.2), 0.022, segs=5, caps=(True, True))
        for yy in (-Wd / 2 - 0.02, Wd / 2 - 0.04):
            b.cyl(IRON, S.p(xx, yy, 0.2), S.p(xx, yy + 0.06, 0.2), 0.2, segs=12)
        for yy in (-Wd / 2 + 0.06, Wd / 2 - 0.06):
            b.box(IRON, S, xx - 0.03, xx + 0.03, yy - 0.025, yy + 0.025, 0.2, zd - 0.17, skip='-z+z')
    # stakes at the corners, draw bar at one end
    for xx in (-L / 2 + 0.03, L / 2 - 0.03):
        for yy in (-Wd / 2 + 0.03, Wd / 2 - 0.03):
            b.box(IRON, S, xx - 0.015, xx + 0.015, yy - 0.015, yy + 0.015, zd, zd + 0.35, skip='-z')
    b.cyl(IRON, S.p(L / 2, 0.0, zd - 0.12), S.p(L / 2 + 0.75, 0.0, 0.85), 0.018, segs=5, caps=(False, False))
    b.cyl(IRON, S.p(L / 2 + 0.75, -0.2, 0.85), S.p(L / 2 + 0.75, 0.2, 0.85), 0.018, segs=5)
    # a trunk and a crate waiting on it
    b.box('bld_wood_paint', S, -0.7, 0.05, -0.28, 0.25, zd, zd + 0.42, skip='-z')
    b.box(IRON, S, -0.72, 0.07, -0.3, 0.27, zd + 0.38, zd + 0.42, skip='-z')
    b.box('bld_wood_planks', S, 0.2, 0.75, -0.25, 0.28, zd, zd + 0.38, skip='-z')
    b.col('wood', S, -L / 2, L / 2, -Wd / 2 - 0.02, Wd / 2 + 0.02, 0.0, zd + 0.42)


def clock_face(b, F, uc, zc, r, y=0.0):
    """Round clock face on a wall (frame F, outside -y): white dial, iron rim, hour marks, hands at 4:45."""
    n = 20
    ring = [(math.cos(2 * math.pi * i / n), math.sin(2 * math.pi * i / n)) for i in range(n)]
    b.fpoly('bld_plaster_white', F, [(uc + c * r, y - 0.03, zc + s_ * r) for (c, s_) in ring], (0, -1, 0))
    for i in range(n):
        (c0, s0), (c1, s1) = ring[i], ring[(i + 1) % n]
        ro, ri = r + 0.06, r
        b.fpoly(IRON, F, [(uc + c0 * ri, y - 0.035, zc + s0 * ri), (uc + c1 * ri, y - 0.035, zc + s1 * ri),
                          (uc + c1 * ro, y - 0.035, zc + s1 * ro), (uc + c0 * ro, y - 0.035, zc + s0 * ro)], (0, -1, 0))
        b.fpoly(IRON, F, [(uc + c0 * ro, y, zc + s0 * ro), (uc + c1 * ro, y, zc + s1 * ro),
                          (uc + c1 * ro, y - 0.035, zc + s1 * ro), (uc + c0 * ro, y - 0.035, zc + s0 * ro)], (0, -1, 0) if False else (c0 + c1, 0, s0 + s1))
    for k in range(12):
        a = 2 * math.pi * k / 12
        L = 0.1 if k % 3 == 0 else 0.055
        wd = 0.03 if k % 3 == 0 else 0.016
        cu, cv = math.sin(a), math.cos(a)
        r0, r1 = r - 0.04 - L, r - 0.04
        pu, pv = cv, -cu
        pts = [(cu * r0 + pu * wd / 2, cv * r0 + pv * wd / 2), (cu * r1 + pu * wd / 2, cv * r1 + pv * wd / 2),
               (cu * r1 - pu * wd / 2, cv * r1 - pv * wd / 2), (cu * r0 - pu * wd / 2, cv * r0 - pv * wd / 2)]
        b.fpoly(IRON, F, [(uc + u, y - 0.033, zc + v) for (u, v) in pts], (0, -1, 0))
    for ang, L, wd, dy in ((142.5, 0.6 * r, 0.04, -0.036), (270.0, 0.85 * r, 0.026, -0.039)):
        a = math.radians(ang)
        cu, cv = math.sin(a), math.cos(a)
        pu, pv = cv, -cu
        pts = [(-cu * 0.06 + pu * wd / 2, -cv * 0.06 + pv * wd / 2), (cu * L, cv * L), (-cu * 0.06 - pu * wd / 2, -cv * 0.06 - pv * wd / 2)]
        b.fpoly(IRON, F, [(uc + u, y + dy, zc + v) for (u, v) in pts], (0, -1, 0))


def dormer(b, R, xc=0.0, hw=1.2, yd=Y0 + 0.95, h=1.45, pitch=45.0, ov=0.2):
    """Gabled clock dormer on the street slope of the hipped roof: brick front with the station clock,
    brick cheeks, a small tiled roof whose valleys lie on the main roof, cream bargeboards."""
    tp = math.tan(math.radians(40.0))
    ze0, ey0 = R['z_edge'], R['eave_y'][0]
    zr = lambda y: ze0 + (y - ey0) * tp  # noqa: E731
    y_at = lambda z: ey0 + (z - ze0) / tp  # noqa: E731
    z0 = zr(yd)
    ze = z0 + h
    tq = math.tan(math.radians(pitch))
    zp = ze + hw * tq
    F = b.F
    tuck = 0.2
    b.fpoly(BRICK, F, [(xc - hw, yd, z0 - tuck), (xc + hw, yd, z0 - tuck), (xc + hw, yd, ze), (xc, yd, zp), (xc - hw, yd, ze)], (0, -1, 0))
    yb = y_at(ze)
    for sg in (-1, 1):
        x = xc + sg * hw
        b.fpoly(BRICK, F, [(x, yd, z0 - tuck), (x, yd, ze), (x, yb, ze), (x, yb, ze - tuck)], (sg, 0, 0))
    # cream plaster band under the dormer eaves and sill band
    # (the eaves band stays under the roof slabs: their underside is ze - 0.13 at the cheeks)
    b.box(TRIM, F, xc - hw - 0.03, xc + hw + 0.03, yd - 0.05, yd, ze - 0.3, ze - 0.165, skip='+y')
    b.box(TRIM, F, xc - hw - 0.03, xc + hw + 0.03, yd - 0.05, yd, z0 - 0.06, z0 + 0.1, skip='+y-z')
    # roof slabs
    th = 0.13
    yv = y_at(ze - ov * tq)
    yr = y_at(zp)
    for sg in (-1, 1):
        xe = xc + sg * (hw + ov)
        E0 = Vector((xe, yd - ov, ze - ov * tq))
        R0 = Vector((xc, yd - ov, zp + 0.0))
        R1 = Vector((xc, yr, zp))
        V = Vector((xe, yv, ze - ov * tq))
        top = [E0, V, R1, R0]
        n = B._newell(top)
        b.poly('bld_roof_tiles', top, normal=n if n.z > 0 else -n)
        bot = [p - Vector((0, 0, th)) for p in top]
        b.poly('bld_wood_planks', bot, normal=-n if n.z > 0 else n)
        b.poly(PAINT, [E0, R0, R0 - Vector((0, 0, th)), E0 - Vector((0, 0, th))], normal=(0, -1, 0))
        b.poly('bld_wood_paint', [E0, V, V - Vector((0, 0, th)), E0 - Vector((0, 0, th))], normal=(sg, 0, 0))
    b.cyl('bld_roof_tiles', (xc, yd - ov - 0.02, zp - 0.01), (xc, yr, zp - 0.01), 0.1, segs=4,
          arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(True, False))
    clock_face(b, F, xc, z0 + 0.62, 0.4, y=yd)
    assert zp < R['z_ridge'] - 0.3, (zp, R['z_ridge'])
    b.col('brick', F, xc - hw, xc + hw, yd, yb, z0 - 0.3, ze)
    b.col('brick', F, xc - hw * 0.5, xc + hw * 0.5, yd, yb, ze, zp - 0.3)


def roof_colliders(b, R, z_wall):
    """Roof colliders (the kit's are switched off): 0.2 m solid bands stepping up the hipped roof, each
    inset so its top outer edge lies on the tile surface (nothing sticks out above the tiles, at most
    0.2 m of the slope is not solid below a step), and a thin timber box under the eave overhang all
    round (eave edge to wall face, soffit to wall top). Bands over the collapsed corner of the damaged
    variant are cut away."""
    tp = math.tan(math.radians(PITCH))
    vt = RTHICK / math.cos(math.radians(PITCH))
    ze, zr = R['z_edge'], R['z_ridge']
    ex0, ex1, ey0, ey1 = X0 - OVERHANG, X1 + OVERHANG, Y0 - OVERHANG, Y1 + OVERHANG
    cut = DM.collapse_rect() if (DM is not None and DM.c) else None

    def put(surf, box, z0, z1):
        for (a0, a1, c0, c1) in (B._box_minus(box, cut) if cut else [box]):
            b.col(surf, b.F, a0, a1, c0, c1, z0, z1)

    step = 0.2
    z = z_wall
    while z < zr - 0.03:
        zt = min(zr, z + step)
        i = (zt - ze) / tp
        box = (ex0 + i, ex1 - i, ey0 + i, ey1 - i)
        if box[1] - box[0] > 0.05 and box[3] - box[2] > 0.05:
            put('brick', box, z, zt)
        z = zt
    # eave overhang (boarded and plastered soffit, rafter feet): eave edge to the wall face
    zs = ze - vt
    for box in ((ex0, ex1, ey0, Y0), (ex0, ex1, Y1, ey1), (ex0, X0, Y0, Y1), (X1, ex1, Y0, Y1)):
        put('wood', box, zs, z_wall)


def gutter_corners(b, R):
    """The kit's hip-roof gutters stop at the corner points with open ends; close each corner with a short
    half-round piece of every gutter to the outer edge of the other and an end cap (a mitred corner)."""
    gr = 0.075
    vt = RTHICK / math.cos(math.radians(PITCH))
    zg = R['z_edge'] - vt * 0.45
    ex0, ex1, ey0, ey1 = X0 - OVERHANG, X1 + OVERHANG, Y0 - OVERHANG, Y1 + OVERHANG
    for (cx, sx) in ((ex0 - gr, -1), (ex1 + gr, 1)):
        for (cy, sy) in ((ey0 - gr, -1), (ey1 + gr, 1)):
            for (d, k) in (((sx, 0), 'x'), ((0, sy), 'y')):
                pa = Vector((cx, cy, zg))
                pc = Vector((cx + d[0] * gr, cy + d[1] * gr, zg))
                for rr, ins in ((gr, False), (gr - 0.006, True)):
                    b.cyl('bld_roof_tin', pa, pc, rr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=ins)
                # end cap: half disc facing outward along the gutter
                ax = Vector((d[0], d[1], 0))
                side = Vector((-d[1], d[0], 0))
                pts = [pc + side * gr * math.cos(math.pi * j / 6) - Vector((0, 0, gr * math.sin(math.pi * j / 6))) for j in range(7)]
                b.poly('bld_roof_tin', pts, normal=ax)
                b.poly('bld_roof_tin', pts, normal=-ax)


def pendant(b, x, y, z_ceil, drop=0.85, r=0.2):
    """Ceiling lamp: iron rod, enamel shade, bulb."""
    b.cyl(IRON, (x, y, z_ceil), (x, y, z_ceil - drop), 0.01, segs=4, caps=(False, False))
    b.cyl(IRON, (x, y, z_ceil), (x, y, z_ceil - 0.03), 0.07, segs=8, caps=(True, False))
    zs = z_ceil - drop
    if DM is not None and DM.in_collapse(x, y, zs):
        return
    b.cyl(IRON, (x, y, zs + 0.05), (x, y, zs - 0.01), 0.05, segs=8, caps=(True, False))
    # enamel reflector shade: dark green outside, white inside (both faces, seen from above and below)
    frustum(b, IRON, (x, y), zs, zs - 0.1, 0.06, r, segs=12, inside='bld_plaster_white', cap=False)
    b.poly(IRON, [(x + 0.06 * math.cos(2 * math.pi * i / 12), y + 0.06 * math.sin(2 * math.pi * i / 12), zs) for i in range(12)],
           normal=(0, 0, 1))
    b.poly('bld_plaster_white', [(x + 0.06 * math.cos(2 * math.pi * i / 12), y + 0.06 * math.sin(2 * math.pi * i / 12), zs - 0.002)
                                 for i in range(12)], normal=(0, 0, -1))
    b.cyl(B.GLASS, (x, y, zs - 0.02), (x, y, zs - 0.1), 0.045, segs=8, caps=(False, True))


def gone(x, y, z, m=0.0):
    """True if plan point (x, y) at height z (or a point within m of it) lies in the collapsed corner of
    the damaged variant (leave furniture, fittings and lamps out there)."""
    if DM is None or not DM.c:
        return False
    return any(DM.in_collapse(x + dx, y + dy, z) for (dx, dy) in ((0, 0), (m, 0), (-m, 0), (0, m), (0, -m)))


def damage_spec():
    """Battle damage of the _damaged variant: the station after the Luftwaffe raids of the first days of
    September 1939 (railway stations and junctions were among the first targets) and the fighting for the
    town. Shell and bomb-splinter holes in the brick walls, the beaver-tail roof torn open with the battens
    and rafters showing, nearly all glass gone, soot over the broken windows, rubble along the walls, and
    the upper front right corner (the bedroom of the flat over the traffic office) brought down by a hit.
    The ground floor (waiting room, office, baggage room, stair hall) stays enterable through every door."""
    D = B.Damage('heavy', seed=17, collapse='front_right', holes=0.9, roof=1.3, glass=0.92, detail=0.8)
    # the collapse is set here (shell() keeps a preset one) so its heaps can be placed by collapse_heaps():
    # the kit's heap would lie across the gable corner, mostly outside the station's footprint, where the
    # colliders have to be clipped away (a 1.2 m mound one could walk through)
    D.set_collapse(X1, Y0, GF + 0.72, GF + FF + 0.4, 3.9, floor=GF, inner=(IX0, IX1, IY0, IY1),
                   out=(0.7071, -0.7071), wall=BRICK, heap=False)
    return D


def collapse_heaps(b, D):
    """The fallen masonry of the collapsed corner: the big heap in front of the street facade under the
    break (kept inside the footprint so all of it is solid), a low spill round the gable corner and a heap
    on the bedroom floor in the corner. Clear of the street door (x 0) and the gable windows."""
    rng = D.rng
    det = D.p['detail']
    B.heap(b, 7.35, -6.0, 1.95, 1.4, 1.15, rng, yaw=0.0, wall=BRICK, chunks=int(40 * det), timber=int(5 * det),
           tiles=int(10 * det))
    B.heap(b, X1 - 0.02, -2.9, 1.25, 0.5, 0.42, rng, yaw=-math.pi / 2, half=True, wall=BRICK, chunks=int(12 * det), timber=1)
    rr = 1.1
    B.heap(b, IX1 - rr, IY0 + rr, rr * 0.95, rr * 0.95, 0.45, rng, yaw=0.0, z0=GF + 0.005, skirt=-0.01, wall=BRICK,
           chunks=int(14 * det), timber=int(2 * det), tiles=int(3 * det))



def collider_bounds(b):
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        x0, x1, y0, y1 = min(x0, c.x - ex), max(x1, c.x + ex), min(y0, c.y - ey), max(y1, c.y + ey)
    return x0, x1, y0, y1


def clip_colliders(b, bounds):
    """Keeps every collider inside the plan bounds (x0, x1, y0, y1) of the intact station, so the damaged
    variant has exactly the same footprint (the game takes it from the colliders) and can be swapped in."""
    x0, x1, y0, y1 = bounds
    out = []
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        if c.x - ex >= x0 - 1e-6 and c.x + ex <= x1 + 1e-6 and c.y - ey >= y0 - 1e-6 and c.y + ey <= y1 + 1e-6:
            out.append((surf, c, h, yaw))
            continue
        q = yaw / (math.pi / 2)
        if abs(q - round(q)) < 1e-4:
            # a box turned by a multiple of 90 degrees (heaps along the gables) is clipped as an axis-aligned one
            yaw = 0.0
            h = Vector((ex, ey, h.z))
        if abs(yaw) > 1e-6:
            if not (x0 < c.x < x1 and y0 < c.y < y1):
                continue
            k = min(1.0, (min(c.x - x0, x1 - c.x) / ex) if ex > 0 else 1.0, (min(c.y - y0, y1 - c.y) / ey) if ey > 0 else 1.0)
            if k > 0.2:
                out.append((surf, c, Vector((h.x * k, h.y * k, h.z)), yaw))
            continue
        a0, a1 = max(x0, c.x - h.x), min(x1, c.x + h.x)
        b0, b1 = max(y0, c.y - h.y), min(y1, c.y + h.y)
        if a1 - a0 > 0.05 and b1 - b0 > 0.05:
            out.append((surf, Vector(((a0 + a1) / 2, (b0 + b1) / 2, c.z)), Vector(((a1 - a0) / 2, (b1 - b0) / 2, h.z)), yaw))
    b.colliders[:] = out


def build(damaged=False):
    global DM
    bounds = None
    if damaged:
        b0, _ = build(False)
        bx0, bx1, by0, by1 = collider_bounds(b0)
        hx, hy = max(-bx0, bx1), max(-by0, by1)      # the game's footprint is symmetric about the origin
        bounds = (-hx, hx, -hy, hy)
    DM = None
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=31)
    sp = spec()
    if damaged:
        sp['damage'] = damage_spec()
    sh = B.shell(b, sp)
    DM = sh.get('damage')
    if DM is not None:
        collapse_heaps(b, DM)
    roof_colliders(b, sh['roof'], sh['z_wall'])
    if DM is None:
        gutter_corners(b, sh['roof'])
    interior(b, sh)
    exterior(b, sh, sp['openings']['back'])
    arches(b, sh, sp)
    dormer(b, sh['roof'])
    c1 = sh['levels'][1] - SLAB
    for (x, y) in ((0.0, -1.6), (0.0, 1.9), (5.8, 0.0), (-5.9, 2.0)):
        pendant(b, x, y, c1)
    c2 = sh['levels'][2] - SLAB
    for (x, y) in ((0.0, -1.0), (5.8, 0.5), (-6.0, 2.2)):
        pendant(b, x, y, c2, drop=0.7)
    if DM is not None:
        clip_colliders(b, bounds)
    if DM is not None and DM.c:
        print("COLLAPSE", {k: (round(v, 2) if isinstance(v, float) else v) for k, v in DM.c.items() if k != "ph"})
    check_markers(b, strict=DM is None)
    return b, sh


def check_markers(b, strict=True):
    """The game (src/world/builder.ts) takes the outward direction of a DOOR_ point from its position in
    the footprint (|x| / half.x against |z| / half.z, half extents from the colliders): the platform canopy
    makes the footprint deep, so every door is checked to come out on its own wall. A COVER_ point's firing
    direction is found by probing the colliders (firingSide(): the nearest wall that is solid at knee
    height and open at eye height); the same probe is run here and every cover must find its window."""
    hx = hy = 0.0
    for (surf, c, h, yaw) in b.colliders:
        ex = abs(math.cos(yaw)) * h.x + abs(math.sin(yaw)) * h.y
        ey = abs(math.sin(yaw)) * h.x + abs(math.cos(yaw)) * h.y
        hx, hy = max(hx, abs(c.x) + ex), max(hy, abs(c.y) + ey)

    def game_axis(p):
        return 'x' if abs(p.x) / max(0.1, hx) > abs(p.y) / max(0.1, hy) else 'y'

    def true_axis(p):
        # distance to the long walls against distance to the gables
        return 'y' if (D / 2 - abs(p.y)) < (W / 2 - abs(p.x)) else 'x'

    def solid(x, y, z):
        for (surf, c, h, yaw) in b.colliders:
            if abs(z - c.z) > h.z:
                continue
            ca, sa = math.cos(yaw), math.sin(yaw)
            px, py = x - c.x, y - c.y
            if abs(px * ca + py * sa) <= h.x and abs(-px * sa + py * ca) <= h.y:
                return True
        return False

    def firing(p):
        best, bt = None, 1e9
        for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            t = 0.1
            while t <= 2.0 + 1e-9:
                if solid(p.x + dx * t, p.y + dy * t, p.z + 0.5):
                    if not solid(p.x + dx * (t + 0.15), p.y + dy * (t + 0.15), p.z + 1.45) and t < bt:
                        best, bt = (dx, dy), t
                    break
                t += 0.1
        return best

    def wall_out(p):
        # outward normal of the nearest outer wall
        d = {(-1, 0): p.x - X0, (1, 0): X1 - p.x, (0, -1): p.y - Y0, (0, 1): Y1 - p.y}
        return min(d, key=d.get)

    bad_doors = [tuple(round(v, 2) for v in p) for p in b.doors if game_axis(p) != true_axis(p)]
    bad_cover = [(tuple(round(v, 2) for v in p), firing(p)) for p in b.covers if firing(p) != wall_out(p)]
    print(f'MARKERS half ({hx:.2f}, {hy:.2f}); doors {len(b.doors)} (wrong axis: {bad_doors}); cover {len(b.covers)} '
          f'(no window found: {bad_cover})')
    assert not bad_doors, bad_doors
    if strict:
        assert not bad_cover, bad_cover
    else:
        # damaged variant: a shell hole or the collapse can take the wall round a window; drop such points
        bad = set(p for (p, _) in bad_cover)
        b.covers[:] = [p for p in b.covers if tuple(round(v, 2) for v in p) not in bad]


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    b, sh = build(damaged)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print(f'TRIS {sum(tris.values())}', {k: v for k, v in sorted(tris.items(), key=lambda kv: -kv[1])[:12]})
        print(f'COLLIDERS {len(b.colliders)} DOORS {len(b.doors)} COVER {len(b.covers)}')
    else:
        B.export(b, path=out_path, budget=40000 if damaged else 25000)
    print('ROOF', sh['roof']['z_ridge'], 'WALL', sh['z_wall'], 'EAVE', sh['roof']['wall_top'])
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        z1 = sh['levels'][1]
        B.previews(b, out, size=(W + 2, D + 2 * CD, sh['roof']['z_ridge']), levels=sh['levels'][:2], only=only, interiors=[
            ('waiting', (2.6, -3.7, 1.65), (-1.5, 2.0, 1.1)),
            ('waiting_back', (-2.5, 3.6, 1.7), (2.5, -2.0, 1.1)),
            ('office', (8.2, 3.7, 1.65), (3.5, -2.0, 1.0)),
            ('baggage', (-3.5, 3.7, 1.65), (-8.0, 0.5, 1.0)),
            ('hall', (-3.4, -3.8, 1.7), (-8.0, -0.5, 1.6)),
            ('living', (2.6, -3.7, z1 + 1.6), (-1.5, 1.0, z1 + 0.9)),
            ('bedroom', (3.4, -3.7, z1 + 1.6), (7.0, 3.0, z1 + 0.8)),
            ('kitchen', (-3.4, 3.8, z1 + 1.6), (-8.0, 0.8, z1 + 0.8)),
            ('landing', (-3.5, -3.6, z1 + 1.75), (-7.0, -1.0, z1 - 0.6)),
            ('dormer', (2.6, -9.5, 7.6), (0.0, -3.6, 8.6)),
            ('canopy', (6.5, 7.6, 1.7), (-6.0, 4.6, 3.2)),
        ])
    if '--shots' in argv:
        # quick custom set (sections that really cut, close-ups); --pick a,b limits it
        out = argv[argv.index('--shots') + 1]
        pick = set(argv[argv.index('--pick') + 1].split(',')) if '--pick' in argv else None
        os.makedirs(out, exist_ok=True)
        cam, sun = B.preview_setup()
        z1 = sh['levels'][1]
        res = (1000, 750)
        shots = [
            ('sec_long', (0, -40, 5.5), (0, 0, 5.5), dict(ortho=21.0, clip=40.0 + 0.3, sun_shadow=False)),
            ('sec_stair', (0, -40, 4.5), (0, 0, 4.5), dict(ortho=21.0, clip=40.0 - 1.2, sun_shadow=False)),
            ('sec_cross', (-40, 0, 5.5), (0, 0, 5.5), dict(ortho=17.0, clip=40.0 - 1.5, sun_shadow=False)),
            ('front_34', (-14, -17, 5.5), (0, 0, 4.0), dict(lens=32)),
            ('back_34', (15, 19, 4.0), (0, 1.5, 3.6), dict(lens=32)),
            ('eye_front', (3.5, -13.0, 1.7), (0.0, -4.5, 3.2), dict(lens=30)),
            ('eye_platform', (-12.0, 12.5, 1.7), (-2.0, 4.6, 3.0), dict(lens=30)),
            ('cl_arch', (-5.8, -6.6, 2.6), (-7.0, -4.5, 3.0), dict(lens=35)),
            ('cl_door', (0.9, -7.0, 1.9), (0.0, -4.5, 2.3), dict(lens=30)),
            ('cl_canopy', (-4.6, 9.2, 2.2), (-3.2, 4.5, 3.6), dict(lens=28)),
            ('cl_gable', (-13.5, -5.0, 2.6), (-9.0, -2.4, 2.6), dict(lens=30)),
            ('int_waiting', (2.4, -3.6, 1.65), (-1.5, 2.0, 1.0), dict(lens=16)),
            ('int_waiting_back', (-2.4, 3.5, 1.7), (2.5, -2.0, 1.0), dict(lens=16)),
            ('int_hall', (-3.4, -3.8, 1.7), (-8.0, -0.5, 1.6), dict(lens=16)),
            ('int_landing', (-3.5, -3.6, z1 + 1.75), (-7.0, -1.0, z1 - 0.6), dict(lens=16)),
            ('int_kitchen', (-3.4, 3.8, z1 + 1.6), (-8.0, 0.8, z1 + 0.8), dict(lens=16)),
            ('int_bedroom', (3.4, -3.7, z1 + 1.6), (7.0, 3.0, z1 + 0.8), dict(lens=16)),
            ('corner_34', (19.0, -15.0, 8.0), (6.5, -2.5, 5.0), dict(lens=32)),
            ('corner_eye', (14.0, -10.0, 1.7), (7.0, -3.5, 4.0), dict(lens=28)),
            ('roof_top', (4.0, -14.0, 18.0), (2.0, 0.0, 7.5), dict(lens=32)),
            ('int_office', (3.6, -3.6, 1.65), (8.0, 2.5, 1.2), dict(lens=16)),
        ]
        for (name, loc, target, kw) in shots:
            if pick and name not in pick:
                continue
            B.shot(cam, os.path.join(out, name + '.png'), loc, target, res=res, sun=sun, **kw)
        if not pick or 'cols' in pick:
            cm = B.collider_meshes(b)
            hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(b.id + '_')]
            for o in hide:
                o.hide_render = True
            B.shot(cam, os.path.join(out, 'cols_front.png'), (-14, -17, 9.0), (0, 0, 3.5), res=res, sun=sun, lens=32)
            B.shot(cam, os.path.join(out, 'cols_back.png'), (15, 19, 9.0), (0, 1.5, 3.0), res=res, sun=sun, lens=32)
            B.shot(cam, os.path.join(out, 'cols_cut.png'), (0, -40, 4.5), (0, 0, 4.5), res=res, sun=sun, ortho=21.0, clip=40.0 - 1.2,
                   sun_shadow=False)
