"""pl_kamienica - Warsaw tenement (kamienica czynszowa) of the western districts (Wola / Ochota), built
c. 1909 and seen as in September 1939.

Four storeys (parter + 3 pietra), 20 x 12 m, the front building of a courtyard plot. Brick walls (0.6 m at
the street), eclectic plastered street facade: rusticated ground floor with two shops (a bakery with a
green wooden portal, a draper's with an enamel sign board and canvas awnings), granite plinth with barred
basement windows, a central arched gateway (brama) with a panelled oak gate and a fanlight, string course,
first-floor windows with triangular and segmental pediments and panels under the sills, cornice heads on the
second floor, eared surrounds on the third, rusticated corner quoins, a frieze with modillions under a large
crowning cornice and a small attic crown with the year over the centre axis. Iron-railed balconies: one over
the gateway, two on the second floor. Low tin roof (24 deg) between blank brick firewalls (sciany ogniowe)
that rise above it with groups of chimney stacks, as on every Warsaw tenement standing on its plot
boundaries. Plain grey courtyard facade with the staircase windows half a storey out of step.

Inside: the gateway (setts, green oil-painted dado, steel-beam ceiling) leads to the staircase (klatka
schodowa) in the courtyard bay: dog-leg stairs with iron balusters and a wooden handrail up to the third
floor landing. On floors 1 and 2 the street flat is open: hall, kitchen and three front rooms in enfilade
(salon with the balcony doors, bedroom, dining room) with tiled stoves. The courtyard flats and the third
floor are closed (closed doors on the landings) but every window is a real opening with a room behind it.
The shops are open from the street (counters, shelves, a bakery oven in the back room).

    blender -b --factory-startup --python tools/blender/buildings/pl_kamienica.py -- [--preview <dir>] [--only a,b] [--no-export]

Frame: origin at the ground-floor floor level (street, shops, gateway) in the middle of the footprint, street
front toward -Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from mathutils import Vector  # noqa: E402

ID = 'pl_kamienica'
W, D = 20.0, 12.0
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
TF, TB, TS = 0.6, 0.5, 0.5                    # street wall, courtyard wall, firewalls
IX0, IX1, IY0, IY1 = X0 + TS, X1 - TS, Y0 + TF, Y1 - TB
L = [0.0, 4.4, 8.1, 11.7, 15.2]              # floor levels (last: attic floor)
SLAB = 0.3
SP0, SP1 = -0.2, 0.2                          # spine wall (sciana srodkowa) between the two bays
GX, GT = 1.5, 0.3                             # gateway clear half width, its wall thickness
SH0, SH1, SHE = 1.8, 4.5, 4.75                # staircase clear x, outer face of its east wall
WELL0, WELL1 = 3.0, 3.3                       # stair well between the two flights
LAND = 1.5                                    # landings y = SP1..LAND, flights start at LAND
GOING = 0.25
RISERS = [12, 10, 10]                         # risers per flight (two flights per storey)
PART = 3.925                                  # front-room partitions at x = +-PART
KX = 6.675                                    # hall / kitchen partition (courtyard bay, east)
WX = -4.0                                     # partition of the closed courtyard flat (west)
AXES = (-8.1, -5.4, -2.7, 0.0, 2.7, 5.4, 8.1)
GATE_HW, GATE_SPRING = 1.35, 2.7              # gateway arch: half width, springing height
ZSPLIT = 4.48                                 # ground-floor / upper facade split (top of the string course)
Z_BAL1, Z_BAL2 = 4.64, 8.2                    # balcony floor levels (a threshold step above the rooms)
Z_CORN, Z_WALL = 15.3, 16.0                   # crowning cornice bottom / top (roof seat)
PITCH, OVER = 24.0, 0.7
PARAPET = 0.42                                # firewall top above the roof surface
SHOP_W = [(-8.9, -7.3), (-3.4, -2.0), (2.0, 3.4), (7.3, 8.9)]
SHOP_TOP = 3.35
UP1 = (5.3, 7.5)                              # first-floor window sill / head
UP2 = (8.95, 11.05)
UP3 = (12.5, 14.4)

FACADE = 'bld_plaster_ochre'
BASE = 'bld_plaster_grey'        # ground-floor wall behind the rustication (reads as the joints)
STRUCT = 'bld_plaster_cream'     # rusticated blocks, quoins, lesenes
TRIM = 'bld_plaster_white'
YARD = 'bld_plaster_grey'
FIRE = 'bld_brick_red'
STONE = 'bld_stone_plinth'
INNER = 'bld_interior_plaster'
ROOF = 'bld_roof_tin'
IRON = 'bld_iron'
DADO = 'bld_wood_paint'          # oil-painted dado (lamperia) of the gateway and staircase
OAK = 'bld_door'
PAINT = 'bld_window_frame'

TP = math.tan(math.radians(PITCH))
ZE = 0.0                                      # roof edge height (set by exterior())
VOUS = (0.3, 0.1)                             # gateway voussoir depth, keystone extra


def uf(x):
    """Street-wall u (wall frame from x = X0) of building x."""
    return x - X0


def ub(x):
    """Courtyard-wall u (wall frame from x = X1, running toward -x)."""
    return X1 - x


def rise(i):
    return (L[i + 1] - L[i]) / (2 * RISERS[i])


# ================================================================================================
# small elements
# ================================================================================================
def proud(b, F, u0, u1, z0, z1, d, mat, ends=False):
    """Raised band / block on a facade (wall frame F, outside is -y)."""
    b.box(mat, F, u0, u1, -d, 0.0, z0, z1, skip='+y' + ('' if ends else '-x+x'))


def flat_faces(b, mat, x0, x1, y_wall, out_top, z_top, out_bot, z_bot, sg=-1):
    """Top and bottom faces of a swept moulding along a facade (the kit's sweep() can turn perfectly
    horizontal profile faces the wrong way, which leaves them see-through). sg: outward y direction."""
    ya, yb = sorted((y_wall, y_wall + sg * out_top))
    b.poly(mat, [(x0, ya, z_top + 0.002), (x1, ya, z_top + 0.002), (x1, yb, z_top + 0.002), (x0, yb, z_top + 0.002)], normal=(0, 0, 1))
    ya, yb = sorted((y_wall, y_wall + sg * out_bot))
    b.poly(mat, [(x0, ya, z_bot - 0.002), (x1, ya, z_bot - 0.002), (x1, yb, z_bot - 0.002), (x0, yb, z_bot - 0.002)], normal=(0, 0, -1))


def arch_fill(b, F, u0, u1, zs, t, mo, mi, split, segs=10, col='brick'):
    """Semicircular head of a rectangular wall opening u0..u1 (cut up to the crown): spandrels on both faces,
    the curved soffit (outer material up to `split`, inner material behind) and stepped colliders."""
    r = (u1 - u0) / 2
    uc = (u0 + u1) / 2
    zt = zs + r
    pts = [(uc - r * math.cos(math.pi * i / segs), zs + r * math.sin(math.pi * i / segs)) for i in range(segs + 1)]
    half = segs // 2
    for corner, rng in (((u0, zt), range(0, half)), ((u1, zt), range(half, segs))):
        for i in rng:
            p, q = pts[i], pts[i + 1]
            b.fpoly(mo, F, [(corner[0], 0.0, corner[1]), (p[0], 0.0, p[1]), (q[0], 0.0, q[1])], (0, -1, 0))
            b.fpoly(mi, F, [(corner[0], t, corner[1]), (p[0], t, p[1]), (q[0], t, q[1])], (0, 1, 0))
    for i in range(segs):
        p, q = pts[i], pts[i + 1]
        nrm = (uc - (p[0] + q[0]) / 2, 0.0, zs - (p[1] + q[1]) / 2)
        for (ya, yb, m) in ((0.0, split, mo), (split, t, mi)):
            b.fpoly(m, F, [(p[0], ya, p[1]), (q[0], ya, q[1]), (q[0], yb, q[1]), (p[0], yb, p[1])], nrm)
    for k in range(4):
        za, zb = zs + r * k / 4, zs + r * (k + 1) / 4
        hw = math.sqrt(max(0.0, r * r - (za - zs) ** 2))
        b.col(col, F, u0, uc - hw, 0.0, t, za, zb)
        b.col(col, F, uc + hw, u1, 0.0, t, za, zb)
    return pts


def voussoirs(b, F, uc, r, zs, depth=VOUS[0], n=9, d=0.045, mat=STRUCT, key=VOUS[1]):
    """Rusticated voussoirs round an arch (proud of the face) with a larger keystone."""
    gap = math.radians(1.6)
    for i in range(n):
        a0 = math.pi * i / n + gap / 2
        a1 = math.pi * (i + 1) / n - gap / 2
        k = i == n // 2
        ro = r + depth + (key if k else 0.0)
        dd = d + (0.03 if k else 0.0)
        P = lambda a, rr: (uc - rr * math.cos(a), zs + rr * math.sin(a))  # noqa: E731
        i0, i1, o0, o1 = P(a0, r), P(a1, r), P(a0, ro), P(a1, ro)
        if k:   # keystone: straight sides, wider at the top
            o0, o1 = (i0[0] - 0.05, o0[1]), (i1[0] + 0.05, o1[1])
        b.fpoly(mat, F, [(i0[0], -dd, i0[1]), (i1[0], -dd, i1[1]), (o1[0], -dd, o1[1]), (o0[0], -dd, o0[1])], (0, -1, 0))
        for (p, q) in ((o0, o1), (i1, i0), (i0, o0), (o1, i1)):
            mid = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
            cen = ((i0[0] + i1[0] + o0[0] + o1[0]) / 4, (i0[1] + i1[1] + o0[1] + o1[1]) / 4)
            nrm = (mid[0] - cen[0], 0.0, mid[1] - cen[1])
            b.fpoly(mat, F, [(p[0], -dd, p[1]), (q[0], -dd, q[1]), (q[0], 0.0, q[1]), (p[0], 0.0, p[1])], nrm)


def fanlight(b, F, uc, r, zs, y, frame=OAK, segs=10):
    """Glazed semicircular fanlight over a gate: glass fan, arched frame, radial bars, hub."""
    gl = [(uc - r * math.cos(math.pi * i / segs), zs + r * math.sin(math.pi * i / segs)) for i in range(segs + 1)]
    for p, q in zip(gl, gl[1:]):
        b.fpoly(B.GLASS, F, [(uc, y, zs), (p[0], y, p[1]), (q[0], y, q[1])], (0, -1, 0))
    fw, fd = 0.09, 0.06
    ri = r - fw
    inner = [(uc - ri * math.cos(math.pi * i / segs), zs + ri * math.sin(math.pi * i / segs)) for i in range(segs + 1)]
    for i in range(segs):
        p, q, pi_, qi = gl[i], gl[i + 1], inner[i], inner[i + 1]
        for yy, sg in ((y - fd, -1), (y + fd, 1)):
            b.fpoly(frame, F, [(p[0], yy, p[1]), (q[0], yy, q[1]), (qi[0], yy, qi[1]), (pi_[0], yy, pi_[1])], (0, sg, 0))
        b.fpoly(frame, F, [(pi_[0], y - fd, pi_[1]), (qi[0], y - fd, qi[1]), (qi[0], y + fd, qi[1]), (pi_[0], y + fd, pi_[1])],
                (uc - (pi_[0] + qi[0]) / 2, 0, zs - (pi_[1] + qi[1]) / 2))
    for a in (30, 60, 90, 120, 150):
        ar = math.radians(a)
        p0 = Vector(F.p(uc - 0.22 * math.cos(ar), y, zs + 0.22 * math.sin(ar)))
        p1 = Vector(F.p(uc - ri * math.cos(ar), y, zs + ri * math.sin(ar)))
        dv = p1 - p0
        b.obox(frame, (p0 + p1) / 2, (dv.length, 0.04, 0.05), dv.to_track_quat('X', 'Z').to_matrix())
    hub = [(uc - 0.22 * math.cos(math.pi * i / 6), zs + 0.22 * math.sin(math.pi * i / 6)) for i in range(7)]
    for yy, sg in ((y - 0.035, -1), (y + 0.035, 1)):
        b.fpoly(frame, F, [(u, yy, z) for (u, z) in hub], (0, sg, 0))
    b.col('glass', F, uc - r, uc + r, y - 0.05, y + 0.05, zs, zs + r)


def pediment(b, F, uc, hw, zb, h, kind, mat=TRIM, d=0.13):
    """Window pediment (naczolek) on a ledge: 'tri' triangular or 'seg' segmental, with two consoles."""
    if kind == 'tri':
        top = [(uc - hw, zb), (uc, zb + h), (uc + hw, zb)]
    else:
        n = 6
        R = (hw * hw + h * h) / (2 * h)
        zc = zb + h - R
        a0 = math.asin(hw / R)
        top = [(uc + R * math.sin(-a0 + 2 * a0 * i / n), zc + R * math.cos(-a0 + 2 * a0 * i / n)) for i in range(n + 1)]
    b.fpoly(mat, F, [(u, -d, z) for (u, z) in top], (0, -1, 0))
    for p, q in zip(top, top[1:]):
        b.fpoly(mat, F, [(p[0], -d, p[1]), (p[0], 0.0, p[1]), (q[0], 0.0, q[1]), (q[0], -d, q[1])], (0, -0.2, 1))
    b.fpoly(mat, F, [(uc - hw, -d, zb), (uc + hw, -d, zb), (uc + hw, 0.0, zb), (uc - hw, 0.0, zb)], (0, 0, -1))
    # ledge (the pediment's horizontal cornice)
    b.box(mat, F, uc - hw + 0.02, uc + hw - 0.02, -d - 0.03, 0.0, zb - 0.08, zb, skip='+y')


def consoles(b, F, us, z_top, mat=TRIM, h=0.32, d=0.12, w=0.12):
    for u in us:
        b.box(mat, F, u - w / 2, u + w / 2, -d, 0.0, z_top - h, z_top, skip='+y+z')
        b.box(mat, F, u - w / 2 + 0.015, u + w / 2 - 0.015, -d * 0.55, 0.0, z_top - h - 0.1, z_top - h, skip='+y+z')


def surround(b, F, u0, u1, zb, zt, mat=TRIM, sb=0.15, sd=0.03, bottom=0.12):
    """Plaster band round an opening (opaska), its inner faces continuing the reveal."""
    b.ring(mat, F, u0 - sb, u1 + sb, zb - bottom, zt + sb, sb, -sd, 0.0, outer=True, back=False, wb=bottom)


def ears(b, F, u0, u1, zt, mat=TRIM, sb=0.15, sd=0.03):
    """Eared surround corners (uszaki) and a keystone."""
    for (a0, a1) in ((u0 - sb - 0.08, u0 - sb), (u1 + sb, u1 + sb + 0.08)):
        b.box(mat, F, a0, a1, -sd, 0.0, zt + sb - 0.22, zt + sb, skip='+y')
    uc = (u0 + u1) / 2
    b.box(mat, F, uc - 0.11, uc + 0.11, -sd - 0.04, 0.0, zt - 0.04, zt + sb + 0.12, skip='+y')


def sill_panel(b, F, u0, u1, z0, z1, mat=TRIM):
    """Raised frame of the panel under a first-floor window (plycina podokienna)."""
    b.ring(mat, F, u0, u1, z0, z1, 0.07, -0.035, 0.0, outer=True, back=False)


def iron_grille(b, F, u0, u1, z0, z1, y=-0.05, n=3):
    """Barred window grille (outside the window)."""
    for k in range(n):
        u = u0 + 0.06 + (u1 - u0 - 0.12) * k / max(1, n - 1)
        b.box(IRON, F, u - 0.012, u + 0.012, y - 0.024, y, z0, z1, skip='-z+z')
    for z in (z0 + 0.12, z1 - 0.12):
        b.box(IRON, F, u0, u1, y - 0.03, y - 0.024, z - 0.02, z + 0.02, skip='+y')


def basement(b, F, u0, u1, zb, zt, t, back=0.3):
    """Basement window (okienko piwniczne) seen from the street: a niche of the wall opening closed at
    `back` by a dark glazed sash, iron bars in front; the wall behind it is solid (patch + collider)."""
    b.fpoly(IRON, F, [(u0, back, zb), (u1, back, zb), (u1, back, zt), (u0, back, zt)], (0, -1, 0))
    b.fpoly(B.GLASS, F, [(u0 + 0.04, back - 0.03, zb + 0.04), (u1 - 0.04, back - 0.03, zb + 0.04), (u1 - 0.04, back - 0.03, zt - 0.04),
                         (u0 + 0.04, back - 0.03, zt - 0.04)], (0, -1, 0))
    for k in range(3):
        u = u0 + 0.14 + (u1 - u0 - 0.28) * k / 2
        b.box(IRON, F, u - 0.013, u + 0.013, 0.03, 0.056, zb, zt, skip='-z+z')
    b.fpoly(INNER, F, [(u0, t, zb), (u1, t, zb), (u1, t, zt), (u0, t, zt)], (0, 1, 0))
    b.col('brick', F, u0, u1, back, t, zb, zt)


def outside_only(b, F, fn, *a, **k):
    """Runs a fitting builder for a window of a closed room and drops the polygons that face into the
    room: they can only be seen from inside, where nobody can go (saves a third of a window)."""
    before = {m: len(pl) for m, pl in b.polys.items()}
    fn(b, F, *a, **k)
    inward = F.dir(0, 1, 0)
    for m, pl in b.polys.items():
        n0 = before.get(m, 0)
        keep = pl[:n0]
        for (pts, rot) in pl[n0:]:
            n = B._newell(pts)
            if n.length > 1e-12 and n.normalized().dot(inward) > 0.7:
                continue
            keep.append((pts, rot))
        b.polys[m] = keep


def curtains(b, F, u0, u1, zb, zt, t, closed=False):
    """Net curtains inside a window (two side drapes, or drawn for the closed flats)."""
    y = t + 0.06
    z0, z1 = zb + (0.15 if closed else 0.25), zt + 0.05
    if closed:
        parts = [(u0 - 0.05, (u0 + u1) / 2 - 0.02), ((u0 + u1) / 2 + 0.02, u1 + 0.05)]
    else:
        parts = [(u0 - 0.12, u0 + 0.22), (u1 - 0.22, u1 + 0.12)]
    for (a0, a1) in parts:
        b.fpoly('bld_textile', F, [(a0, y, z0), (a1, y, z0), (a1, y, z1), (a0, y, z1)], (0, -1, 0))
        if not closed:
            b.fpoly('bld_textile', F, [(a0, y + 0.004, z0), (a1, y + 0.004, z0), (a1, y + 0.004, z1), (a0, y + 0.004, z1)], (0, 1, 0))


def closed_door(b, Fw, uc, z0, y_face, sgn, wd=1.2, hd=2.45, leaves=2):
    """Closed double flat door applied on a wall face (y_face, proud toward sgn*y of frame Fw)."""
    Fd = B.Frame(Fw.p(uc, y_face, 0.0), Fw.yaw + (0.0 if sgn < 0 else math.pi))
    hw = wd / 2
    b.ring(OAK, Fd, -hw - 0.09, hw + 0.09, z0, z0 + hd + 0.09, 0.09, -0.03, 0.0, wb=1e-4, inner=False, outer=True, back=False)
    b.box(OAK, Fd, -hw, hw, -0.012, 0.0, z0 + hd, z0 + hd + 0.01, skip='+y')
    for (a0, a1) in (((-hw, -0.003), (0.003, hw)) if leaves == 2 else ((-hw, hw),)):
        b.panel_grid(OAK, Fd, a0, a1, z0 + 0.005, z0 + hd, -0.025, 0.0, 1, [1.0, 1.5], 0.09, 0.08, inset=0.008, back=False)
    for x in ((-0.07, 0.04) if leaves == 2 else (hw - 0.12,)):
        b.box(IRON, Fd, x, x + 0.03, -0.06, -0.025, z0 + 1.05, z0 + 1.18, skip='+y')


def int_door(b, Fw, uc, z0, t, open_deg=90.0, swing=-1, hinge='left', wd=0.9, hd=2.15):
    """Panelled interior door standing open (cheaper than the kit's): casings on both faces, a leaf with
    two recessed panels on its show face, a handle."""
    u0, u1 = uc - wd / 2, uc + wd / 2
    cw = 0.08
    for yy, sg in ((-0.018, -1), (t + 0.018, 1)):
        for q in ([(u0 - cw, yy, z0), (u0, yy, z0), (u0, yy, z0 + hd), (u0 - cw, yy, z0 + hd)],
                  [(u1, yy, z0), (u1 + cw, yy, z0), (u1 + cw, yy, z0 + hd), (u1, yy, z0 + hd)],
                  [(u0 - cw, yy, z0 + hd), (u1 + cw, yy, z0 + hd), (u1 + cw, yy, z0 + hd + cw), (u0 - cw, yy, z0 + hd + cw)]):
            b.fpoly(OAK, Fw, q, (0, sg, 0))
        yb = yy - sg * 0.018
        b.fpoly(OAK, Fw, [(u0 - cw, yb, z0 + hd + cw), (u1 + cw, yb, z0 + hd + cw), (u1 + cw, yy, z0 + hd + cw), (u0 - cw, yy, z0 + hd + cw)], (0, 0, 1))
    lw = wd - 0.01
    if hinge == 'left':
        LF = Fw.sub(u0 + 0.005, t if swing > 0 else 0.0, 0, swing * math.radians(open_deg))
        ys = (-0.04, 0.0) if swing > 0 else (0.0, 0.04)
    else:
        LF = Fw.sub(u1 - 0.005, t if swing > 0 else 0.0, 0, math.pi - swing * math.radians(open_deg))
        ys = (0.0, 0.04) if swing > 0 else (-0.04, 0.0)
    b.panel_grid(OAK, LF, 0.0, lw, z0 + 0.01, z0 + hd - 0.01, ys[0], ys[1], 1, [1.0, 1.4], 0.1, 0.1, inset=0.01, back=False)
    b.box(IRON, LF, lw - 0.17, lw - 0.07, ys[0] - 0.045, ys[1] + 0.045, z0 + 1.0, z0 + 1.03, skip='-x')


def lamp_rosette(b, F, u, z):
    """Tram-wire anchoring rosette on the facade (cast iron)."""
    b.cyl(IRON, F.p(u, 0.0, z), F.p(u, -0.06, z), 0.13, segs=8, caps=(False, True))
    b.cyl(IRON, F.p(u, -0.06, z), F.p(u, -0.16, z), 0.03, segs=6, caps=(False, True))


# ================================================================================================
# stairs
# ================================================================================================
def flight(b, x0, x1, ys, sgn, n, rs, z0, solid=False, rail_x=None):
    """Straight flight across x0..x1, first riser at y = ys, rising toward sgn * y: n risers of rs, n - 1
    treads of GOING, the last riser onto the landing. Upper flights have a plastered soffit and stringers;
    a solid flight is closed down to z0. Iron balusters and a wooden handrail along x = rail_x."""
    F = B.Frame((0, 0, 0), 0.0 if sgn > 0 else math.pi)
    lx0, lx1 = (x0, x1) if sgn > 0 else (-x1, -x0)
    ly0 = ys * sgn
    lrail = None if rail_x is None else rail_x * sgn
    th = 0.2
    run = (n - 1) * GOING

    def soffit(y):
        return z0 + (y - ly0) * rs / GOING - th

    for k in range(1, n):
        ya, yb = ly0 + (k - 1) * GOING, ly0 + k * GOING
        za, zt = z0 + (k - 1) * rs, z0 + k * rs
        b.fpoly('bld_floor_boards', F, [(lx0, ya, za), (lx1, ya, za), (lx1, ya, zt - 0.035), (lx0, ya, zt - 0.035)], (0, -1, 0))
        wall_side = '+x' if (lrail is not None and abs(lx1 - lrail) > 0.3) else '-x'
        b.box('bld_floor_boards', F, lx0, lx1, ya - 0.03, yb, zt - 0.035, zt, skip='-z+y' + wall_side)
        for xs, nx in ((lx0, -1), (lx1, 1)):
            if lrail is not None and abs(xs - lrail) > 0.3:
                continue          # wall side
            zlo = z0 if solid else soffit(ya)
            zlo2 = z0 if solid else soffit(yb)
            b.fpoly(INNER, F, [(xs, ya, zlo), (xs, yb, zlo2), (xs, yb, zt - 0.035), (xs, ya, zt - 0.035)], (nx, 0, 0))
        b.col('wood', F, lx0, lx1, ya, yb, (z0 - 0.02) if solid else max(z0 - th, zt - 0.42), zt)
    ya = ly0 + run
    b.fpoly('bld_floor_boards', F, [(lx0, ya, z0 + (n - 1) * rs), (lx1, ya, z0 + (n - 1) * rs), (lx1, ya, z0 + n * rs), (lx0, ya, z0 + n * rs)], (0, -1, 0))
    if solid:
        b.fpoly(INNER, F, [(lx0, ya, z0), (lx1, ya, z0), (lx1, ya, z0 + (n - 1) * rs), (lx0, ya, z0 + (n - 1) * rs)], (0, 1, 0))
    else:
        b.fpoly(INNER, F, [(lx0, ly0, soffit(ly0)), (lx1, ly0, soffit(ly0)), (lx1, ly0 + run, soffit(ly0 + run)), (lx0, ly0 + run, soffit(ly0 + run))],
                (0, 0.3, -1))
    if lrail is not None:
        xr = lrail
        hr = 0.92
        p_start = Vector(F.p(xr, ly0 + GOING * 0.5, z0 + rs + hr))
        p_end = Vector(F.p(xr, ly0 + run - GOING * 0.5, z0 + (n - 1) * rs + hr))
        d = p_end - p_start
        b.obox(OAK, (p_start + p_end) / 2, (d.length + 0.12, 0.06, 0.06), d.to_track_quat('X', 'Z').to_matrix())
        for k in range(1, n):
            yc = ly0 + (k - 0.5) * GOING
            zt = z0 + k * rs
            zr = z0 + rs + hr + (yc - (ly0 + GOING * 0.5)) * rs / GOING
            if k % 2:
                b.box(IRON, F, xr - 0.012, xr + 0.012, yc - 0.012, yc + 0.012, zt, zr - 0.03, skip='-z+z')
            b.col('steel', F, xr - 0.04, xr + 0.04, ly0 + (k - 1) * GOING, ly0 + k * GOING, zt, zt + 0.95)
        # newel at the foot
        b.box(IRON, F, xr - 0.03, xr + 0.03, ly0 + 0.02, ly0 + 0.08, z0 + rs, z0 + rs + hr + 0.05)


def rail(b, pts, z, h=0.95):
    """Landing railing: wooden handrail on iron balusters along a polyline (building frame)."""
    for a, c in zip(pts, pts[1:]):
        dx, dy = c[0] - a[0], c[1] - a[1]
        Ln = math.hypot(dx, dy)
        S = B.Frame((a[0], a[1], 0.0), math.atan2(dy, dx))
        b.box(OAK, S, -0.03, Ln + 0.03, -0.03, 0.03, z + h - 0.06, z + h)
        b.box(IRON, S, 0.0, Ln, -0.012, 0.012, z + 0.06, z + 0.09, skip='-x+x')
        k = max(1, int(Ln / 0.2))
        for i in range(k + 1):
            x = Ln * i / k
            b.box(IRON, S, x - 0.012, x + 0.012, -0.012, 0.012, z, z + h - 0.06, skip='-z+z')
        b.col('steel', S, 0.0, Ln, -0.04, 0.04, z, z + h)


def staircase(b):
    """Dog-leg stairs from the ground floor to the third floor: east flight up to the half-landing at the
    courtyard wall, west flight back to the next landing; railings round the well."""
    for i in range(3):
        n, rs = RISERS[i], rise(i)
        yh = LAND + (n - 1) * GOING
        zh = L[i] + n * rs
        flight(b, WELL1, SH1, LAND, 1, n, rs, L[i], solid=(i == 0), rail_x=WELL1 + 0.03)
        flight(b, SH0, WELL0, yh, -1, n, rs, zh, rail_x=WELL0 - 0.03)
        B.slab(b, SH0, SH1, yh, IY1, zh, 0.2, top='bld_concrete', bottom=INNER, edge=INNER, col='concrete')
        rail(b, [(WELL0 - 0.03, yh + 0.03), (WELL1 + 0.03, yh + 0.03)], zh)
        if i > 0:
            rail(b, [(WELL0 - 0.03, LAND - 0.03), (WELL1 + 0.03, LAND - 0.03)], L[i])
    # top landing (3rd floor): railing round the open well
    rail(b, [(WELL0 - 0.03, LAND - 0.03), (SH1 - 0.02, LAND - 0.03)], L[3])


# ================================================================================================
# shell
# ================================================================================================
def roof_top(y):
    """Roof surface height at y (gable, ridge along x at y = 0)."""
    return ZE + (min(y - (Y0 - OVER), (Y1 + OVER) - y)) * TP


def exterior(b):
    global ZE
    O = B.Opening
    R = B.roof(b, X0, X1, Y0, Y1, Z_WALL, kind='gable', pitch=PITCH, overhang=OVER, verge=-TS, thick=0.18, mat=ROOF,
               under='bld_wood_planks', fascia='bld_wood_paint', proj=0.68, gutters=ROOF, col='wood',
               downpipes=[(-9.4, Y0), (9.4, Y0), (-9.4, Y1), (9.4, Y1), (4.6, Y1)])
    ZE = R['z_edge']
    E = R['wall_top']
    # ---- street wall: ground-floor part (shops, gateway, basement windows) and the upper part ----------------
    gf = []
    for (a, c) in SHOP_W:
        gf.append(O('shop', uf(a), uf(c), 0.55, SHOP_TOP, frame_y=0.08))
        m = (a + c) / 2
        gf.append(O('basement', uf(m - 0.36), uf(m + 0.36), 0.1, 0.42, reveal=0.3, reveal_mat=STONE, reveal_mat_in=STONE, sill_mat=STONE))
    for c in (-5.4, 5.4):
        gf.append(O('door', uf(c - 0.65), uf(c + 0.65), 0.0, SHOP_TOP, frame_y=0.1, sill_mat=STONE))
    gf.append(O('gate', uf(-GATE_HW), uf(GATE_HW), 0.0, GATE_SPRING + GATE_HW, reveal=0.35, sill_mat=STONE))
    Ff = B.wall(b, (X0, Y0), (X1, Y0), TF, -0.6, ZSPLIT, gf, out=BASE, inn=INNER, caps=(False, False), top=False,
                out_from=0.55, in_from=0.0)
    up = []
    for a in AXES:
        hw = 0.65
        if a == 0.0:
            up.append(O('door', uf(-0.7), uf(0.7), Z_BAL1, UP1[1], frame_y=0.12, sill_mat=STONE, axis=a, fl=1))
        else:
            up.append(O('window', uf(a - hw), uf(a + hw), UP1[0], UP1[1], frame_y=0.12, axis=a, fl=1))
        if a in (-5.4, 5.4):
            up.append(O('door', uf(a - hw), uf(a + hw), Z_BAL2, UP2[1], frame_y=0.12, sill_mat=STONE, axis=a, fl=2))
        else:
            up.append(O('window', uf(a - hw), uf(a + hw), UP2[0], UP2[1], frame_y=0.12, axis=a, fl=2))
        up.append(O('window', uf(a - 0.625), uf(a + 0.625), UP3[0], UP3[1], frame_y=0.12, axis=a, fl=3))
    B.wall(b, (X0, Y0), (X1, Y0), TF, ZSPLIT, E, up, out=FACADE, inn=INNER, caps=(False, False), top=False)
    # granite plinth in front of the street wall
    pops = [O(o.kind, o.u0, o.u1, o.zb, o.zt, reveal_mat=STONE, sill_mat=STONE) for o in gf if o.zb < 0.55]
    B.wall(b, (X0, Y0 - 0.05), (X1, Y0 - 0.05), 0.05, -0.6, 0.55, pops, out=STONE, inn=None, caps=(True, True), col=None, inner=False)
    # ---- courtyard wall ----------------------------------------------------------------------------------
    bk = []
    for x in (-8.1, -5.4, -2.7, 5.7, 8.1):
        bk.append(O('window', ub(x + 0.55), ub(x - 0.55), 1.3, 2.9, frame_y=0.1, grille=True, axis=x, fl=0))
        bk.append(O('basement', ub(x + 0.35), ub(x - 0.35), 0.08, 0.38, reveal=0.25, reveal_mat='bld_concrete',
                    reveal_mat_in='bld_concrete', sill_mat='bld_concrete'))
    bk.append(O('gate', ub(GATE_HW), ub(-GATE_HW), 0.0, GATE_SPRING + GATE_HW, reveal=0.25, sill_mat=STONE))
    for i, zh in enumerate([L[0] + RISERS[0] * rise(0), L[1] + RISERS[1] * rise(1), L[2] + RISERS[2] * rise(2), 12.95]):
        zb = zh + 0.9 if i < 3 else zh
        bk.append(O('window', ub(3.15 + 0.55), ub(3.15 - 0.55), zb, zb + 1.5, frame_y=0.1, axis=3.15, fl=-1))
    for fl in (1, 2, 3):
        z = L[fl]
        for x in (-8.1, -5.4, -2.7, 0.0, 8.1):
            bk.append(O('window', ub(x + 0.6), ub(x - 0.6), z + 0.9, z + 2.75, frame_y=0.1, axis=x, fl=fl))
        bk.append(O('window', ub(5.7 + 0.4), ub(5.7 - 0.4), z + 1.25, z + 2.75, frame_y=0.1, axis=5.7, fl=fl, small=True))
    Fb = B.wall(b, (X1, Y1), (X0, Y1), TB, -0.6, E, bk, out=YARD, inn=INNER, caps=(False, False), top=False, out_from=0.45, in_from=0.0)
    pops = [O(o.kind, o.u0, o.u1, o.zb, o.zt, reveal_mat='bld_concrete', sill_mat='bld_concrete') for o in bk if o.zb < 0.45]
    B.wall(b, (X1, Y1 + 0.04), (X0, Y1 + 0.04), 0.04, -0.6, 0.45, pops, out='bld_concrete', inn=None, caps=(True, True), col=None, inner=False)
    # ---- firewalls: blank brick, rising PARAPET above the roof surface, tin coping -----------------------------
    c_lo = ZE + PARAPET + OVER * TP                 # parapet top at the eave line (u measured from the front end)
    c_hi = ZE + PARAPET + (D + OVER) * TP
    for side, p0, p1 in (('left', (X0, Y1), (X0, Y0)), ('right', (X1, Y0), (X1, Y1))):
        B.wall(b, p0, p1, TS, -0.6, E, [], out=FIRE, inn=INNER, caps=(False, False), top=False, in_from=0.0)
        if side == 'right':
            planes = [(-TP, 1.0, c_lo), (TP, 1.0, c_hi)]
        else:
            planes = [(TP, 1.0, c_hi), (-TP, 1.0, c_lo)]
        B.wall(b, p0, p1, TS, E, R['z_ridge'] + PARAPET + 0.2, [], out=FIRE, inn=INNER, caps=(False, False), clip=planes, col=None)
        xs = (X0, X0 + TS) if side == 'left' else (X1 - TS, X1)
        z_end = ZE + PARAPET + OVER * TP
        for (yy, sg) in ((Y0, -1), (Y1, 1)):
            # end of the parapet; it starts on the cornice so the wall top behind the cornice does not show
            ye = yy + sg * 0.005
            b.poly(FIRE, [(xs[0], ye, Z_WALL - 0.02), (xs[1], ye, Z_WALL - 0.02), (xs[1], ye, z_end), (xs[0], ye, z_end)], normal=(0, sg, 0))
        # coping (sheet metal) along both slopes
        xm = (xs[0] + xs[1]) / 2
        for (ya, yb) in ((Y0, 0.0), (Y1, 0.0)):
            pa = Vector((xm, ya, ZE + PARAPET + (min(ya - (Y0 - OVER), (Y1 + OVER) - ya)) * TP + 0.03))
            pb = Vector((xm, yb, R['z_ridge'] + PARAPET + 0.03))
            dv = pb - pa
            b.obox(ROOF, (pa + pb) / 2, (dv.length + 0.05, TS + 0.1, 0.06), dv.to_track_quat('X', 'Z').to_matrix())
        # colliders for the parapet above the roof bands
        xc0, xc1 = xs
        for k in range(6):
            ya, yb = Y0 + k * 1.0, Y0 + (k + 1) * 1.0
            b.col('brick', b.F, xc0, xc1, ya, yb, roof_top(yb) - 0.3, roof_top(ya) + PARAPET)
            b.col('brick', b.F, xc0, xc1, -yb, -ya, roof_top(yb) - 0.3, roof_top(ya) + PARAPET)
    firewall_marks(b)
    # chimney stacks: groups on the firewalls and the spine wall
    for (cx, cy, cw, cd) in ((X0 + TS / 2, -2.3, 0.62, 1.15), (X0 + TS / 2, 2.1, 0.62, 0.9), (X1 - TS / 2, -2.0, 0.62, 1.15),
                             (X1 - TS / 2, 2.4, 0.62, 0.9), (-5.0, 0.0, 1.1, 0.55)):
        zr = roof_top(cy) + (PARAPET if abs(cx) > 9 else 0.0)
        B.chimney(b, cx, cy, cw, cd, zr - 0.6, R['z_ridge'] + 1.15)
    return R, Ff, Fb, gf, up, bk


def firewall_marks(b):
    """Left firewall: the outline of a pulled-down two-storey neighbour (patches of its plaster, a soot
    band along its gable roof line, dark stripes where its floors were). Right firewall: a faded painted
    advertisement of a coal and firewood yard, as on many Warsaw firewalls."""
    import random
    rnd = random.Random(1939)
    xl = X0 - 0.004

    def ragged(pts, amp, step=0.7, closed=True):
        """Densifies a polyline and jitters the new points (broken plaster edges)."""
        out = []
        n = len(pts)
        for i in range(n if closed else n - 1):
            a, c = pts[i], pts[(i + 1) % n]
            L_ = math.hypot(c[0] - a[0], c[1] - a[1])
            k = max(1, int(L_ / step))
            for j in range(k):
                t_ = j / k
                y, z = a[0] + (c[0] - a[0]) * t_, a[1] + (c[1] - a[1]) * t_
                if j and z > -0.5:
                    y += (rnd.random() - 0.5) * amp
                    z += (rnd.random() - 0.5) * amp
                out.append((y, z))
        if not closed:
            out.append(pts[-1])
        return out

    # old render of the neighbour's rooms: two storeys and the gable of its roof
    ghost = ragged([(Y1 - 0.35, -0.6), (Y1 - 0.35, 7.0), (0.0, 10.2), (Y0 + 0.3, 7.0), (Y0 + 0.3, -0.6)], 0.32)
    b.poly(BASE, [(xl, y, z) for (y, z) in ghost], normal=(-1, 0, 0))
    soot = [(Y0 + 0.3, 7.0), (0.0, 10.2), (Y1 - 0.35, 7.0)]
    for (pa, pb) in zip(soot, soot[1:]):
        b.poly('bld_brick_dark', [(xl - 0.002, pa[0], pa[1] - 0.05), (xl - 0.002, pb[0], pb[1] - 0.05), (xl - 0.002, pb[0], pb[1] + 0.3),
                                  (xl - 0.002, pa[0], pa[1] + 0.3)], normal=(-1, 0, 0))
    # beam pockets of its floors (sooty stripes)
    for zf in (3.5, 6.85):
        b.poly('bld_brick_dark', [(xl - 0.002, Y0 + 0.5, zf), (xl - 0.002, Y1 - 0.6, zf), (xl - 0.002, Y1 - 0.6, zf + 0.18),
                                  (xl - 0.002, Y0 + 0.5, zf + 0.18)], normal=(-1, 0, 0))
    # remnants of the painted walls of its rooms
    for (y0_, y1_, z0_, z1_) in ((-4.6, -0.9, 3.85, 6.6), (0.4, 4.9, 0.4, 3.25), (-5.2, -2.6, 0.5, 2.9)):
        patch = ragged([(y0_, z0_), (y1_, z0_), (y1_, z1_), (y0_, z1_)], 0.35, step=0.8)
        b.poly(STRUCT, [(xl - 0.001, y, z) for (y, z) in patch], normal=(-1, 0, 0))
    # advertisement (right firewall, read from +x): faded paint on a whitewashed ground
    xr = X1 + 0.004
    Fa = B.Frame((xr, 0.0, 0.0), math.pi / 2)
    b.fpoly(STRUCT, Fa, [(-4.3, 0.0, 9.3), (4.3, 0.0, 9.3), (4.3, 0.0, 12.55), (-4.3, 0.0, 12.55)], (0, -1, 0))
    for (z0, z1) in ((9.42, 9.5), (12.35, 12.43)):
        b.fpoly(IRON, Fa, [(-4.15, -0.002, z0), (4.15, -0.002, z0), (4.15, -0.002, z1), (-4.15, -0.002, z1)], (0, -1, 0))
    B.text(b, Fa, 'SKŁAD WĘGLA', 0.0, 11.35, -0.003, IRON, size=1.05)
    B.text(b, Fa, 'KOKS · DRZEWO', 0.0, 10.05, -0.003, 'bld_brick_dark', size=0.62)
    # thirty years of weather: the whitewash ground has flaked off at the edges and the brick shows
    # through (brick material in front of the ground and its border lines, behind the letters)
    for (u0, u1, z0, z1) in ((-4.42, -3.05, 9.18, 9.95), (3.15, 4.42, 11.95, 12.68), (3.72, 4.42, 10.25, 11.0),
                             (-2.65, -1.25, 12.22, 12.68), (1.15, 2.95, 9.18, 9.6), (-4.42, -4.0, 11.2, 12.1)):
        patch = ragged([(u0, z0), (u1, z0), (u1, z1), (u0, z1)], 0.2, step=0.28)
        b.fpoly(FIRE, Fa, [(u, -0.0025, z) for (u, z) in patch], (0, -1, 0))


# ================================================================================================
# street facade
# ================================================================================================
def street_facade(b, Ff, gf, up):
    t = TF
    # --- shops ---------------------------------------------------------------------------------------
    for (a, c) in SHOP_W:
        green = c < 0
        B.shop_window(b, Ff, uf(a), uf(c), 0.55, SHOP_TOP, t, fy=0.08, mullions=1, frame='bld_wood_paint' if green else OAK, cover_z=0.0)
        m = (a + c) / 2
        basement(b, Ff, uf(m - 0.36), uf(m + 0.36), 0.1, 0.42, t)
    for c, green in ((-5.4, True), (5.4, False)):
        B.door(b, Ff, uf(c - 0.65), uf(c + 0.65), 0.0, SHOP_TOP, t, leaves=2, fan=0.6, glazed=True, panels=(1, [0.8, 1.5]),
               opens=(100, 100), frame='bld_wood_paint' if green else OAK, leaf='bld_wood_paint' if green else OAK, marker=True)
        B.steps(b, Ff, uf(c - 0.8), uf(c + 0.8), -0.05, 1, rise=0.12, going=0.32, z_top=-0.01)
    # bakery: green wooden portal with its fascia sign
    ops = [(uf(-8.9), uf(-7.3), 'window', 0.55, SHOP_TOP), (uf(-6.05), uf(-4.75), 'door', 0.0, SHOP_TOP), (uf(-3.4), uf(-2.0), 'window', 0.55, SHOP_TOP)]
    B.shopfront(b, Ff, uf(-9.15), uf(-1.85), 4.05, ops, mat='bld_wood_paint', sign='PIEKARNIA', depth=0.09)
    # draper's: enamel sign board over the openings, canvas awnings over the display windows
    b.box(IRON, Ff, uf(2.0), uf(8.9), -0.05, 0.0, 3.5, 4.02, skip='+y')
    b.box(PAINT, Ff, uf(2.0) - 0.02, uf(8.9) + 0.02, -0.055, -0.05, 3.5, 3.53, skip='+y+z')
    b.box(PAINT, Ff, uf(2.0) - 0.02, uf(8.9) + 0.02, -0.055, -0.05, 3.99, 4.02, skip='+y-z')
    B.text(b, Ff, 'SKŁAD BŁAWATNY', uf(5.45), 3.76, -0.053, PAINT, size=0.34)
    for (a, c) in SHOP_W[2:]:
        awning(b, Ff, uf(a) - 0.12, uf(c) + 0.12, 3.45, 1.05)
    # --- ground-floor rustication (light blocks on the grey wall) ------------------------------------
    rows = [0.55 + 0.39 * k for k in range(9)]
    Ro = GATE_HW + VOUS[0]
    piers = [(uf(-10.0), uf(-9.15)), (uf(-1.85), uf(-GATE_HW)), (uf(GATE_HW), uf(2.0)), (uf(3.4), uf(4.75)),
             (uf(6.05), uf(7.3)), (uf(8.9), uf(10.0))]
    for (p0, p1) in piers:
        for z in rows:
            za, zb = z + 0.045, min(z + 0.39, 3.5 if (p0 > uf(2.0) and p1 < uf(8.95)) else 4.06)
            if zb - za < 0.1:
                continue
            a0, a1 = p0, p1
            # beside the gateway, above the springing, stop at the voussoirs
            zm = (za + zb) / 2
            if zm > GATE_SPRING + 0.15 and (abs(p0 - uf(GATE_HW)) < 1e-6 or abs(p1 - uf(-GATE_HW)) < 1e-6):
                hw = math.sqrt(max(0.0, Ro * Ro - (zm - GATE_SPRING) ** 2))
                if p1 <= uf(0.0):
                    a1 = min(p1, uf(-hw))
                else:
                    a0 = max(p0, uf(hw))
                if a1 - a0 < 0.05:
                    continue
            proud(b, Ff, a0, a1, za, zb, 0.035, STRUCT)
    # --- gateway -------------------------------------------------------------------------------------
    gate(b, Ff, 'front')
    # house number plate and a tram-wire rosette
    b.box(IRON, Ff, uf(1.62), uf(2.0) - 0.04, -0.045, -0.03, 2.25, 2.55, skip='+y')
    B.text(b, Ff, '47', uf(1.79), 2.4, -0.047, PAINT, size=0.2)
    lamp_rosette(b, Ff, uf(-9.05), 6.6)
    lamp_rosette(b, Ff, uf(9.05), 6.6)
    # --- string course over the ground floor, sill courses ---------------------------------------------
    STR = [(0.0, 0.0), (0.04, 0.0), (0.04, 0.05), (0.16, 0.11), (0.19, 0.17), (0.19, 0.29), (0.23, 0.33), (0.23, 0.4), (0.0, 0.4)]
    B.sweep(b, TRIM, [(X0, Y0), (X1, Y0)], ZSPLIT - 0.4, STR)
    flat_faces(b, TRIM, X0, X1, Y0, 0.23, ZSPLIT, 0.04, ZSPLIT - 0.4)
    b.col('brick', b.F, X0, X1, Y0 - 0.23, Y0, ZSPLIT - 0.4, ZSPLIT)
    for (z, h) in ((UP2[0] - 0.33, 0.12), (UP3[0] - 0.29, 0.11)):
        cuts = sorted((o.u0 - 0.17, o.u1 + 0.17) for o in up if o.kind == 'door' and o.zb < z + h and o.zt > z)
        u = 0.0
        for (c0, c1) in cuts + [(W, W)]:
            if c0 - u > 0.05:
                b.box(TRIM, Ff, u, c0, -0.07, 0.0, z, z + h, skip='+y')
            u = c1
    # --- quoins and the central lesenes ------------------------------------------------------------
    for (uc, sg) in ((0.0, 1), (W, -1)):
        z, k = ZSPLIT + 0.02, 0
        while z < 14.6 - 0.1:
            zt = min(14.6, z + 0.42)
            wq = 0.78 if k % 2 == 0 else 0.52
            a0, a1 = (uc, uc + wq) if sg > 0 else (uc - wq, uc)
            b.box(STRUCT, Ff, a0, a1, -0.045, 0.0, z + 0.05, zt, skip='+y')
            z, k = zt, k + 1
    for xc in (-1.4, 1.4):
        b.box(STRUCT, Ff, uf(xc - 0.2), uf(xc + 0.2), -0.04, 0.0, ZSPLIT, 14.6, skip='+y-z+z')
        b.box(TRIM, Ff, uf(xc - 0.25), uf(xc + 0.25), -0.07, 0.0, ZSPLIT, ZSPLIT + 0.25, skip='+y-z')
    # --- windows ---------------------------------------------------------------------------------------
    for o in up:
        a = o.get('axis')
        fl = o.get('fl')
        u0, u1, zb, zt = o.u0, o.u1, o.zb, o.zt
        if o.kind == 'window':
            if fl == 3:
                outside_only(b, Ff, B.window, u0, u1, zb, zt, t, style='cross', fy=0.12, surround=TRIM, double=True, bars=1, transom=0.28)
            else:
                B.window(b, Ff, u0, u1, zb, zt, t, style='cross', fy=0.12, surround=TRIM, head=(TRIM if fl == 2 else None),
                         double=True, bars=1, transom=0.28)
        else:
            B.door(b, Ff, u0, u1, zb, zt, t, leaves=2, fan=0.5, glazed=True, panels=(1, [0.7, 1.9]), opens=(78, 84),
                   frame=PAINT, leaf=PAINT, fy=0.12, fd=0.08)
            surround(b, Ff, u0, u1, zb, zt, bottom=0.001)
            if fl == 2:
                hz = zt + 0.14
                b.box(TRIM, Ff, u0 - 0.24, u1 + 0.24, -0.05, 0.0, hz, hz + 0.05, skip='+y')
                b.box(TRIM, Ff, u0 - 0.29, u1 + 0.29, -0.1, 0.0, hz + 0.05, hz + 0.13, skip='+y')
        if fl == 1:
            uc = (u0 + u1) / 2
            if a in (-8.1, 8.1, -2.7, 2.7):
                pediment(b, Ff, uc, 0.98, zt + 0.32, 0.42 if a in (-8.1, 8.1) else 0.3, 'tri' if a in (-8.1, 8.1) else 'seg')
                consoles(b, Ff, (u0 - 0.21, u1 + 0.21), zt + 0.24)
            elif a == 0.0:
                pediment(b, Ff, uc, 1.12, zt + 0.32, 0.38, 'seg')
                consoles(b, Ff, (u0 - 0.21, u1 + 0.21), zt + 0.24)
            if o.kind == 'window':
                sill_panel(b, Ff, u0 - 0.05, u1 + 0.05, Z_BAL1 + 0.02, zb - 0.2)
        if fl == 2 and o.kind == 'window':
            b.box(TRIM, Ff, u0 - 0.04, u1 + 0.04, -0.05, 0.0, zb - 0.16, zb - 0.12, skip='+y')
        if fl == 3:
            ears(b, Ff, u0, u1, zt)
        if fl in (1, 2) and o.kind == 'window':
            curtains(b, Ff, u0, u1, zb, zt, t)
        if fl == 3:
            curtains(b, Ff, u0, u1, zb, zt, t, closed=True)
    # balconies: one over the gateway, two on the second floor
    balcony(b, Ff, uf(-1.3), uf(1.3), 0.95, Z_BAL1, [uf(-1.15), uf(1.15)], drop=0.5)
    for a in (-5.4, 5.4):
        balcony(b, Ff, uf(a - 1.05), uf(a + 1.05), 0.82, Z_BAL2, [uf(a - 0.93), uf(a + 0.93)], drop=0.5)
    # --- frieze, modillions and the crowning cornice -------------------------------------------------
    b.box(TRIM, Ff, 0.0, W, -0.05, 0.0, 14.62, 14.7, skip='+y')
    b.box(TRIM, Ff, 0.0, W, -0.02, 0.0, 14.7, Z_CORN, skip='+y-z')
    CROWN = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.06), (0.13, 0.12), (0.13, 0.2), (0.52, 0.25), (0.56, 0.28), (0.56, 0.44),
             (0.6, 0.48), (0.68, 0.6), (0.68, 0.7), (0.0, 0.7)]
    B.sweep(b, TRIM, [(X0, Y0), (X1, Y0)], Z_CORN, CROWN)
    flat_faces(b, TRIM, X0, X1, Y0, 0.68, Z_WALL, 0.06, Z_CORN)
    b.col('brick', b.F, X0, X1, Y0 - 0.68, Y0, Z_CORN + 0.2, Z_WALL)
    k = 0
    u = 0.42
    while u < W - 0.3:
        b.box(TRIM, Ff, u - 0.065, u + 0.065, -0.46, 0.0, Z_CORN + 0.06, Z_CORN + 0.245, skip='+z+y')
        u += 0.56
        k += 1
    # attic crown over the centre axis with the year of building
    attic_crown(b)


def awning(b, F, u0, u1, z_top, depth, drop=0.75):
    """Retractable canvas awning (markiza): sloping canvas, side cheeks, valance, iron arms."""
    zb = z_top - drop
    T = 'bld_textile'
    b.fpoly(T, F, [(u0, 0.0, z_top), (u1, 0.0, z_top), (u1, -depth, zb), (u0, -depth, zb)], (0, -0.6, 1))
    b.fpoly(T, F, [(u0, -0.004, z_top - 0.004), (u0, -depth, zb - 0.004), (u1, -depth, zb - 0.004), (u1, -0.004, z_top - 0.004)], (0, 0.6, -1))
    for uu, sg in ((u0, -1), (u1, 1)):
        b.fpoly(T, F, [(uu, 0.0, z_top), (uu, -depth, zb), (uu, -depth, zb - 0.2), (uu, 0.0, z_top - 0.12)], (sg, 0, 0))
        b.fpoly(T, F, [(uu, 0.0, z_top), (uu, 0.0, z_top - 0.12), (uu, -depth, zb - 0.2), (uu, -depth, zb)], (-sg, 0, 0))
    b.fpoly(T, F, [(u0, -depth, zb - 0.2), (u1, -depth, zb - 0.2), (u1, -depth, zb), (u0, -depth, zb)], (0, -1, 0))
    b.fpoly(T, F, [(u1, -depth + 0.004, zb - 0.2), (u0, -depth + 0.004, zb - 0.2), (u0, -depth + 0.004, zb), (u1, -depth + 0.004, zb)], (0, 1, 0))
    b.box(IRON, F, u0 - 0.04, u1 + 0.04, -0.12, 0.0, z_top, z_top + 0.1, skip='+y')
    for uu in (u0 + 0.05, u1 - 0.05):
        p0 = Vector(F.p(uu, 0.0, z_top - 0.95))
        p1 = Vector(F.p(uu, -depth + 0.02, zb + 0.02))
        dv = p1 - p0
        b.obox(IRON, (p0 + p1) / 2, (dv.length, 0.025, 0.025), dv.to_track_quat('X', 'Z').to_matrix())


def balcony(b, F, u0, u1, depth, z, cons, drop=0.55, h=1.0):
    """Balcony on consoles: slab with a moulded edge, wrought-iron railing (bars, rails, corner posts)."""
    b.box('bld_concrete', F, u0, u1, -depth, 0.0, z - 0.14, z, skip='+y')
    b.box(TRIM, F, u0 - 0.03, u1 + 0.03, -depth - 0.03, 0.0, z - 0.2, z - 0.12, skip='+y')
    for u in cons:
        b.fpoly(TRIM, F, [(u - 0.07, 0.0, z - 0.2), (u - 0.07, -depth + 0.12, z - 0.2), (u - 0.07, -0.12, z - 0.2 - drop * 0.6), (u - 0.07, 0.0, z - 0.2 - drop)], (-1, 0, 0))
        b.fpoly(TRIM, F, [(u + 0.07, 0.0, z - 0.2), (u + 0.07, 0.0, z - 0.2 - drop), (u + 0.07, -0.12, z - 0.2 - drop * 0.6), (u + 0.07, -depth + 0.12, z - 0.2)], (1, 0, 0))
        b.fpoly(TRIM, F, [(u - 0.07, -depth + 0.12, z - 0.2), (u + 0.07, -depth + 0.12, z - 0.2), (u + 0.07, -0.12, z - 0.2 - drop * 0.6), (u - 0.07, -0.12, z - 0.2 - drop * 0.6)], (0, -1, -1))
        b.fpoly(TRIM, F, [(u - 0.07, -0.12, z - 0.2 - drop * 0.6), (u + 0.07, -0.12, z - 0.2 - drop * 0.6), (u + 0.07, 0.0, z - 0.2 - drop), (u - 0.07, 0.0, z - 0.2 - drop)], (0, -1, -0.3))
    path = [(u0 + 0.04, -0.02), (u0 + 0.04, -depth + 0.04), (u1 - 0.04, -depth + 0.04), (u1 - 0.04, -0.02)]
    for a, c in zip(path, path[1:]):
        Ln = math.hypot(c[0] - a[0], c[1] - a[1])
        S = F.sub(a[0], a[1], 0, math.atan2(c[1] - a[1], c[0] - a[0]))
        b.box(IRON, S, 0, Ln, -0.022, 0.022, z + h - 0.045, z + h)
        b.box(IRON, S, 0, Ln, -0.012, 0.012, z + 0.07, z + 0.1, skip='-x+x')
        b.box(IRON, S, 0, Ln, -0.01, 0.01, z + h - 0.25, z + h - 0.22, skip='-x+x')
        k = max(1, int(Ln / 0.15))
        for i in range(1, k):
            xx = Ln * i / k
            zb_ = z + h - 0.22 if i % 2 else z     # short bars in the upper frieze between the long ones
            b.box(IRON, S, xx - 0.008, xx + 0.008, -0.008, 0.008, zb_, z + h - 0.045, skip='-z+z')
        b.col('steel', S, 0, Ln, -0.03, 0.03, z, z + h)
    for (pu, pv) in path:
        b.box(IRON, F, pu - 0.02, pu + 0.02, pv - 0.02, pv + 0.02, z, z + h + 0.06)
    b.col('concrete', F, u0, u1, -depth, 0.0, z - 0.2, z)


def gate(b, F, which):
    """Gateway arch (brama): spandrels, voussoirs, the oak gate (front only) with its fanlight."""
    t = TF if which == 'front' else TB
    if which == 'front':
        u0, u1 = uf(-GATE_HW), uf(GATE_HW)
        arch_fill(b, F, u0, u1, GATE_SPRING, t, BASE, INNER, 0.35)
        voussoirs(b, F, (u0 + u1) / 2, GATE_HW, GATE_SPRING)
        B.door(b, F, u0, u1, 0.0, GATE_SPRING, t, leaves=2, fan=0.0, opens=(97, 97), panels=(2, [1.0, 1.2, 0.8]),
               frame=OAK, leaf=OAK, fy=0.35, fd=0.12, marker=True, handle=IRON)
        fanlight(b, F, (u0 + u1) / 2, GATE_HW, GATE_SPRING, 0.41)
        # markers along the passage keep the navigation lane open through its whole depth
        b.door_marker(b.F, 0.0, -2.4, 0.0)
        b.door_marker(b.F, 0.0, 2.4, 0.0)
        # firing positions just inside the gateway, beside the opened leaves (street side and courtyard side)
        for xs in (-0.95, 0.95):
            b.cover(b.F, xs, IY0 + 0.65, 0.0)
            b.cover(b.F, xs, IY1 - 0.6, 0.0)
        # wheel guards (odbojniki) at the foot of the jambs
        for uu in (u0 + 0.12, u1 - 0.12):
            b.cyl(STONE, F.p(uu, -0.06, -0.6), F.p(uu, -0.06, 0.55), 0.13, segs=7, caps=(False, True))
            b.col('concrete', F, uu - 0.13, uu + 0.13, -0.19, 0.07, 0.0, 0.55)
    else:
        u0, u1 = ub(GATE_HW), ub(-GATE_HW)
        arch_fill(b, F, u0, u1, GATE_SPRING, t, YARD, INNER, 0.25)
        b.box(YARD, F, u0 - 0.2, u1 + 0.2, -0.03, 0.0, GATE_SPRING + GATE_HW + 0.08, GATE_SPRING + GATE_HW + 0.2, skip='+y')
        b.door_marker(F, (u0 + u1) / 2, t / 2, 0.0)


def attic_crown(b):
    """Attic crown (szczyt attyki) on the cornice over the centre axis: panel with the year, segmental top,
    end pedestals with vases."""
    x0, x1 = -2.1, 2.1
    y0, y1 = Y0 + 0.05, Y0 + 0.3
    z0, z1 = Z_WALL, Z_WALL + 0.95
    F = B.Frame((x0, y0, 0.0), 0.0)
    Ln = x1 - x0
    # body
    b.box(FACADE, F, 0.0, Ln, 0.0, y1 - y0, z0, z1, skip='-z')
    n = 8
    hw, h = Ln / 2 - 0.35, 0.55
    R = (hw * hw + h * h) / (2 * h)
    zc = z1 + h - R
    a0 = math.asin(hw / R)
    arc = [(Ln / 2 + R * math.sin(-a0 + 2 * a0 * i / n), zc + R * math.cos(-a0 + 2 * a0 * i / n)) for i in range(n + 1)]
    for yy, sg in ((0.0, -1), (y1 - y0, 1)):
        b.fpoly(FACADE, F, [(u, yy, z) for (u, z) in arc], (0, sg, 0))
    for p, q in zip(arc, arc[1:]):
        b.fpoly(TRIM, F, [(p[0], -0.06, p[1] + 0.07), (p[0], y1 - y0 + 0.04, p[1] + 0.07), (q[0], y1 - y0 + 0.04, q[1] + 0.07), (q[0], -0.06, q[1] + 0.07)], (0, 0, 1))
        b.fpoly(TRIM, F, [(p[0], -0.06, p[1]), (q[0], -0.06, q[1]), (q[0], -0.06, q[1] + 0.07), (p[0], -0.06, p[1] + 0.07)], (0, -1, 0))
    b.box(TRIM, F, 0.0, Ln, -0.06, y1 - y0 + 0.04, z1 - 0.07, z1, skip='-z')
    # pedestals with vases
    for (a0_, a1_) in ((-0.05, 0.38), (Ln - 0.38, Ln + 0.05)):
        b.box(TRIM, F, a0_, a1_, -0.08, y1 - y0 + 0.05, z0, z1 + 0.22)
        um = (a0_ + a1_) / 2
        b.cyl(TRIM, F.p(um, 0.1, z1 + 0.22), F.p(um, 0.1, z1 + 0.36), 0.08, segs=8, caps=(False, False))
        b.cyl(TRIM, F.p(um, 0.1, z1 + 0.36), F.p(um, 0.1, z1 + 0.6), 0.15, segs=8, caps=(False, True))
    # panel with the year
    b.ring(TRIM, F, Ln / 2 - 0.75, Ln / 2 + 0.75, z0 + 0.25, z1 + 0.3, 0.06, -0.03, 0.0, outer=True, back=False)
    b.fpoly(BASE, F, [(Ln / 2 - 0.69, -0.005, z0 + 0.31), (Ln / 2 + 0.69, -0.005, z0 + 0.31), (Ln / 2 + 0.69, -0.005, z1 + 0.24), (Ln / 2 - 0.69, -0.005, z1 + 0.24)], (0, -1, 0))
    B.text(b, F, '1909', Ln / 2, (z0 + z1 + 0.55) / 2, -0.012, TRIM, size=0.42)
    b.col('brick', b.F, x0, x1, y0, y1, z0, z1 + h)


def dormer(b, xc, yf):
    """Small tin-clad attic dormer (lukarna) with a gable front and a dark louvred opening."""
    zf = roof_top(yf)
    w, hwall, hg = 0.55, 0.85, 0.32
    ze, zr = zf + hwall, zf + hwall + hg
    ye = Y0 - OVER + (ze - ZE) / TP          # where the dormer eaves meet the main roof
    yr = Y0 - OVER + (zr - ZE) / TP
    # front with a gable
    b.poly(PAINT, [(xc - w, yf, zf), (xc + w, yf, zf), (xc + w, yf, ze), (xc, yf, zr), (xc - w, yf, ze)], normal=(0, -1, 0))
    b.ring(PAINT, B.Frame((xc - 0.3, yf, 0.0), 0.0), 0.0, 0.6, zf + 0.12, ze - 0.06, 0.06, -0.04, 0.0, outer=True, back=False)
    b.poly(IRON, [(xc - 0.24, yf - 0.002, zf + 0.18), (xc + 0.24, yf - 0.002, zf + 0.18), (xc + 0.24, yf - 0.002, ze - 0.12), (xc - 0.24, yf - 0.002, ze - 0.12)], normal=(0, -1, 0))
    for k in range(4):
        zz = zf + 0.26 + k * 0.12
        b.box(PAINT, b.F, xc - 0.24, xc + 0.24, yf - 0.03, yf - 0.002, zz, zz + 0.04, skip='+y-x+x')
    for sg in (-1, 1):
        xx = xc + sg * w
        b.poly(ROOF, [(xx, yf, zf), (xx, yf, ze), (xx, ye, ze)], normal=(sg, 0, 0))
        # roof slope of the dormer
        pts = [(xc + sg * (w + 0.08), yf - 0.08, ze - 0.03), (xc, yf - 0.08, zr), (xc, yr, zr), (xc + sg * (w + 0.08), ye + 0.03, ze - 0.03)]
        b.poly(ROOF, pts, normal=(sg * 0.5, 0, 1))
        b.poly('bld_wood_planks', [(p[0], p[1], p[2] - 0.03) for p in pts], normal=(-sg * 0.5, 0, -1))
    b.col('wood', b.F, xc - w, xc + w, yf, yr, zf - 0.3, zr)


# ================================================================================================
# courtyard facade
# ================================================================================================
def yard_facade(b, Fb, bk):
    t = TB
    for o in bk:
        if o.kind == 'window':
            fl = o.get('fl')
            closed = fl == 3 or (fl in (1, 2) and o.get('axis') <= 0.0)
            if closed:
                outside_only(b, Fb, B.window, o.u0, o.u1, o.zb, o.zt, t, style='casement2' if o.get('small') else 'cross', fy=0.1,
                             surround=None, double=False, bars=0, transom=0.28)
            else:
                B.window(b, Fb, o.u0, o.u1, o.zb, o.zt, t, style='casement2' if o.get('small') else 'cross', fy=0.1, surround=None,
                         double=False, bars=0, transom=0.28)
            if o.get('grille'):
                iron_grille(b, Fb, o.u0 - 0.04, o.u1 + 0.04, o.zb - 0.02, o.zt + 0.02)
            if fl in (1, 2, 3) and o.get('axis') <= 0.0:
                curtains(b, Fb, o.u0, o.u1, o.zb, o.zt, t, closed=True)
            elif fl == 3:
                curtains(b, Fb, o.u0, o.u1, o.zb, o.zt, t, closed=True)
        elif o.kind == 'basement':
            basement(b, Fb, o.u0, o.u1, o.zb, o.zt, t, back=0.25)
    gate(b, Fb, 'back')
    # plain courtyard cornice
    BACKC = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.08), (0.2, 0.18), (0.32, 0.28), (0.32, 0.38), (0.0, 0.38)]
    B.sweep(b, YARD, [(X1, Y1), (X0, Y1)], Z_WALL - 0.38, BACKC)
    flat_faces(b, YARD, X0, X1, Y1, 0.32, Z_WALL, 0.05, Z_WALL - 0.38, sg=1)


# ================================================================================================
# floors and inner walls
# ================================================================================================
def floors(b):
    # ground floor: one rectangle per room (a slab whose top material splits into separate pieces is
    # filled wrongly by the kit's region triangulation)
    for (x0, x1, y0, y1, m) in ((IX0, -GX, IY0, SP1, 'bld_floor_boards'), (IX0, -GX, SP1, IY1, 'bld_concrete'),
                                (-GX, GX, IY0, IY1, STONE), (GX, IX1, IY0, SP1, 'bld_floor_boards'),
                                (GX, SHE, SP1, IY1, 'bld_concrete'), (SHE, IX1, SP1, IY1, 'bld_floor_boards')):
        B.slab(b, x0, x1, y0, y1, 0.0, 0.6, top=m, bottom=None, col='concrete')
    for i in (1, 2, 3):
        B.slab(b, IX0, IX1, IY0, IY1, L[i], SLAB, holes=[(SH0, SH1, LAND, IY1)], top='bld_floor_boards',
               regions=[((SH0, SH1, SP1, LAND), 'bld_concrete')], bottom=INNER, edge=INNER, col='wood')
    B.slab(b, IX0, IX1, IY0, IY1, L[4], SLAB, top='bld_wood_planks', bottom=INNER, col='wood')


def inner_walls(b):
    # ---- ground floor ----------------------------------------------------------------------------
    c0 = L[1] - SLAB
    B.partition(b, -GX - GT / 2, IY0, -GX - GT / 2, IY1, 0.0, c0, t=GT)
    Fg = B.partition(b, GX + GT / 2, IY0, GX + GT / 2, IY1, 0.0, c0, t=GT, doors=[(0.85 - IY0, 1.1, 2.75)])
    B.door(b, Fg, 0.85 - IY0 - 0.55, 0.85 - IY0 + 0.55, 0.0, 2.75, GT, leaves=2, fan=0.55, glazed=True, panels=(1, [0.8, 1.2]),
           opens=(92, 92), swing=-1, frame=OAK, leaf=OAK, fy=0.1, fd=0.1)
    b.door_marker(Fg, 0.85 - IY0, GT / 2, 0.0)
    Fs1 = B.partition(b, IX0, (SP0 + SP1) / 2, -GX - GT, (SP0 + SP1) / 2, 0.0, c0, t=SP1 - SP0, doors=[(-4.9 - IX0, 0.95, 2.2)])
    int_door(b, Fs1, -4.9 - IX0, 0.0, SP1 - SP0, open_deg=95, swing=-1, hinge='left', wd=0.95, hd=2.2)
    Fs2 = B.partition(b, GX + GT, (SP0 + SP1) / 2, IX1, (SP0 + SP1) / 2, 0.0, c0, t=SP1 - SP0, doors=[(5.4 - GX - GT, 0.95, 2.2)])
    int_door(b, Fs2, 5.4 - GX - GT, 0.0, SP1 - SP0, open_deg=95, swing=-1, hinge='right', wd=0.95, hd=2.2)
    B.partition(b, SH1 + 0.125, SP1, SH1 + 0.125, IY1, 0.0, c0, t=0.25)
    # ---- upper floors ------------------------------------------------------------------------------
    for i in (1, 2, 3):
        z0, z1 = L[i], L[i + 1] - SLAB
        open_flat = i in (1, 2)
        Fsp = B.partition(b, IX0, (SP0 + SP1) / 2, IX1, (SP0 + SP1) / 2, z0, z1, t=SP1 - SP0,
                          doors=[(5.7 - IX0, 0.95, 2.2)] if open_flat else [])
        if open_flat:
            int_door(b, Fsp, 5.7 - IX0, z0, SP1 - SP0, open_deg=92, swing=-1, hinge='right', wd=0.95, hd=2.2)
        # staircase walls: closed door of the courtyard flat (west), street flat door (east)
        Fw = B.partition(b, GX + GT / 2, SP1, GX + GT / 2, IY1, z0, z1, t=GT)
        closed_door(b, Fw, 0.85 - SP1, z0, 0.0, -1)
        Fe = B.partition(b, SH1 + 0.125, SP1, SH1 + 0.125, IY1, z0, z1, t=0.25, doors=[(0.85 - SP1, 1.0, 2.3)] if open_flat else [])
        if open_flat:
            int_door(b, Fe, 0.85 - SP1, z0, 0.25, open_deg=95, swing=-1, hinge='right', wd=1.0, hd=2.3)
        else:
            closed_door(b, Fe, 0.85 - SP1, z0, 0.25, 1)
        # front rooms (enfilade) and the courtyard bay
        for xs in (-PART, PART):
            Fp = B.partition(b, xs, IY0, xs, SP0, z0, z1, t=0.15, doors=[(-1.3 - IY0, 0.95, 2.2)] if open_flat else [])
            if open_flat:
                int_door(b, Fp, -1.3 - IY0, z0, 0.15, open_deg=90, swing=(1 if xs < 0 else -1), hinge='left', wd=0.95, hd=2.2)
        Fk = B.partition(b, KX, SP1, KX, IY1, z0, z1, t=0.15, doors=[(1.25 - SP1, 0.9, 2.15)] if open_flat else [])
        if open_flat:
            int_door(b, Fk, 1.25 - SP1, z0, 0.15, open_deg=88, swing=-1, hinge='left', wd=0.9, hd=2.15)
        B.partition(b, WX, SP1, WX, IY1, z0, z1, t=0.15)
    # attic storey of the staircase walls (above the 3rd floor ceiling the stair hall ends)
    # ---- gateway finish: oil-painted dado, steel beams of the ceiling ------------------------------------
    for xs, sg in ((-GX, 1), (GX, -1)):
        segs = [(IY0, IY1)] if sg > 0 else [(IY0, 0.3), (1.4, IY1)]
        for (ya, yb) in segs:
            b.poly(DADO, [(xs + sg * 0.004, ya, 0.0), (xs + sg * 0.004, yb, 0.0), (xs + sg * 0.004, yb, 1.45), (xs + sg * 0.004, ya, 1.45)],
                   normal=(sg, 0, 0))
            b.poly(IRON, [(xs + sg * 0.005, ya, 1.45), (xs + sg * 0.005, yb, 1.45), (xs + sg * 0.005, yb, 1.49), (xs + sg * 0.005, ya, 1.49)],
                   normal=(sg, 0, 0))
    yb_ = IY0 + 0.55
    while yb_ < IY1 - 0.3:
        b.box(IRON, b.F, -GX, GX, yb_ - 0.05, yb_ + 0.05, c0 - 0.16, c0, skip='-x+x+z')
        yb_ += 1.36
    # tenants' board (spis lokatorow) on the gateway wall, cellar door under the half-landing
    Fg2 = B.Frame((GX, -1.2, 0.0), -math.pi / 2)
    b.box(OAK, Fg2, -0.38, 0.38, -0.04, 0.0, 1.35, 2.2, skip='+y')
    b.box(IRON, Fg2, -0.32, 0.32, -0.045, -0.04, 1.42, 2.1, skip='+y')
    for k in range(7):
        zz = 1.5 + k * 0.085
        b.box(PAINT, Fg2, -0.26, 0.1 + 0.03 * (k % 3), -0.047, -0.045, zz, zz + 0.03, skip='+y')
    Fc = B.Frame((SH0, IY1, 0.0), 0.0)
    closed_door(b, Fc, 0.62, 0.0, 0.0, -1, wd=0.8, hd=1.85, leaves=1)
    # staircase dado on the ground floor
    for (pts, nrm) in (([(SH0 + 0.004, 1.4, 0.0), (SH0 + 0.004, IY1, 0.0), (SH0 + 0.004, IY1, 1.45), (SH0 + 0.004, 1.4, 1.45)], (1, 0, 0)),
                       ([(SH0 + 0.004, SP1, 0.0), (SH0 + 0.004, 0.3, 0.0), (SH0 + 0.004, 0.3, 1.45), (SH0 + 0.004, SP1, 1.45)], (1, 0, 0)),
                       ([(SH0, SP1 + 0.004, 0.0), (SH1, SP1 + 0.004, 0.0), (SH1, SP1 + 0.004, 1.45), (SH0, SP1 + 0.004, 1.45)], (0, 1, 0))):
        b.poly(DADO, pts, normal=nrm)
    for i in (1, 2, 3):
        z = L[i]
        b.poly(DADO, [(SH0, SP1 + 0.004, z), (SH1, SP1 + 0.004, z), (SH1, SP1 + 0.004, z + 1.45), (SH0, SP1 + 0.004, z + 1.45)], normal=(0, 1, 0))


# ================================================================================================
# furniture
# ================================================================================================
def furniture(b):
    F0 = b.F
    # ---- bakery (west shop) ------------------------------------------------------------------------
    B.counter(b, F0, -7.55, -2.35, w=2.6, d=0.62)
    B.shelves(b, F0, -7.6, SP0 - 0.2, w=3.0, d=0.38, seed=7)
    B.shelves(b, F0, -3.05, SP0 - 0.2, w=2.1, d=0.38, seed=8)
    # bakery back room: brick oven, kneading table, flour sacks
    b.box('bld_brick_red', F0, -9.5, -7.4, SP1, 2.3, 0.0, 1.9, skip='-z')
    b.box('bld_brick_dark', F0, -9.5, -7.4, SP1, 2.3, 1.9, 2.05, skip='-z')
    b.box(IRON, F0, -8.8, -8.1, 2.3, 2.32, 0.7, 1.15, skip='-y')
    b.col('brick', F0, -9.5, -7.4, SP1, 2.3, 0.0, 2.05)
    B.table(b, F0, -5.2, 2.9, w=2.2, d=0.9, h=0.85)
    for k, (sx, sy) in enumerate(((-4.25, 4.9), (-3.75, 4.95), (-4.0, 4.55), (-3.6, 4.45))):
        b.box('bld_textile', F0, sx - 0.25, sx + 0.25, sy - 0.17, sy + 0.17, 0.0 if k < 3 else 0.0, 0.62 if k < 3 else 0.55, skip='-z')
    b.col('wood', F0, -4.5, -3.35, 4.25, 5.15, 0.0, 0.62)
    # ---- draper's (east shop) ----------------------------------------------------------------------
    B.counter(b, F0, 7.75, -2.35, w=2.5, d=0.62)
    B.shelves(b, F0, 3.3, SP0 - 0.2, w=2.6, d=0.38, seed=9)
    B.shelves(b, F0, 7.8, SP0 - 0.2, w=3.0, d=0.38, seed=10)
    B.table(b, F0, 3.2, -2.5, w=1.4, d=0.8, h=0.82)
    for k in range(4):
        b.box('bld_textile', F0, 2.7 + k * 0.28, 2.92 + k * 0.28, -2.75, -2.25, 0.82, 0.95 + 0.03 * (k % 2), skip='-z')
    # draper's store room: crates and bales
    for (cx, cy) in ((6.75, 4.85), (6.75, 4.25), (8.9, 3.0), (8.9, 2.3)):
        b.box('bld_wood_planks', F0, cx - 0.3, cx + 0.3, cy - 0.25, cy + 0.25, 0.0, 0.5, skip='-z')
        b.col('wood', F0, cx - 0.3, cx + 0.3, cy - 0.25, cy + 0.25, 0.0, 0.5)
    # (no COVER_ points at the barred courtyard windows of the back rooms: the game's navigation grid
    # cannot pass the 0.95 m doors from the shops, so AI soldiers sent there would end up outside)
    # ---- street flats, floors 1 and 2 ----------------------------------------------------------------
    for i in (1, 2):
        z = L[i]
        F = B.Frame((0, 0, z))
        # salon
        B.tiled_stove(b, F, -PART + 0.075 + 0.42, SP0 - 0.33, yaw=0.0)
        B.table(b, F, 0.0, -2.9, w=1.4, d=0.9)
        for (cx, cy, yaw) in ((-0.35, -2.2, math.pi), (0.35, -3.6, 0.0)):
            B.chair(b, F, cx, cy, yaw=yaw)
        sofa(b, F, 1.6, SP0 - 0.42)
        picture(b, F, 1.6, SP0, 1.72, 1.25, 0.85)
        if i == 2:
            kredens(b, F, -1.6, SP0)
        if i == 1:
            B.wardrobe(b, F, PART - 0.075 - 0.3, -4.0, yaw=-math.pi / 2, w=1.4, d=0.55, h=1.85)
        # room A (west): bedroom
        B.tiled_stove(b, F, -PART - 0.075 - 0.42, SP0 - 0.33, yaw=0.0)
        B.bed(b, F, -8.4, SP0 - 1.05, yaw=math.pi, w=1.1)
        if i == 1:
            B.bed(b, F, -7.1, SP0 - 1.05, yaw=math.pi, w=1.1)
        B.wardrobe(b, F, IX0 + 0.3, -3.3, yaw=math.pi / 2)
        B.chair(b, F, -6.2, -1.0, yaw=2.4)
        crucifix(b, F, -7.75 if i == 1 else -8.4, SP0, 1.72)
        # room C (east): dining room / study
        B.tiled_stove(b, F, PART + 0.075 + 0.42, SP0 - 0.33, yaw=0.0)
        if i == 1:
            B.table(b, F, 7.0, -2.8, w=1.5, d=0.9)
            for (cx, cy, yaw) in ((6.6, -3.5, 0.0), (7.4, -2.1, math.pi), (7.4, -3.5, 0.0)):
                B.chair(b, F, cx, cy, yaw=yaw)
            B.wardrobe(b, F, IX1 - 0.3, -1.5, yaw=-math.pi / 2, w=1.6, d=0.55, h=1.9)
            kredens(b, F, 7.25, SP0)
        else:
            B.table(b, F, 8.4, -3.0, w=1.3, d=0.75)
            B.chair(b, F, 8.4, -2.4, yaw=math.pi)
            B.shelves(b, F, IX1 - 0.2, -1.3, w=1.6, d=0.36, h=2.1, yaw=-math.pi / 2, seed=20 + i)
            picture(b, F, IX1, -3.15, 1.75, 0.9, 0.65, yaw=-math.pi / 2)
        # kitchen
        B.kitchen_range(b, F, IX1 - 0.33, 2.3, yaw=-math.pi / 2)
        B.table(b, F, 8.0, 4.4, w=1.1, d=0.75)
        B.chair(b, F, 7.5, 4.4, yaw=-math.pi / 2)
        if i == 1:
            B.wardrobe(b, F, KX + 0.075 + 0.3, 3.9, yaw=math.pi / 2, w=1.2, d=0.5, h=1.9)


def sofa(b, F, x, y, w=1.9):
    """Upholstered sofa (kanapa) against a wall, back toward +y."""
    S = F.sub(x, y, 0.0, 0.0)
    T = 'bld_textile'
    b.box(OAK, S, -w / 2, w / 2, -0.38, 0.38, 0.08, 0.26)
    b.box(T, S, -w / 2 + 0.06, w / 2 - 0.06, -0.36, 0.3, 0.26, 0.44, skip='-z')
    b.box(T, S, -w / 2 + 0.06, w / 2 - 0.06, 0.18, 0.36, 0.44, 0.92, skip='-z')
    for sx in (-1, 1):
        b.box(OAK, S, sx * w / 2 - (0.08 if sx > 0 else 0), sx * w / 2 + (0.08 if sx < 0 else 0), -0.38, 0.38, 0.26, 0.62, skip='-z')
    b.col('wood', S, -w / 2, w / 2, -0.38, 0.38, 0.0, 0.62)


def picture(b, F, x, y_wall, zc, w, h, yaw=0.0):
    """Framed oil painting on a wall (wall face at y_wall of frame F, the room toward -y): moulded dark
    frame and the darkened varnish of the canvas."""
    S = F.sub(x, y_wall, 0.0, yaw)
    b.ring(OAK, S, -w / 2, w / 2, zc - h / 2, zc + h / 2, 0.07, -0.045, 0.0, outer=True, back=False)
    # a landscape in the Polish realist manner: pale sky, a dark wooded ridge, a golden field
    a0, a1, z0, z1 = -w / 2 + 0.07, w / 2 - 0.07, zc - h / 2 + 0.07, zc + h / 2 - 0.07
    zh = z0 + (z1 - z0) * 0.3
    ridge = [(a0, zh), (a1, zh), (a1, zh + (z1 - z0) * 0.22), (a0 + (a1 - a0) * 0.72, zh + (z1 - z0) * 0.34),
             (a0 + (a1 - a0) * 0.45, zh + (z1 - z0) * 0.18), (a0 + (a1 - a0) * 0.2, zh + (z1 - z0) * 0.3), (a0, zh + (z1 - z0) * 0.16)]
    b.fpoly(STRUCT, S, [(a0, -0.016, z0), (a1, -0.016, z0), (a1, -0.016, z1), (a0, -0.016, z1)], (0, -1, 0))
    b.fpoly(DADO, S, [(u, -0.018, z) for (u, z) in ridge], (0, -1, 0))
    b.fpoly(FACADE, S, [(a0, -0.018, z0), (a1, -0.018, z0), (a1, -0.018, zh), (a0, -0.018, zh)], (0, -1, 0))


def crucifix(b, F, x, y_wall, zc):
    """Small wooden crucifix over the beds, as in nearly every Polish bedroom."""
    S = F.sub(x, y_wall, 0.0, 0.0)
    b.box(OAK, S, -0.022, 0.022, -0.03, 0.0, zc - 0.25, zc + 0.17, skip='+y')
    b.box(OAK, S, -0.13, 0.13, -0.03, 0.0, zc + 0.02, zc + 0.065, skip='+y')
    b.box(TRIM, S, -0.012, 0.012, -0.045, -0.03, zc - 0.13, zc + 0.04, skip='+y')


def kredens(b, F, x, y_wall, w=1.4):
    """Dining-room sideboard (kredens): panelled cupboard, a shelf top and a glazed upper cabinet on a
    recessed back, against a wall at y_wall (front toward -y)."""
    S = F.sub(x, y_wall, 0.0, 0.0)
    d = 0.52
    b.box(OAK, S, -w / 2, w / 2, -d, 0.0, 0.0, 0.88, skip='-z+y')
    b.box(OAK, S, -w / 2 - 0.03, w / 2 + 0.03, -d - 0.03, 0.0, 0.88, 0.92, skip='+y')
    for (a0, a1) in ((-w / 2 + 0.06, -0.02), (0.02, w / 2 - 0.06)):
        b.box(OAK, S, a0, a1, -d - 0.015, -d, 0.1, 0.8, skip='+y')
    b.box(OAK, S, -w / 2 + 0.06, w / 2 - 0.06, -0.34, 0.0, 1.22, 2.02, skip='+y')
    b.box(OAK, S, -w / 2 + 0.03, w / 2 - 0.03, -0.37, 0.0, 2.02, 2.08, skip='+y')
    b.box(OAK, S, -w / 2 + 0.06, w / 2 - 0.06, -0.06, 0.0, 0.92, 1.22, skip='+y-z')
    b.fpoly(B.GLASS, S, [(-w / 2 + 0.13, -0.345, 1.3), (w / 2 - 0.13, -0.345, 1.3), (w / 2 - 0.13, -0.345, 1.94), (-w / 2 + 0.13, -0.345, 1.94)], (0, -1, 0))
    b.box(OAK, S, -0.025, 0.025, -0.35, -0.34, 1.22, 2.02, skip='+y')
    b.col('wood', S, -w / 2, w / 2, -d, 0.0, 0.0, 0.92)
    b.col('wood', S, -w / 2 + 0.06, w / 2 - 0.06, -0.37, 0.0, 0.92, 2.08)


# ================================================================================================
def build():
    b = B.Building(ID, seed=47)
    R, Ff, Fb, gf, up, bk = exterior(b)
    street_facade(b, Ff, gf, up)
    yard_facade(b, Fb, bk)
    for xc in (-5.4, 5.4):
        dormer(b, xc, Y0 - 0.0 + 1.9)
    floors(b)
    inner_walls(b)
    staircase(b)
    furniture(b)
    return b, R


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    b, R = build()
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print('TRIS', sum(tris.values()), sorted(tris.items(), key=lambda kv: -kv[1]))
    else:
        B.export(b, budget=25000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        z1, z2 = L[1], L[2]
        B.previews(b, out, size=(W, D, R['z_ridge']), levels=[0.0, L[1], L[2], L[3]], only=only, interiors=[
            ('gateway', (0.0, -7.5, 1.7), (0.0, 4.0, 1.9)),
            ('gateway_in', (-0.9, 4.8, 1.7), (1.2, -1.0, 1.4)),
            ('stair_gf', (2.2, 0.45, 1.65), (4.0, 4.5, 2.6)),
            ('stair_up', (2.4, 0.5, z1 + 1.6), (3.6, 4.5, z1 + 0.8)),
            ('bakery', (-2.4, -4.9, 1.65), (-8.0, -1.0, 1.0)),
            ('draper', (8.9, -4.9, 1.65), (3.0, -1.0, 1.0)),
            ('salon1', (3.4, -0.7, z1 + 1.6), (-1.0, -5.0, z1 + 1.0)),
            ('roomC1', (4.6, -0.8, z1 + 1.6), (8.5, -4.6, z1 + 0.9)),
            ('kitchen1', (7.3, 1.6, z1 + 1.6), (9.3, 4.8, z1 + 0.8)),
            ('roomA2', (-4.5, -0.7, z2 + 1.6), (-9.0, -5.0, z2 + 0.9)),
            ('balcony2', (5.4, -5.0, z2 + 1.7), (5.4, -9.0, z2 + 0.6)),
        ])
