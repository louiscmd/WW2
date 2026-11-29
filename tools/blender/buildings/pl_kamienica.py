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

    blender -b --factory-startup --python tools/blender/buildings/pl_kamienica.py -- [--damaged] [--variant a|b|c]
        [--out <glb>] [--preview <dir>] [--only a,b] [--no-export]

--damaged builds pl_kamienica_damaged: the same building after the shelling of September 1939 (shell holes
on piers of both facades, the upper street corner over the bakery collapsed down to the second floor, a
holed tin roof with exposed rafters, broken windows, soot, rubble outside and inside). Footprint, origin and
front are the same as the intact building, so a map can swap them; everything that is not collapsed stays
enterable (gateway, staircase, flats on floors 1 and 2, shops).

--variant b / c builds facade variants of the same plan (other plaster colour, shops, signs, house number,
year and firewalls) so a street is not a row of clones. Their ids are pl_kamienica_b / _c.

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

# facade variants (plan, interior and colliders identical): plaster, shops (sign, goods), house number,
# year on the attic crown, marks on the firewalls (ghost outline of a pulled-down neighbour, painted advert)
VARIANTS = {
    'a': dict(facade='bld_plaster_ochre', struct='bld_plaster_cream', shops=(('PIEKARNIA', 'bread'), ('SKŁAD BŁAWATNY', 'cloth')),
              number='47', year='1909', ghost='left', advert=('right', 'SKŁAD WĘGLA', 'KOKS · DRZEWO')),
    'b': dict(facade='bld_plaster_cream', struct='bld_plaster_white', shops=(('MLECZARNIA', 'dairy'), ('SKLEP KOLONIALNY', 'groceries')),
              number='12', year='1898', ghost=None, advert=('left', 'MYDŁO · ŚWIECE', 'HURT I DETAL')),
    'c': dict(facade='bld_plaster_grey', struct='bld_plaster_cream', shops=(('PIEKARNIA', 'bread'), ('SKŁAD ŻELAZNY', 'hardware')),
              number='8', year='1912', ghost='right', advert=None),
}
VAR = VARIANTS['a']
DMG = None                                    # B.Damage of the damaged variant (None: intact)
HOLES = []                                    # shell holes of the walls: (frame, u0, u1, z0, z1)

TP = math.tan(math.radians(PITCH))
ZE = 0.0                                      # roof edge height (set by exterior())
VOUS = (0.3, 0.1)                             # gateway voussoir depth, keystone extra


def gone(x, y, z, m=0.0):
    """True if the point lies in the collapsed corner of the damaged variant."""
    return DMG is not None and DMG.c is not None and DMG.in_collapse(x, y, z + m)


def in_hole(p):
    """True if the point lies in front of a shell hole (facade details there were blown away)."""
    for (F, u0, u1, z0, z1) in HOLES:
        d = Vector(p) - F.o
        u, y = d.dot(F.ux), d.dot(F.uy)
        if u0 < u < u1 and z0 < p[2] < z1 and -1.3 < y < 0.03:
            return True
    return False


class Guard:
    """Drops what the enclosed builders put into the collapsed corner or in front of a shell hole: facade
    details, fittings and furniture of the damaged variant (the kit's own elements handle the damage
    themselves). Polygons go by their centroid, colliders by their centre (and are cut at the break)."""

    def __init__(self, b, holes=True):
        self.b, self.holes = b, holes

    def __enter__(self):
        b = self.b
        self.np = {m: len(pl) for m, pl in b.polys.items()}
        self.nu = {m: len(pl) for m, pl in b.uvpolys.items()}
        self.nc = len(b.colliders)
        self.nv = len(b.covers)
        return self

    def __exit__(self, *exc):
        if DMG is None or exc[0] is not None:
            return False
        b = self.b

        def bad(pts):
            c = sum((Vector(p) for p in pts), Vector()) / len(pts)
            return gone(c.x, c.y, c.z) or (self.holes and in_hole(c))
        for store, n0 in ((b.polys, self.np), (b.uvpolys, self.nu)):
            for m, pl in store.items():
                k = n0.get(m, 0)
                store[m] = pl[:k] + [e for e in pl[k:] if not bad(e[0])]
        keep = b.colliders[:self.nc]
        for (s, c, h, yaw) in b.colliders[self.nc:]:
            if DMG.c is not None:
                zb = DMG.z_break(c.x, c.y)
                zlo = c.z - h.z
                if zlo > zb - 0.05:
                    continue
                if c.z + h.z > zb:
                    c = Vector((c.x, c.y, (zlo + zb) / 2))
                    h = Vector((h.x, h.y, (zb - zlo) / 2))
            keep.append((s, c, h, yaw))
        b.colliders[:] = keep
        b.covers[:] = b.covers[:self.nv] + [p for p in b.covers[self.nv:] if not gone(p.x, p.y, p.z + 1.0)]
        return False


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


def door(b, F, u0, u1, zb, zt, t, **k):
    """The kit's door, plus the strip it leaves open between the head of the frame (top at zt) and the
    top member of the casing ring (from zt + 0.02): a 2 cm see-through slit over every door."""
    B.door(b, F, u0, u1, zb, zt, t, **k)
    D = B.Damage.of(k.get('damage'))
    if D is not None and D.cuts(F, u0 - 0.1, u1 + 0.1, zb, zt + 0.15, y=t / 2):
        return
    fy, fd, fr, w = k.get('fy', 0.1), k.get('fd', 0.1), k.get('frame', 'bld_window_frame'), 0.07
    for yy, sg in ((fy, -1), (fy + fd, 1)):
        b.fpoly(fr, F, [(u0 + w, yy, zt - 0.003), (u1 - w, yy, zt - 0.003), (u1 - w, yy, zt + 0.023), (u0 + w, yy, zt + 0.023)], (0, sg, 0))


def sweep(b, mat, path, z0, profile):
    """The kit's sweep without its perfectly horizontal faces (it can turn them the wrong way, which leaves
    a see-through line along the moulding); flat_faces() puts them back facing the right way."""
    n0 = len(b.polys.get(mat, []))
    B.sweep(b, mat, path, z0, profile)
    pl = b.polys[mat]

    def flat(pts):
        n = B._newell(pts)
        return n.length > 1e-12 and abs(n.normalized().z) > 0.999
    b.polys[mat] = pl[:n0] + [e for e in pl[n0:] if not flat(e[0])]


def lathe(b, mat, c, prof, segs=8):
    """Turned solid (vase, ball finial) about the vertical through c: prof = [(r, dz)] bottom to top."""
    c = Vector(c)
    ang = [2 * math.pi * (i + 0.5) / segs for i in range(segs)]
    dirs = [Vector((math.cos(a), math.sin(a), 0.0)) for a in ang]
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        for i in range(segs):
            d0, d1 = dirs[i], dirs[(i + 1) % segs]
            pts = [c + d0 * r0 + Vector((0, 0, z0)), c + d1 * r0 + Vector((0, 0, z0)),
                   c + d1 * r1 + Vector((0, 0, z1)), c + d0 * r1 + Vector((0, 0, z1))]
            if r0 < 1e-6:
                pts = [pts[0], pts[2], pts[3]]
            elif r1 < 1e-6:
                pts = pts[:3]
            mid = (d0 + d1).normalized()
            b.poly(mat, pts, normal=mid * (z1 - z0) + Vector((0, 0, r0 - r1)))


def relief_text(b, F, s, xc, zc, y, depth, mat, size=0.3):
    """Letters standing proud of a facade plane: face at y, sides back to y + depth (frame F)."""
    import bmesh
    import bpy
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = s
    cu.size = size
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.resolution_u = 1
    cu.fill_mode = 'BOTH'
    ob = bpy.data.objects.new('txt', cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = ob.evaluated_get(dg).to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for f in bm.faces:
        b.fpoly(mat, F, [(xc + v.co.x, y, zc + v.co.y) for v in f.verts], (0, -1, 0))
    for e in bm.edges:
        if len(e.link_faces) != 1:
            continue
        f = e.link_faces[0]
        a, c = e.verts[0].co, e.verts[1].co
        fc = f.calc_center_median()
        m = (a + c) / 2
        out = (m - fc)
        b.fpoly(mat, F, [(xc + a.x, y, zc + a.y), (xc + c.x, y, zc + c.y), (xc + c.x, y + depth, zc + c.y), (xc + a.x, y + depth, zc + a.y)],
                (out.x, 0, out.y))
    bm.free()
    ob.evaluated_get(dg).to_mesh_clear()
    bpy.data.objects.remove(ob)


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
    for k in range(2):
        u = u0 + 0.2 + (u1 - u0 - 0.4) * k
        b.box(IRON, F, u - 0.013, u + 0.013, 0.03, 0.056, zb, zt, skip='-z+z+y')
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


def inner_front(b, F, u0, u1, zb, zt, t):
    """Street-side faces of the inner window of a box window (the kit draws only its room side, so from the
    street its frame showed its back faces)."""
    if DMG is not None and DMG.cuts(F, u0 - 0.1, u1 + 0.1, zb, zt + 0.15, y=t / 2):
        return
    y0 = t - 0.13
    b.ring(PAINT, F, u0, u1, zb, zt, 0.05, y0, y0 + 0.05, wb=0.09, back=False, inner=False)
    xm = (u0 + u1) / 2
    b.fpoly(PAINT, F, [(xm - 0.03, y0, zb + 0.09), (xm + 0.03, y0, zb + 0.09), (xm + 0.03, y0, zt - 0.05), (xm - 0.03, y0, zt - 0.05)], (0, -1, 0))


def fspans(u0, u1, z0, z1):
    """Pieces of a band u0..u1 (street-wall u), z0..z1 on the street facade that survive the damage: cut by
    the collapsed corner and interrupted over the shell holes."""
    segs = [(u0, u1)]
    if DMG is not None and DMG.c is not None:
        segs = [(p[0][0] - X0, p[-1][0] - X0) for p in DMG.trim_path([(X0 + u0, Y0 - 0.1), (X0 + u1, Y0 - 0.1)], z1)]
    for (F, h0, h1, hz0, hz1) in HOLES:
        if abs(F.o.y - Y0) > 0.05 or F.ux.x < 0.9 or not (hz0 < z1 and z0 < hz1):
            continue
        out = []
        for (a, c) in segs:
            if h1 <= a or h0 >= c:
                out.append((a, c))
                continue
            if h0 > a:
                out.append((a, h0))
            if h1 < c:
                out.append((h1, c))
        segs = out
    return [(a, c) for (a, c) in segs if c - a > 0.05]


def curtains(b, F, u0, u1, zb, zt, t, closed=False):
    """Net curtains inside a window (two side drapes, or drawn for the closed flats). The blast took them in
    the damaged variant."""
    if DMG is not None:
        return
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
    # (cheap: a landing door is seen from the stairs only) casing, one leaf slab, raised panels, a handle each
    b.ring(OAK, Fd, -hw - 0.09, hw + 0.09, z0, z0 + hd + 0.09, 0.09, -0.03, 0.0, wb=1e-4, inner=False, outer=True, back=False)
    # (the leaf runs on under the casing: no see-through slit along the casing's inner edge)
    b.box(OAK, Fd, -hw - 0.03, hw + 0.03, -0.025, 0.0, z0, z0 + hd + 0.03, skip='+y-z-x+x+z')
    for (a0, a1) in (((-hw, -0.003), (0.003, hw)) if leaves == 2 else ((-hw, hw),)):
        for (c0, c1) in ((z0 + 0.12, z0 + 0.95), (z0 + 1.1, z0 + hd - 0.12)):
            b.box(OAK, Fd, a0 + 0.1, a1 - 0.1, -0.04, -0.025, c0, c1, skip='+y-z')
    if leaves == 2:
        b.fpoly(IRON, Fd, [(-0.004, -0.028, z0), (0.004, -0.028, z0), (0.004, -0.028, z0 + hd), (-0.004, -0.028, z0 + hd)], (0, -1, 0))
    for x in ((-0.07, 0.04) if leaves == 2 else (hw - 0.12,)):
        b.box(IRON, Fd, x, x + 0.03, -0.06, -0.025, z0 + 1.05, z0 + 1.18, skip='+y-z')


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
    if DMG is not None and abs(z0 - L[2]) < 0.01:
        return          # damaged variant: the second-floor door leaves were taken down (barricades, firewood)
    if hinge == 'left':
        LF = Fw.sub(u0 + 0.005, t if swing > 0 else 0.0, 0, swing * math.radians(open_deg))
        ys = (-0.04, 0.0) if swing > 0 else (0.0, 0.04)
    else:
        LF = Fw.sub(u1 - 0.005, t if swing > 0 else 0.0, 0, math.pi - swing * math.radians(open_deg))
        ys = (0.0, 0.04) if swing > 0 else (-0.04, 0.0)
    # leaf: a slab with two raised panels on its show face (-y side)
    b.box(OAK, LF, 0.0, lw, ys[0], ys[1], z0 + 0.01, z0 + hd - 0.01, skip='-z')
    zp = z0 + 0.01 + (hd - 0.32) * 1.0 / 2.4 + 0.12
    for (c0, c1) in ((z0 + 0.13, zp - 0.05), (zp + 0.05, z0 + hd - 0.13)):
        b.box(OAK, LF, 0.11, lw - 0.11, ys[0] - 0.012, ys[0], c0, c1, skip='+y')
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
            zt = z0 + k * rs
            for fr in (0.25, 0.75):          # two bars per tread (about 0.125 m apart, as on the landings)
                yc = ly0 + (k - 1 + fr) * GOING
                zr = z0 + rs + hr + (yc - (ly0 + GOING * 0.5)) * rs / GOING
                baluster(b, F, xr, yc, zt, zr - 0.03)
            b.col('steel', F, xr - 0.04, xr + 0.04, ly0 + (k - 1) * GOING, ly0 + k * GOING, zt, zt + 0.95)
        # newel at the foot
        b.box(IRON, F, xr - 0.03, xr + 0.03, ly0 + 0.02, ly0 + 0.08, z0 + rs, z0 + rs + hr + 0.05)


def baluster(b, F, x, y, z0, z1, w=0.012, face='x'):
    """Flat iron baluster (bar stock): its two broad faces, toward local +-x (flights: the stair and the
    well) or +-y (landing rails: the landing and the well)."""
    for sg in (-1, 1):
        if face == 'x':
            pts = [(x + sg * 0.006, y - w, z0), (x + sg * 0.006, y + w, z0), (x + sg * 0.006, y + w, z1), (x + sg * 0.006, y - w, z1)]
            b.fpoly(IRON, F, pts, (sg, 0, 0))
        else:
            pts = [(x - w, y + sg * 0.006, z0), (x + w, y + sg * 0.006, z0), (x + w, y + sg * 0.006, z1), (x - w, y + sg * 0.006, z1)]
            b.fpoly(IRON, F, pts, (0, sg, 0))


def rail(b, pts, z, h=0.95):
    """Landing railing: wooden handrail on iron balusters (about 0.12 m apart, set into the landing edge)
    along a polyline (building frame)."""
    for a, c in zip(pts, pts[1:]):
        dx, dy = c[0] - a[0], c[1] - a[1]
        Ln = math.hypot(dx, dy)
        S = B.Frame((a[0], a[1], 0.0), math.atan2(dy, dx))
        b.box(OAK, S, -0.03, Ln + 0.03, -0.03, 0.03, z + h - 0.06, z + h)
        k = max(1, int(round(Ln / 0.125)))
        for i in range(k + 1):
            baluster(b, S, Ln * i / k, 0.0, z, z + h - 0.06, face='y')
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
               under='bld_wood_planks', fascia='bld_wood_paint', proj=0.68, col='wood',
               downpipes=None, damage=DMG, gutters=ROOF if DMG is None else None)
    ZE = R['z_edge']
    if DMG is not None:
        gutters_damaged(b)
    else:
        # rims of the half-round gutters (the kit leaves the 6 mm lip open: a see-through line from above)
        gr, zg = 0.075, ZE - 0.18 / math.cos(math.radians(PITCH)) * 0.45
        for (px, py) in DOWNPIPES:
            sy = -1 if py < 0 else 1
            downpipe(b, px, (Y0 - OVER - gr) if sy < 0 else (Y1 + OVER + gr), py + sy * 0.1, zg, Z_WALL - 0.75, 0.25, sy)
        for ye in (Y0 - OVER - gr, Y1 + OVER + gr):
            for sg in (-1, 1):
                ya, yb = sorted((ye + sg * (gr - 0.006), ye + sg * gr))
                b.poly(ROOF, [(X0 + TS, ya, zg), (X1 - TS, ya, zg), (X1 - TS, yb, zg), (X0 + TS, yb, zg)], normal=(0, 0, 1))
            # stop ends of the gutter (soldered half-round plates)
            bowl = [(ye - gr * math.sin(a), zg + gr * math.cos(a)) for a in (math.pi * (0.5 + i / 6) for i in range(7))]
            for xe, sx in ((X0 + TS, -1), (X1 - TS, 1)):
                for side in (1, -1):
                    # (outer plate faces out of the gutter end, inner plate faces back into the gutter)
                    b.poly(ROOF, [(xe + side * sx * 0.002, y, z) for (y, z) in bowl], normal=(side * sx, 0, 0))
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
                out_from=0.55, in_from=0.0, damage=DMG, holes=[(uf(6.68), 1.8, 0.42, 0.42)])   # (anti-tank round on the pier by the draper's)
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
    # shell holes (damaged variant) on the plain piers between the windows, clear of the mouldings
    Fu = B.wall(b, (X0, Y0), (X1, Y0), TF, ZSPLIT, E, up, out=FACADE, inn=INNER, caps=(False, False), top=False, damage=DMG,
                holes=[(uf(4.05), 10.05, 0.55, 0.5), (uf(6.75), 13.45, 0.5, 0.45), (uf(-4.05), 6.35, 0.6, 0.55)])
    # granite plinth in front of the street wall
    pops = [O(o.kind, o.u0, o.u1, o.zb, o.zt, reveal_mat=STONE, sill_mat=STONE) for o in gf if o.zb < 0.55]
    B.wall(b, (X0, Y0 - 0.05), (X1, Y0 - 0.05), 0.05, -0.6, 0.55, pops, out=STONE, inn=None, caps=(True, True), col=None, inner=False,
           damage=DMG, holes=0)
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
    Fb = B.wall(b, (X1, Y1), (X0, Y1), TB, -0.6, E, bk, out=YARD, inn=INNER, caps=(False, False), top=False, out_from=0.45, in_from=0.0,
                damage=DMG, holes=[(ub(-4.05), 2.1, 0.55, 0.55), (ub(-6.75), L[2] + 1.8, 0.55, 0.5)])
    pops = [O(o.kind, o.u0, o.u1, o.zb, o.zt, reveal_mat='bld_concrete', sill_mat='bld_concrete') for o in bk if o.zb < 0.45]
    B.wall(b, (X1, Y1 + 0.04), (X0, Y1 + 0.04), 0.04, -0.6, 0.45, pops, out='bld_concrete', inn=None, caps=(True, True), col=None, inner=False,
           damage=DMG, holes=0)
    # ---- firewalls: blank brick, rising PARAPET above the roof surface, tin coping -----------------------------
    c_lo = ZE + PARAPET + OVER * TP                 # parapet top at the eave line (u measured from the front end)
    c_hi = ZE + PARAPET + (D + OVER) * TP
    for side, p0, p1 in (('left', (X0, Y1), (X0, Y0)), ('right', (X1, Y0), (X1, Y1))):
        # (no shell holes in the firewalls: in a street row they stand against the neighbours)
        B.wall(b, p0, p1, TS, -0.6, E, [], out=FIRE, inn=INNER, caps=(False, False), top=False, in_from=0.0, damage=DMG, holes=0)
        if side == 'right':
            planes = [(-TP, 1.0, c_lo), (TP, 1.0, c_hi)]
        else:
            planes = [(TP, 1.0, c_hi), (-TP, 1.0, c_lo)]
        B.wall(b, p0, p1, TS, E, R['z_ridge'] + PARAPET + 0.2, [], out=FIRE, inn=INNER, caps=(False, False), clip=planes, col=None,
               damage=DMG, holes=0)
        xs = (X0, X0 + TS) if side == 'left' else (X1 - TS, X1)
        z_end = ZE + PARAPET + OVER * TP
        with Guard(b, holes=False):
            for (yy, sg) in ((Y0, -1), (Y1, 1)):
                # end of the parapet; it starts on the cornice so the wall top behind the cornice does not show
                ye = yy + sg * 0.005
                b.poly(FIRE, [(xs[0], ye, Z_WALL - 0.02), (xs[1], ye, Z_WALL - 0.02), (xs[1], ye, z_end), (xs[0], ye, z_end)], normal=(0, sg, 0))
            # coping (sheet metal) along both slopes (in pieces in the damaged variant, so the collapse can take some)
            xm = (xs[0] + xs[1]) / 2
            npc = 1 if DMG is None else 6
            for (ya, yb) in ((Y0, 0.0), (Y1, 0.0)):
                for k in range(npc):
                    y_a, y_b = ya + (yb - ya) * k / npc, ya + (yb - ya) * (k + 1) / npc
                    pa = Vector((xm, y_a, roof_top(y_a) + PARAPET + 0.03))
                    pb = Vector((xm, y_b, roof_top(y_b) + PARAPET + 0.03))
                    dv = pb - pa
                    b.obox(ROOF, (pa + pb) / 2, (dv.length + 0.05, TS + 0.1, 0.06), dv.to_track_quat('X', 'Z').to_matrix())
            # colliders of the parapet: stepped boxes from below the roof surface up to the parapet top
            xc0, xc1 = xs
            for k in range(12):
                ya, yb = Y0 + k * 0.5, Y0 + (k + 1) * 0.5
                b.col('brick', b.F, xc0, xc1, ya, yb, roof_top(ya) - 0.35, roof_top(yb) + PARAPET + 0.09)
                b.col('brick', b.F, xc0, xc1, -yb, -ya, roof_top(ya) - 0.35, roof_top(yb) + PARAPET + 0.09)
    with Guard(b, holes=False):
        firewall_marks(b)
        # colliders of the eaves (the kit's roof colliders stop at the wall line): the overhanging slope, its
        # boarded soffit and the gutter, stepped under the roof surface; and the plain courtyard cornice
        for (ye, sg) in ((Y0, -1), (Y1, 1)):
            for k in range(3):
                o0, o1 = OVER * k / 3, OVER * (k + 1) / 3 + (0.16 if k == 2 else 0.0)     # outward from the wall line
                ya, yb = sorted((ye + sg * o0, ye + sg * o1))
                zt = ZE + (OVER - OVER * (k + 0.5) / 3) * TP
                b.col('wood', b.F, X0 + TS, X1 - TS, ya, yb, ZE - 0.3, zt)
        b.col('brick', b.F, X0 + TS, X1 - TS, Y1, Y1 + 0.32, Z_WALL - 0.38, Z_WALL)
    # chimney stacks: groups on the firewalls and the spine wall
    for (cx, cy, cw, cd) in ((X0 + TS / 2, -2.3, 0.62, 1.15), (X0 + TS / 2, 2.1, 0.62, 0.9), (X1 - TS / 2, -2.0, 0.62, 1.15),
                             (X1 - TS / 2, 2.4, 0.62, 0.9), (-5.0, 0.0, 1.1, 0.55)):
        if DMG is not None and DMG.c and DMG.roof_gone(cx, cy):
            continue
        zr = roof_top(cy) + (PARAPET if abs(cx) > 9 else 0.0)
        # damaged: the stack in the middle stands on the spine wall from the attic floor up (seen through holes)
        B.chimney(b, cx, cy, cw, cd, (L[4] if (DMG is not None and abs(cx) < 9) else zr - 0.6), R['z_ridge'] + 1.15)
    Ff.up = Fu                                      # the upper wall (its z1 lets soot plumes rise over the windows)
    return R, Ff, Fb, gf, up, bk


DOWNPIPES = [(-9.4, Y0), (9.4, Y0), (-9.4, Y1), (9.4, Y1), (4.6, Y1)]


def gutter_run(b, pa, pc, gr):
    b.cyl(ROOF, pa, pc, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
    b.cyl(ROOF, pa, pc, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)


def gutters_damaged(b):
    """Gutters and downpipes of the damaged variant (cheaper than the kit's piecewise damaged gutters):
    the front gutter is cut at the collapsed corner with its end hanging down, the downpipe there lies in
    the rubble, another one is torn off above the ground."""
    gr, zg = 0.075, ZE - 0.18 / math.cos(math.radians(PITCH)) * 0.45
    for ye in (Y0 - OVER - gr, Y1 + OVER + gr):
        runs = DMG.trim_path([(X0 + TS, ye), (X1 - TS, ye)], zg) if DMG.c else [[(X0 + TS, ye), (X1 - TS, ye)]]
        for run in runs:
            xa, xc = run[0][0], run[-1][0]
            if xa > X0 + TS + 0.1 and ye < 0:
                # the torn end hangs from the last bracket
                L_ = 1.6
                pa = Vector((xa + 0.05, ye, zg))
                pc = pa + Vector((-math.cos(0.75), 0.0, -math.sin(0.75))) * L_
                gutter_run(b, pc, pa, gr)
                xa += 0.05
            gutter_run(b, Vector((xa, ye, zg)), Vector((xc, ye, zg)), gr)
    for k, (px, py) in enumerate(DOWNPIPES):
        sy = -1 if py < 0 else 1
        yw = py + sy * 0.1
        ye = (Y0 - OVER - gr) if sy < 0 else (Y1 + OVER + gr)
        zpt, zlow = Z_WALL - 0.75, 0.25
        if DMG.c and DMG.z_break(px, yw) < Z_WALL + 0.5:
            DMG.add_spill('piece', what='pipe', x=px + 0.6, y=yw + sy * 1.1, L=2.6, mat=ROOF)
            continue
        if k == 3:
            zlow = 1.9           # torn off below a bracket: the lower length lies on the ground
            DMG.add_spill('piece', what='pipe', x=px - 0.5, y=yw + sy * 0.7, L=1.7, mat=ROOF)
        downpipe(b, px, ye, yw, zg, zpt, zlow, sy)


def downpipe(b, px, ye, yw, zg, zpt, zlow, sy):
    """Downpipe from the gutter outlet (capped: seen from above it is the outlet's bottom) down the swan
    neck to the wall and to the shoe; sockets (collars) close the open ends at the bends, iron holdfasts
    hold it to the wall every 2.8 m."""
    b.cyl(ROOF, (px, ye, zg - 0.03), (px, ye, zpt + 0.3), 0.05, segs=6, caps=(True, False))
    b.cyl(ROOF, (px, ye, zpt + 0.3), (px, yw, zpt), 0.05, segs=6, caps=(False, False))
    b.cyl(ROOF, (px, yw, zpt), (px, yw, zlow), 0.05, segs=6, caps=(False, zlow > 0.3))
    joints = [(ye, zpt + 0.3), (yw, zpt)]
    if zlow <= 0.3:
        b.cyl(ROOF, (px, yw, 0.25), (px, yw + sy * 0.22, 0.05), 0.05, segs=6, caps=(False, True))
    for (yj, zj) in joints:
        b.cyl(ROOF, (px, yj, zj + 0.075), (px, yj, zj - 0.075), 0.064, segs=6)
    zz = 1.4
    while zz < zpt - 0.3:
        if zz > zlow:
            y_a, y_b = (yw - 0.1, yw + 0.06) if sy > 0 else (yw - 0.06, yw + 0.1)
            b.box(IRON, b.F, px - 0.065, px + 0.065, y_a, y_b, zz, zz + 0.03, skip=('+y' if sy < 0 else '-y'))
        zz += 4.4


def firewall_marks(b):
    """Marks on the blank firewalls (by variant): the outline of a pulled-down two-storey neighbour (patches
    of its plaster, a soot band along its gable roof line, dark stripes where its floors were) and a faded
    painted advertisement on a whitewashed ground, as on many Warsaw firewalls."""
    import random
    rnd = random.Random(1939)

    def ragged(pts, amp, step=0.95, closed=True):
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

    if VAR['ghost']:
        sx = -1 if VAR['ghost'] == 'left' else 1
        xl = (X0 - 0.004) if sx < 0 else (X1 + 0.004)
        nx = (sx, 0, 0)
        # old render of the neighbour's rooms: two storeys and the gable of its roof
        ghost = ragged([(Y1 - 0.35, -0.6), (Y1 - 0.35, 7.0), (0.0, 10.2), (Y0 + 0.3, 7.0), (Y0 + 0.3, -0.6)], 0.32)
        b.poly(BASE, [(xl, y, z) for (y, z) in ghost], normal=nx)
        xd = xl + sx * 0.002
        soot = [(Y0 + 0.3, 7.0), (0.0, 10.2), (Y1 - 0.35, 7.0)]
        for (pa, pb) in zip(soot, soot[1:]):
            b.poly('bld_brick_dark', [(xd, pa[0], pa[1] - 0.05), (xd, pb[0], pb[1] - 0.05), (xd, pb[0], pb[1] + 0.3),
                                      (xd, pa[0], pa[1] + 0.3)], normal=nx)
        # beam pockets of its floors (sooty stripes)
        for zf in (3.5, 6.85):
            b.poly('bld_brick_dark', [(xd, Y0 + 0.5, zf), (xd, Y1 - 0.6, zf), (xd, Y1 - 0.6, zf + 0.18), (xd, Y0 + 0.5, zf + 0.18)], normal=nx)
        # remnants of the painted walls of its rooms
        for (y0_, y1_, z0_, z1_) in ((-4.6, -0.9, 3.85, 6.6), (0.4, 4.9, 0.4, 3.25), (-5.2, -2.6, 0.5, 2.9)):
            patch = ragged([(y0_, z0_), (y1_, z0_), (y1_, z1_), (y0_, z1_)], 0.35, step=1.1)
            b.poly(STRUCT, [(xl + sx * 0.001, y, z) for (y, z) in patch], normal=nx)
    if VAR['advert']:
        side, big, small = VAR['advert']
        # advertisement (read from outside): faded paint on a whitewashed ground
        Fa = B.Frame((X1 + 0.004, 0.0, 0.0), math.pi / 2) if side == 'right' else B.Frame((X0 - 0.004, 0.0, 0.0), -math.pi / 2)
        b.fpoly(STRUCT, Fa, [(-4.3, 0.0, 9.3), (4.3, 0.0, 9.3), (4.3, 0.0, 12.55), (-4.3, 0.0, 12.55)], (0, -1, 0))
        for (z0, z1) in ((9.42, 9.5), (12.35, 12.43)):
            b.fpoly(IRON, Fa, [(-4.15, -0.002, z0), (4.15, -0.002, z0), (4.15, -0.002, z1), (-4.15, -0.002, z1)], (0, -1, 0))
        B.text(b, Fa, big, 0.0, 11.35, -0.003, IRON, size=1.05 if len(big) < 13 else 0.9)
        B.text(b, Fa, small, 0.0, 10.05, -0.003, 'bld_brick_dark', size=0.62)
        # thirty years of weather: the whitewash ground has flaked off at the edges and the brick shows
        # through (brick material in front of the ground and its border lines, behind the letters)
        for (u0, u1, z0, z1) in ((-4.42, -3.05, 9.18, 9.95), (3.15, 4.42, 11.95, 12.68), (3.72, 4.42, 10.25, 11.0),
                                 (-2.65, -1.25, 12.22, 12.68), (1.15, 2.95, 9.18, 9.6), (-4.42, -4.0, 11.2, 12.1)):
            patch = ragged([(u0, z0), (u1, z0), (u1, z1), (u0, z1)], 0.2, step=0.4)
            b.fpoly(FIRE, Fa, [(u, -0.0025, z) for (u, z) in patch], (0, -1, 0))


# ================================================================================================
# street facade
# ================================================================================================
def street_facade(b, Ff, gf, up):
    t = TF
    # --- shops ---------------------------------------------------------------------------------------
    for (a, c) in SHOP_W:
        green = c < 0
        B.shop_window(b, Ff, uf(a), uf(c), 0.55, SHOP_TOP, t, fy=0.08, mullions=1, frame='bld_wood_paint' if green else OAK, cover_z=0.0,
                      damage=DMG)
        m = (a + c) / 2
        basement(b, Ff, uf(m - 0.36), uf(m + 0.36), 0.1, 0.42, t)
    for c, green in ((-5.4, True), (5.4, False)):
        door(b, Ff, uf(c - 0.65), uf(c + 0.65), 0.0, SHOP_TOP, t, leaves=2, fan=0.6, glazed=True, panels=(1, [0.8, 1.5]),
               opens=(100, 100), frame='bld_wood_paint' if green else OAK, leaf='bld_wood_paint' if green else OAK, marker=True, damage=DMG)
        B.steps(b, Ff, uf(c - 0.8), uf(c + 0.8), -0.05, 1, rise=0.12, going=0.32, z_top=-0.01)
    # bakery: green wooden portal with its fascia sign
    ops = [(uf(-8.9), uf(-7.3), 'window', 0.55, SHOP_TOP), (uf(-6.05), uf(-4.75), 'door', 0.0, SHOP_TOP), (uf(-3.4), uf(-2.0), 'window', 0.55, SHOP_TOP)]
    B.shopfront(b, Ff, uf(-9.15), uf(-1.85), 4.05, ops, mat='bld_wood_paint', sign=VAR['shops'][0][0], depth=0.09)
    # draper's: enamel sign board over the openings, canvas awnings over the display windows
    b.box(IRON, Ff, uf(2.0), uf(8.9), -0.05, 0.0, 3.5, 4.02, skip='+y')
    b.box(PAINT, Ff, uf(2.0) - 0.02, uf(8.9) + 0.02, -0.055, -0.05, 3.5, 3.53, skip='+y+z')
    b.box(PAINT, Ff, uf(2.0) - 0.02, uf(8.9) + 0.02, -0.055, -0.05, 3.99, 4.02, skip='+y-z')
    sign = VAR['shops'][1][0]
    B.text(b, Ff, sign, uf(5.45), 3.76, -0.053, PAINT, size=min(0.34, 4.9 / len(sign)))
    for (a, c) in SHOP_W[2:]:
        if DMG is None:
            awning(b, Ff, uf(a) - 0.12, uf(c) + 0.12, 3.45, 1.05)
        else:
            # the canvas burnt or torn away: only the iron roller box is left
            b.box(IRON, Ff, uf(a) - 0.16, uf(c) + 0.16, -0.12, 0.0, 3.45, 3.55, skip='+y')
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
    B.text(b, Ff, VAR['number'], uf(1.79), 2.4, -0.047, PAINT, size=0.2 if len(VAR['number']) > 1 else 0.24)
    lamp_rosette(b, Ff, uf(-9.05), 6.6)
    lamp_rosette(b, Ff, uf(9.05), 6.6)
    # --- string course over the ground floor, sill courses ---------------------------------------------
    STR = [(0.0, 0.0), (0.04, 0.0), (0.04, 0.05), (0.16, 0.11), (0.19, 0.17), (0.19, 0.29), (0.23, 0.33), (0.23, 0.4), (0.0, 0.4)]
    sweep(b, TRIM, [(X0, Y0), (X1, Y0)], ZSPLIT - 0.4, STR)
    flat_faces(b, TRIM, X0, X1, Y0, 0.23, ZSPLIT, 0.04, ZSPLIT - 0.4)
    b.col('brick', b.F, X0, X1, Y0 - 0.23, Y0, ZSPLIT - 0.4, ZSPLIT)
    for (z, h) in ((UP2[0] - 0.33, 0.12), (UP3[0] - 0.29, 0.11)):
        cuts = sorted((o.u0 - 0.17, o.u1 + 0.17) for o in up if o.kind == 'door' and o.zb < z + h and o.zt > z)
        u = 0.0
        for (c0, c1) in cuts + [(W, W)]:
            for (s0, s1) in fspans(u, c0, z, z + h):
                b.box(TRIM, Ff, s0, s1, -0.07, 0.0, z, z + h, skip='+y')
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
                outside_only(b, Ff.up, B.window, u0, u1, zb, zt, t, style='cross', fy=0.12, surround=TRIM, double=False, bars=1, transom=0.28,
                             damage=DMG)
            else:
                B.window(b, Ff.up, u0, u1, zb, zt, t, style='cross', fy=0.12, surround=TRIM, head=(TRIM if fl == 2 else None),
                         double=DMG is None, bars=1 if DMG is None else 0, transom=0.28, damage=DMG)
                if DMG is None:
                    inner_front(b, Ff, u0, u1, zb, zt, t)
        else:
            door(b, Ff, u0, u1, zb, zt, t, leaves=2, fan=0.5, glazed=True, panels=(1, [0.7, 1.9]), opens=(78, 84),
                   frame=PAINT, leaf=PAINT, fy=0.12, fd=0.08, damage=DMG)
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
    for (s0, s1) in fspans(0.0, W, 14.62, Z_CORN):
        b.box(TRIM, Ff, s0, s1, -0.05, 0.0, 14.62, 14.7, skip='+y')
        b.box(TRIM, Ff, s0, s1, -0.02, 0.0, 14.7, Z_CORN, skip='+y-z')
    CROWN = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.06), (0.13, 0.12), (0.13, 0.2), (0.52, 0.25), (0.56, 0.28), (0.56, 0.44),
             (0.6, 0.48), (0.68, 0.6), (0.68, 0.7), (0.0, 0.7)]
    for (s0, s1) in fspans(0.0, W, Z_CORN, Z_WALL):
        sweep(b, TRIM, [(X0 + s0, Y0), (X0 + s1, Y0)], Z_CORN, CROWN)
        flat_faces(b, TRIM, X0 + s0, X0 + s1, Y0, 0.68, Z_WALL, 0.06, Z_CORN)
        b.col('brick', b.F, X0 + s0, X0 + s1, Y0 - 0.68, Y0, Z_CORN + 0.2, Z_WALL)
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
        k = max(1, int(Ln / 0.17))
        for i in range(1, k):
            xx = Ln * i / k
            zb_ = z + h - 0.22 if i % 2 else z     # short bars in the upper frieze between the long ones
            # flat bars (wrought iron), drawn as their two broad faces
            for (yy, sg) in ((-0.008, -1), (0.008, 1)):
                b.fpoly(IRON, S, [(xx - 0.009, yy, zb_), (xx + 0.009, yy, zb_), (xx + 0.009, yy, z + h - 0.045), (xx - 0.009, yy, z + h - 0.045)],
                        (0, sg, 0))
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
        door(b, F, u0, u1, 0.0, GATE_SPRING, t, leaves=2, fan=0.0, opens=(97, 97), panels=(1, [1.0, 1.2, 0.8]),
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
    """Attic crown (szczyt attyki) on the cornice over the centre axis: a plastered wall with blind side
    panels, a segmental pediment with a moulded edge and a keystone, a framed cartouche with the year in
    relief, and end pedestals with turned urns."""
    Ln, T = 4.4, 0.3
    x0, y0 = -Ln / 2, Y0 + 0.05
    # the roof rises behind the cornice: the composition starts where the crown comes out of the tin
    zw = Z_WALL
    z0 = roof_top(y0) + 0.02
    z1 = z0 + 0.95
    F = B.Frame((x0, y0, 0.0), 0.0)
    um = Ln / 2
    PW = 0.5                                     # pedestal width
    ua0, ua1 = PW - 0.05, Ln - PW + 0.05         # pediment springing (buried in the pedestals)
    cu0, cu1 = um - 0.72, um + 0.72              # cartouche
    # plinth course and the wall
    b.box(FACADE, F, 0.0, Ln, 0.0, T, zw, z0, skip='-z+z')
    b.box(TRIM, F, -0.03, Ln + 0.03, -0.05, T + 0.03, z0, z0 + 0.12)
    b.box(FACADE, F, 0.0, Ln, 0.0, T, z0 + 0.12, z1, skip='-z+z')
    # segmental pediment: plastered tympanum and a moulded edge running round the arc
    hw, h = um - ua0, 0.55
    R = (hw * hw + h * h) / (2 * h)
    zc = z1 + h - R
    a0 = math.asin(hw / R)
    n = 10
    arc = [(um + R * math.sin(-a0 + 2 * a0 * i / n), zc + R * math.cos(-a0 + 2 * a0 * i / n), -a0 + 2 * a0 * i / n) for i in range(n + 1)]
    for yy, sg in ((0.0, -1), (T, 1)):
        b.fpoly(FACADE, F, [(um, yy, z1)] + [(u, yy, z) for (u, z, a) in arc], (0, sg, 0))
    PROF = [(0.0, 0.0), (-0.05, 0.0), (-0.1, 0.07), (-0.1, 0.16), (T + 0.04, 0.16), (T + 0.04, 0.07), (T, 0.0)]
    for (ua, za, aa), (ub_, zb_, ab) in zip(arc, arc[1:]):
        ra, rb = (math.sin(aa), math.cos(aa)), (math.sin(ab), math.cos(ab))
        for (ya, qa), (yb, qb) in zip(PROF, PROF[1:]):
            pts = [(ua + ra[0] * qa, ya, za + ra[1] * qa), (ub_ + rb[0] * qa, ya, zb_ + rb[1] * qa),
                   (ub_ + rb[0] * qb, yb, zb_ + rb[1] * qb), (ua + ra[0] * qb, yb, za + ra[1] * qb)]
            on, oy = -(qb - qa), (yb - ya)          # outward normal in the (y, r) plane of the profile
            am = (aa + ab) / 2
            b.fpoly(TRIM, F, pts, (math.sin(am) * oy, on, math.cos(am) * oy))
    # keystone over the crown of the arc
    zt = z1 + h
    b.fpoly(TRIM, F, [(um - 0.09, -0.12, zt - 0.14), (um + 0.09, -0.12, zt - 0.14), (um + 0.13, -0.12, zt + 0.26), (um - 0.13, -0.12, zt + 0.26)], (0, -1, 0))
    b.fpoly(TRIM, F, [(um - 0.13, -0.12, zt + 0.26), (um + 0.13, -0.12, zt + 0.26), (um + 0.13, T + 0.06, zt + 0.26), (um - 0.13, T + 0.06, zt + 0.26)], (0, 0, 1))
    b.fpoly(TRIM, F, [(um + 0.13, T + 0.06, zt + 0.26), (um - 0.13, T + 0.06, zt + 0.26), (um - 0.09, T + 0.06, zt - 0.14), (um + 0.09, T + 0.06, zt - 0.14)], (0, 1, 0))
    for sg in (-1, 1):
        b.fpoly(TRIM, F, [(um + sg * 0.09, -0.12, zt - 0.14), (um + sg * 0.09, T + 0.06, zt - 0.14), (um + sg * 0.13, T + 0.06, zt + 0.26),
                          (um + sg * 0.13, -0.12, zt + 0.26)], (sg, 0, -0.1))
    # string course of the side parts (stops at the cartouche frame)
    for (a, c) in ((ua0, cu0), (cu1, ua1)):
        b.box(TRIM, F, a, c, -0.06, 0.0, z1 - 0.08, z1, skip='-x+x+y')
    # blind panels of the side parts
    for (a, c) in ((PW + 0.1, cu0 - 0.12), (cu1 + 0.12, Ln - PW - 0.1)):
        b.ring(TRIM, F, a, c, z0 + 0.26, z1 - 0.2, 0.05, -0.025, 0.0, outer=True, back=False)
    # cartouche: moulded frame with eared top corners, a cream field and the year standing out of it
    zc0, zc1 = z0 + 0.22, z1 + 0.3
    b.ring(TRIM, F, cu0, cu1, zc0, zc1, 0.09, -0.07, 0.0, outer=True, back=False)
    b.ring(TRIM, F, cu0 + 0.09, cu1 - 0.09, zc0 + 0.09, zc1 - 0.09, 0.03, -0.035, 0.0, outer=False, back=False, inner=True)
    for sg in (-1, 1):
        ue = cu0 - 0.07 if sg < 0 else cu1
        b.box(TRIM, F, ue, ue + 0.07, -0.07, 0.0, zc1 - 0.24, zc1, skip='+y')
        b.box(TRIM, F, ue + (0.0 if sg < 0 else 0.0), ue + 0.07, -0.05, 0.0, zc0 - 0.1, zc0 + 0.06, skip='+y')
    b.fpoly(STRUCT, F, [(cu0 + 0.12, -0.012, zc0 + 0.12), (cu1 - 0.12, -0.012, zc0 + 0.12), (cu1 - 0.12, -0.012, zc1 - 0.12),
                        (cu0 + 0.12, -0.012, zc1 - 0.12)], (0, -1, 0))
    relief_text(b, F, VAR['year'], um, (zc0 + zc1) / 2 - 0.02, -0.04, 0.028, TRIM, size=0.4)
    # end pedestals: base, shaft with a sunk panel, cap, turned urn
    URN = [(0.12, 0.0), (0.12, 0.05), (0.06, 0.09), (0.16, 0.2), (0.15, 0.32), (0.07, 0.39), (0.1, 0.44), (0.0, 0.58)]
    for (p0, p1) in ((-0.08, PW), (Ln - PW, Ln + 0.08)):
        b.box(STRUCT, F, p0, p1, -0.1, T + 0.04, zw, z0, skip='-z+z')
        b.box(TRIM, F, p0 - 0.03, p1 + 0.03, -0.13, T + 0.07, z0, z0 + 0.16)
        b.box(STRUCT, F, p0, p1, -0.1, T + 0.04, z0 + 0.16, z1 + 0.24, skip='-z+z')
        b.ring(TRIM, F, p0 + 0.08, p1 - 0.08, z0 + 0.3, z1 + 0.1, 0.04, -0.13, -0.1, outer=True, back=False)
        b.box(TRIM, F, p0 - 0.04, p1 + 0.04, -0.14, T + 0.08, z1 + 0.24, z1 + 0.3, skip='')
        b.box(TRIM, F, p0 - 0.01, p1 + 0.01, -0.11, T + 0.05, z1 + 0.3, z1 + 0.36, skip='-z')
        pc = (p0 + p1) / 2
        lathe(b, TRIM, F.p(pc, T / 2 - 0.03, z1 + 0.36), URN, segs=6)
    b.col('brick', b.F, x0 - 0.08, x0 + Ln + 0.08, y0 - 0.1, y0 + T + 0.05, zw, z1 + 0.36)
    b.col('brick', b.F, x0 + ua0, x0 + ua1, y0 - 0.1, y0 + T + 0.04, z1 + 0.36, z1 + h + 0.12)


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
        # roof slope of the dormer: tin top, boarded underside, and its edges (verge at the front, eaves)
        pts = [(xc + sg * (w + 0.08), yf - 0.08, ze - 0.03), (xc, yf - 0.08, zr), (xc, yr, zr), (xc + sg * (w + 0.08), ye + 0.03, ze - 0.03)]
        low = [(p[0], p[1], p[2] - 0.05) for p in pts]
        b.poly(ROOF, pts, normal=(sg * 0.5, 0, 1))
        b.poly('bld_wood_planks', low, normal=(-sg * 0.5, 0, -1))
        b.poly('bld_wood_paint', [pts[0], pts[1], low[1], low[0]], normal=(0, -1, 0))
        b.poly('bld_wood_paint', [pts[3], pts[0], low[0], low[3]], normal=(sg, 0, 0))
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
                outside_only(b, Fb, B.window, o.u0, o.u1, o.zb, o.zt, t, style='casement2', fy=0.1,
                             surround=None, double=False, bars=0, transom=0.28, damage=DMG)
            else:
                B.window(b, Fb, o.u0, o.u1, o.zb, o.zt, t, style='casement2', fy=0.1, surround=None,
                         double=False, bars=0, transom=0.28, damage=DMG)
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
    sweep(b, YARD, [(X1, Y1), (X0, Y1)], Z_WALL - 0.38, BACKC)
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
               regions=[((SH0, SH1, SP1, LAND), 'bld_concrete')], bottom=INNER, edge=INNER, col='wood', damage=DMG)
    B.slab(b, IX0, IX1, IY0, IY1, L[4], SLAB, top='bld_wood_planks', bottom=INNER, col='wood', damage=DMG)


def inner_walls(b):
    # ---- ground floor ----------------------------------------------------------------------------
    c0 = L[1] - SLAB
    B.partition(b, -GX - GT / 2, IY0, -GX - GT / 2, IY1, 0.0, c0, t=GT)
    Fg = B.partition(b, GX + GT / 2, IY0, GX + GT / 2, IY1, 0.0, c0, t=GT, doors=[(0.85 - IY0, 1.1, 2.75)])
    door(b, Fg, 0.85 - IY0 - 0.55, 0.85 - IY0 + 0.55, 0.0, 2.75, GT, leaves=2, fan=0.55, glazed=True, panels=(1, [0.8, 1.2]),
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
    k0, k1 = VAR['shops'][0][1], VAR['shops'][1][1]
    B.counter(b, F0, -7.55, -2.35, w=2.6, d=0.62)
    for (x, w, sd) in ((-7.6, 3.0, 7), (-3.05, 2.1, 8)):
        B.shelves(b, F0, x, SP0 - 0.2, w=w, d=0.38, seed=sd, goods=k0 not in SHOP_GOODS)
        shop_goods(b, x, SP0 - 0.2, w, k0, sd)
    counter_goods(b, -7.55, -2.35, 2.6, k0)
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
    for (x, w, sd) in ((3.3, 2.6, 9), (7.8, 3.0, 10)):
        B.shelves(b, F0, x, SP0 - 0.2, w=w, d=0.38, seed=sd, goods=k1 not in SHOP_GOODS)
        shop_goods(b, x, SP0 - 0.2, w, k1, sd)
    counter_goods(b, 7.75, -2.35, 2.5, k1)
    B.table(b, F0, 3.2, -2.5, w=1.4, d=0.8, h=0.82)
    if k1 == 'cloth':
        # a bolt being measured out on the cutting table: the roll, the unrolled length, a wooden yard rule
        b.cyl('bld_textile', (2.75, -2.5, 0.89), (2.75, -2.15, 0.89), 0.07, segs=6)
        b.box('bld_textile', F0, 2.75, 3.75, -2.5, -2.15, 0.82, 0.83, skip='-z')
        b.box('bld_wood_planks', F0, 2.9, 3.9, -2.68, -2.64, 0.82, 0.84, skip='-z')
    else:
        for k in range(3):
            b.box('bld_wood_planks', F0, 2.7 + k * 0.36, 2.98 + k * 0.36, -2.75, -2.3, 0.82, 1.0, skip='-z')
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
        # (damaged variant: the chairs went to the street barricades)
        for (cx, cy, yaw) in ((((-0.35, -2.2, math.pi), (0.35, -3.6, 0.0)) if i == 1 else ((0.35, -3.6, 0.2),)) if DMG is None else ()):
            B.chair(b, F, cx, cy, yaw=yaw)
        if DMG is None:
            sofa(b, F, 1.6, SP0 - 0.42)
        if DMG is None or i == 1:
            picture(b, F, 1.6, SP0, 1.72, 1.25, 0.85)
        if i == 2 and DMG is None:
            kredens(b, F, -1.6, SP0)
        # room A (west): bedroom (damaged variant, second floor: the beds and the wardrobe went into the
        # barricade in the gateway; the room lies under the collapsed corner anyway)
        looted = DMG is not None and i == 2
        B.tiled_stove(b, F, -PART - 0.075 - 0.42, SP0 - 0.33, yaw=0.0)
        if not looted:
            B.bed(b, F, -8.4, SP0 - 1.05, yaw=math.pi, w=1.1)
        if i == 1:
            B.bed(b, F, -7.1, SP0 - 1.05, yaw=math.pi, w=1.1)
        if not looted:
            B.wardrobe(b, F, IX0 + 0.3, -3.3, yaw=math.pi / 2)
        crucifix(b, F, -7.75 if i == 1 else -8.4, SP0, 1.72)
        # room C (east): dining room / study
        B.tiled_stove(b, F, PART + 0.075 + 0.42, SP0 - 0.33, yaw=0.0)
        if i == 1:
            B.table(b, F, 7.0, -2.8, w=1.5, d=0.9)
            for (cx, cy, yaw) in (((6.6, -3.5, 0.0), (7.4, -2.1, math.pi)) if DMG is None else ()):
                B.chair(b, F, cx, cy, yaw=yaw)
            B.wardrobe(b, F, IX1 - 0.3, -1.5, yaw=-math.pi / 2, w=1.6, d=0.55, h=1.9)
            kredens(b, F, 7.25, SP0)
        elif not looted:
            B.table(b, F, 8.4, -3.0, w=1.3, d=0.75)
            B.chair(b, F, 8.4, -2.4, yaw=math.pi)
            B.shelves(b, F, IX1 - 0.2, -1.3, w=1.6, d=0.36, h=2.1, yaw=-math.pi / 2, seed=20 + i, goods=DMG is None)
            if DMG is None:
                picture(b, F, IX1, -3.15, 1.75, 0.9, 0.65, yaw=-math.pi / 2)
        # kitchen
        B.kitchen_range(b, F, IX1 - 0.33, 2.3, yaw=-math.pi / 2)
        if not looted:
            B.table(b, F, 8.0, 4.4, w=1.1, d=0.75)
        if i == 1 and DMG is None:
            B.chair(b, F, 7.5, 4.4, yaw=-math.pi / 2)


SHOP_GOODS = ('bread', 'cloth')


def shop_goods(b, x, y, w, kind, seed, d=0.38, h=2.4, n=5):
    """Goods on a shop's wall shelving (B.shelves at x, y, open toward -y): a bakery's loaves and rolls in
    rows with wicker baskets at the bottom, a draper's bolts of cloth lying in stacks."""
    if kind not in SHOP_GOODS or DMG is not None:
        return          # (damaged variant: the shop was emptied in the siege)
    import random
    rnd = random.Random(seed * 31 + 7)
    F = B.Frame((x, y, 0.0), 0.0)
    y0, y1 = -d / 2 + 0.04, d / 2 - 0.06
    levels = (1, 2, 3) if kind == 'bread' else (1, 2)
    for k in levels:
        z = 0.1 + (h - 0.15) * k / n + 0.025
        u = -w / 2 + 0.07
        while u < w / 2 - 0.12:
            if kind == 'bread':
                if k == 1:
                    # wicker baskets with rolls (bulki) heaped in them, on the bottom shelf
                    bw = 0.62
                    if u + bw > w / 2 - 0.05:
                        break
                    b.box('bld_wood_planks', F, u, u + bw, y0, y1, z, z + 0.16, skip='-z+y')
                    b.fpoly('bld_floor_boards', F, [(u + 0.03, y0 + 0.03, z + 0.2), (u + bw - 0.03, y0 + 0.03, z + 0.2),
                                                    (u + bw - 0.03, y1 - 0.03, z + 0.2), (u + 0.03, y1 - 0.03, z + 0.2)], (0, 0, 1))
                    b.fpoly('bld_floor_boards', F, [(u + 0.03, y0 + 0.03, z + 0.16), (u + bw - 0.03, y0 + 0.03, z + 0.16),
                                                    (u + bw - 0.03, y0 + 0.03, z + 0.2), (u + 0.03, y0 + 0.03, z + 0.2)], (0, -1, 0))
                    u += bw + 0.15
                    continue
                # loaves lying across the shelf (domed: a narrower top), a dark rye loaf now and then
                lw = 0.18 + 0.05 * rnd.random()
                lh = 0.1 + 0.03 * rnd.random()
                m = 'bld_door' if rnd.random() < 0.3 else 'bld_floor_boards'
                b.fpoly(m, F, [(u, y0 + 0.02, z), (u + lw, y0 + 0.02, z), (u + lw - 0.03, y0 + 0.02, z + lh), (u + 0.03, y0 + 0.02, z + lh)], (0, -1, 0))
                b.fpoly(m, F, [(u + 0.03, y0 + 0.02, z + lh), (u + lw - 0.03, y0 + 0.02, z + lh), (u + lw - 0.03, y1 - 0.02, z + lh),
                               (u + 0.03, y1 - 0.02, z + lh)], (0, 0, 1))
                u += lw + 0.06 + 0.04 * rnd.random()
            else:
                # bolts of cloth: flat folded lengths, one or two to a stack, the folds toward the shop
                bw = 0.32 + 0.08 * rnd.random()
                if u + bw > w / 2 - 0.05:
                    break
                zz = z
                for j in range(1 + int(rnd.random() * 2)):
                    th = 0.08 + 0.05 * rnd.random()
                    m = ('bld_textile', 'bld_wood_paint', 'bld_window_frame', 'bld_textile')[int(rnd.random() * 4)]
                    b.box(m, F, u + 0.01 * j, u + bw - 0.01 * j, y0, y1 - 0.02, zz, zz + th, skip='-z+y')
                    zz += th
                u += bw + 0.06 + 0.05 * rnd.random()


def counter_goods(b, x, y, w, kind):
    """On the shop counter (B.counter at x, y, top at 0.95): a till (kasa) at one end, and the bakery's
    tray of rolls or the draper's open bolt."""
    S = B.Frame((x, y, 0.0), 0.0)
    zt = 0.95
    if DMG is not None:
        return
    # cash register: body with a sloping key board, a raised top (number window)
    u = w / 2 - 0.42
    b.box('bld_iron', S, u, u + 0.34, -0.2, 0.12, zt, zt + 0.17, skip='-z')
    b.fpoly('bld_iron', S, [(u, 0.12, zt + 0.17), (u + 0.34, 0.12, zt + 0.17), (u + 0.34, -0.06, zt + 0.27), (u, -0.06, zt + 0.27)], (0, 1, 1))
    for uu in (u, u + 0.34):
        b.fpoly('bld_iron', S, [(uu, 0.12, zt + 0.17), (uu, -0.06, zt + 0.27), (uu, -0.06, zt + 0.17)], (1 if uu > u else -1, 0, 0))
    b.box('bld_iron', S, u + 0.04, u + 0.3, -0.2, -0.06, zt + 0.17, zt + 0.33, skip='-z')
    b.box('bld_window_frame', S, u + 0.08, u + 0.26, -0.205, -0.2, zt + 0.25, zt + 0.31, skip='+y')
    if kind == 'bread':
        b.box('bld_wood_planks', S, -w / 2 + 0.2, -w / 2 + 0.75, -0.2, 0.18, zt, zt + 0.05, skip='-z')
        for k in range(4):
            uu = -w / 2 + 0.26 + k * 0.12
            b.box('bld_floor_boards', S, uu, uu + 0.1, -0.12, 0.08, zt + 0.05, zt + 0.11, skip='-z')
    elif kind == 'cloth':
        b.box('bld_textile', S, -w / 2 + 0.25, -w / 2 + 0.8, -0.2, 0.15, zt, zt + 0.08, skip='-z')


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
def build(damaged=False, variant='a'):
    global DMG, VAR, FACADE, STRUCT
    VAR = VARIANTS[variant]
    FACADE, STRUCT = VAR['facade'], VAR['struct']
    bid = ID + ('' if variant == 'a' else '_' + variant) + ('_damaged' if damaged else '')
    b = B.Building(bid, seed=47)
    HOLES.clear()
    DMG = None
    if damaged:
        # heavy shelling: the upper street corner over the bakery came down to the second floor (its floor
        # stays, the rubble of the storey above lies on it and in the street); shell holes on the piers
        DMG = B.Damage('heavy', seed=9, collapse=False, rubble=0, roof=0.15, roof_size=1.1, tiles=0.0, glass=0.42, pocks=0.0, inside=False, spalls=0.06,
                       detail=0.12, gutters=0.15)
        if os.environ.get('KAM_NOCOLLAPSE') is None:
            DMG.set_collapse(X0, Y0, float(os.environ.get('KAM_Z', L[2] + 0.9)), Z_WALL + 0.4, r=float(os.environ.get('KAM_R', 4.6)), floor=L[2], inner=(IX0, IX1, IY0, IY1), out=(0.0, -1.0), wall=FACADE,
                             heap=False)
        DMG.levels = L[:4]
    R, Ff, Fb, gf, up, bk = exterior(b)
    if DMG is not None:
        for (kind, kw) in DMG.spills:
            if kind == 'hole':
                F, u, z, w, h = kw['F'], kw['u'], kw['z'], kw['w'], kw['h']
                HOLES.append((F, u - 0.95 * w, u + 0.95 * w, z - 0.95 * h, z + 0.95 * h))
    with Guard(b):
        street_facade(b, Ff, gf, up)
    with Guard(b):
        yard_facade(b, Fb, bk)
    if DMG is not None:
        clip_soot(b, Ff, up)
        clip_soot(b, Fb, bk)
    for xc in (-5.4, 5.4):
        yf = Y0 + 1.9
        if DMG is not None:
            continue          # damaged variant: the light tin dormers were blown off the roof
        if DMG is not None and not all(roof_solid(b, xc + dx, yf + dy) for dx in (-0.6, 0.0, 0.6) for dy in (0.0, 0.6, 1.2)):
            continue          # the dormer went with the roof round it
        with Guard(b, holes=False):
            dormer(b, xc, yf)
    floors(b)
    with Guard(b, holes=False):
        inner_walls(b)
        staircase(b)
        furniture(b)
    if DMG is not None:
        if DMG.c is not None:
            # the masonry of the collapsed corner lies in the street against the bakery front: kept inside the
            # plot's frontage (x >= X0: the neighbour's house stands beyond the firewall) and clear of the
            # bakery door, so the shop stays enterable
            B.heap(b, X0 + 1.95, Y0 - 0.02, 1.95, 1.75, 1.35, DMG.rng, yaw=math.pi, half=True, wall=FACADE, chunks=8, timber=1, tiles=0,
                   col=None)
            # its colliders stop at the eave line, so the damaged kit keeps the intact one's footprint (maps swap
            # them on the same plot): the low toe of the heap further out is walked over
            for (y_out, zt) in ((0.9, 0.55), (0.55, 0.95), (0.25, 1.25)):
                b.col('brick', b.F, X0 + 0.15, X0 + 3.6 - y_out * 0.9, Y0 - y_out, Y0, 0.0, zt)
            # bricks and lumps of plaster thrown further out into the street
            B.scatter(b, X0 + 2.6, Y0 - 3.4, 2.3, 1.2, DMG.rng, n=7, kinds=('brick', 'brick', 'plaster'))
            # inside, on the second floor in the corner under the break: what came down from the third
            B.heap(b, IX0 + 1.15, IY0 + 1.15, 1.05, 1.05, 0.5, DMG.rng, z0=L[2] + 0.005, skirt=-0.01, wall=FACADE, chunks=4, timber=1, tiles=0)
        DMG.finish(b)
    return b, R


def clip_soot(b, F, ops):
    """Soot plumes over burnt-out windows are decals a few cm in front of the wall: where a plume rose over
    the opening of the storey above (a balcony door, a window) it hung in the air across that opening. Cuts
    every plume of the wall (frame F) off below the sill of the next opening above it."""
    pl = b.uvpolys.get('bld_soot', [])
    out = []
    for (pts, uvs) in pl:
        loc = [((p - F.o).dot(F.ux), (p - F.o).dot(F.uy), p.z) for p in pts]
        if not all(abs(q[1]) < 0.08 for q in loc):
            out.append((pts, uvs))
            continue
        umin, umax = min(q[0] for q in loc), max(q[0] for q in loc)
        zmin = min(q[2] for q in loc)
        lims = [o.zb - 0.17 for o in ops if o.u0 - 0.3 < umax and umin < o.u1 + 0.3 and o.zb > zmin + 0.25]
        if not lims:
            out.append((pts, uvs))
            continue
        zl = min(lims)
        P = list(zip(pts, uvs))
        C = []
        for i in range(len(P)):
            (a, ua), (c, uc) = P[i - 1], P[i]
            ina, inc = a.z <= zl, c.z <= zl
            if ina != inc:
                t = (zl - a.z) / (c.z - a.z)
                C.append((a.lerp(c, t), (ua[0] + (uc[0] - ua[0]) * t, ua[1] + (uc[1] - ua[1]) * t)))
            if inc:
                C.append((c, uc))
        if len(C) >= 3:
            out.append(([q[0] for q in C], [q[1] for q in C]))
    b.uvpolys['bld_soot'] = out


def roof_solid(b, x, y):
    """True if the roof surface (tin) covers the plan point (x, y) - the damaged roof has holes."""
    zt = roof_top(y)
    for store in (b.polys, b.uvpolys):
        for e in store.get(ROOF, []):
            pts = e[0]
            if abs(sum(p.z for p in pts) / len(pts) - zt) > 0.6:
                continue
            n = B._newell(pts)
            if n.length < 1e-9 or n.normalized().z < 0.6:
                continue
            inside = False
            for i in range(len(pts)):
                a, c = pts[i], pts[i - 1]
                if (a.y > y) != (c.y > y) and x < (c.x - a.x) * (y - a.y) / (c.y - a.y) + a.x:
                    inside = not inside
            if inside:
                return True
    return False


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    variant = argv[argv.index('--variant') + 1] if '--variant' in argv else 'a'
    b, R = build(damaged='--damaged' in argv, variant=variant)
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print('TRIS', sum(tris.values()), sorted(tris.items(), key=lambda kv: -kv[1]))
        print('COLS', len(b.colliders), 'DOORS', len(b.doors), 'COVER', len(b.covers))
    else:
        out = argv[argv.index('--out') + 1] if '--out' in argv else None
        B.export(b, path=out, budget=25000)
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
