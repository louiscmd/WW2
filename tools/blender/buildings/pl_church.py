"""pl_church - neo-Gothic brick parish church of a small town or large village in Mazovia / the Lublin region,
built about 1905-1912 (the "Vistula Gothic" of J. P. Dziekonski, S. Szyller and their followers).

Exposed red brick with light lime mortar on a granite plinth. A single west tower 6 x 6 m: pointed portal with
stepped orders under a gablet (wimperg) and three steps, a traceried lancet above, blind pointed niches, a
belfry with paired louvred openings, a corbelled cornice, four gablets with clock dials and four corner
pinnacles round an octagonal sheet-metal spire with ball and cross (35 m). Nave 26 x 12 m with stepped
buttresses, diagonal corner buttresses with pinnacles, two-light traceried lancets (leaded glass with saddle
bars), a white frieze under a brick corbel cornice, parapet gables with blind niches, a steep beaver-tail tile
roof with a ridge turret (sygnaturka) over the chancel arch. Narrower, lower chancel with a three-sided apse and
radial buttresses; sacristy with its own gable on the north side. South side door under its own gablet.

Inside (enterable): the tower base is the vestibule (kruchta) with a dog-leg stair to the organ gallery (chor)
over the west bay, which stands on a three-arch arcade; pointed barrel vaults with brick transverse ribs on
wall shafts; rows of pews either side of the central aisle; pulpit with stair and sounding board on the north
wall; side altars; communion rail, rood beam with crucifix in the chancel arch; high altar with a neo-Gothic
retable in the apse; vestment press and table in the sacristy.

    blender -b --factory-startup --python tools/blender/buildings/pl_church.py -- [--damaged] [--preview <dir>] [--only a,b] [--no-export]

--damaged builds and exports pl_church_damaged (see damage_spec()): same footprint, front and doors as the intact
church, so a map can swap one for the other.

Frame: origin at the nave floor level in the middle of the footprint; the tower front (west) faces -Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

ID = 'pl_church'
BR, BD, PW, STN = 'bld_brick_red', 'bld_brick_dark', 'bld_plaster_white', 'bld_stone_plinth'
TILE, TIN, IRON = 'bld_roof_tiles', 'bld_roof_tin', 'bld_iron'
INN, GRY = 'bld_interior_plaster', 'bld_plaster_grey'
WOOD, PAINT, PLANK, BOARDS, CREAM, TEX = ('bld_door', 'bld_wood_paint', 'bld_wood_planks', 'bld_floor_boards',
                                          'bld_window_frame', 'bld_textile')
GL = B.GLASS
OCH = 'bld_plaster_ochre'                     # stands in for gilding (altars, frames)


def tand(a):
    return math.tan(math.radians(a))


# ================================================================================================
# Layout (metres, Blender frame)
# ================================================================================================
PL_BOT, PL_TOP, PL_PR = -1.2, 0.7, 0.07       # granite plinth (reaches 1.2 m down: the church stands on a rise)
# nave
NX, NT = 6.0, 0.75
NW, NE = -14.7, 11.3                          # west / east outer faces
NIX, NIW, NIE = NX - NT, NW + NT, NE - NT     # inner faces 5.25, -13.95, 10.55
ZN = 8.2                                      # nave cornice top
PITCH = 50.0
TP = tand(PITCH)
OV, RTH, CPR, PAR = 0.45, 0.18, 0.25, 0.4     # eave overhang, roof thickness, cornice projection, gable parapet
VT = RTH / math.cos(math.radians(PITCH))      # vertical roof thickness
BAYS = [NIW + 4.9 * k for k in range(6)]      # bay boundaries (inner), buttresses at the four inner ones
WIN_Y = [(BAYS[k] + BAYS[k + 1]) / 2 for k in range(5)]
NVS, NVR = ZN - 0.6, 3.2                      # nave vault springing and rise
# tower
TX, TT = 3.0, 0.9
TY0 = NW - 5.25                               # tower front face -19.95
TYI = TY0 + TT                                # vestibule front inner face -19.05
TXI = TX - TT                                 # 2.1
TZ = 19.6                                     # tower walls / cornice top
CEIL_V = 6.6                                  # vestibule ceiling (top of slab)
GAL_Z = 3.8                                   # organ gallery floor
GAL_Y = NIW + 4.5                             # gallery front edge -9.45
SPIRE_A, SPIRE_Z = 1.95, 33.2
# chancel
CX, CT = 4.0, 0.7
CIX = CX - CT
CL = 7.0                                      # straight part
YA = NE + CL                                  # apse starts 18.3
T225 = tand(22.5)
YC = YA - CX * T225                           # octagon centre 16.643
ZC = 7.0                                      # chancel cornice top
CVS, CVR = 6.3, 2.4
CHF = 0.51                                    # chancel / sacristy floor (3 steps)
DADO = 1.9                                    # darker painted dado inside (lamperia)
# sacristy
SX0, SX1, SY0, SY1, ST_ = -7.8, -CX, 12.85, 17.65, 0.6
ZS = 4.2
SPITCH = 40.0
ROOT = None
DM = None                                     # B.Damage of the variant being built (None: the intact church)

# Shell holes of the _damaged variant, per wall: (u along the wall, z centre, width, height). They sit in the
# brick between the windows, clear of the buttresses (which are not wall openings, so not avoided by the kit).
#   nave_S: u = y - NW; nave_N: u = NE - y; tower faces: u from the left end seen from outside.
# The kit keeps the whole hole (with the knocked-off ring outside and the wider scabbing inside, about 1.95 x
# the hole) 0.12 m clear of every opening, so the narrow piers between the nave windows only take small holes.
HOLES = {
    # (the low ones, centre below DADO, are breaches under a window: chest high firing holes into the aisle)
    'nave_S': [(11.5, 4.7, 0.44, 0.44), (19.35, 4.3, 0.5, 0.46), (17.9, 1.4, 0.8, 0.56)],
    'nave_N': [(14.52, 5.2, 0.46, 0.46), (17.9, 1.38, 0.76, 0.54)],
    'nave_W': [(1.55, 3.0, 0.82, 0.72), (10.3, 2.75, 0.7, 0.62)],
    'nave_E': [(1.0, 5.2, 0.62, 0.56)],
    'tower_front': [(1.45, 8.8, 0.6, 0.56), (3.0, 12.95, 0.5, 0.46)],
    'tower_south': [(4.1, 9.0, 0.8, 0.7)],
    'tower_north': [(1.15, 9.3, 0.85, 0.74)],
}
LOW_TOP = 2.12                                # top of the dado-coloured column round a low breach (windows from 2.4)
SPIRE_BREAK = 25.4                           # the spire was shot off above this height (z)


def roofz(hw, zc, pitch=PITCH, ov=OV, cpr=CPR, rth=RTH):
    """Heights of a roof over walls of half width hw whose cornice tops are at zc (as the kit's roof())."""
    tp = tand(pitch)
    vt = rth / math.cos(math.radians(pitch))
    z_plate = zc + cpr * tp + vt
    z_edge = z_plate - ov * tp
    return dict(tp=tp, vt=vt, plate=z_plate, edge=z_edge, ridge=z_edge + (hw + ov) * tp, wall_top=z_plate - vt,
                hw=hw, ov=ov)


RN = roofz(NX, ZN)
RC = roofz(CX, ZC)
RS = roofz((SY1 - SY0) / 2, ZS, pitch=SPITCH, ov=0.35, cpr=0.15, rth=0.15)


# ================================================================================================
# Geometry helpers
# ================================================================================================
def arch_half(h, r, n):
    """Left half of a pointed two-centred arch, half span h, rise r: points (x, z) from (-h, 0) to (0, r).
    r >= h: centres on the springing line (jambs tangent); flatter: centres below it."""
    if r >= h - 1e-6:
        c, d = (r * r - h * h) / (2 * h), 0.0
    else:
        c = 0.25 * h
        d = (r * r - 2 * c * h - h * h) / (2 * r)
    R = math.hypot(c + h, d)
    a0 = math.atan2(-d, -h - c) % (2 * math.pi)       # (-0.0 would give -pi)
    a1 = math.atan2(r - d, -c) % (2 * math.pi)
    pts = [(c + R * math.cos(a0 + (a1 - a0) * i / n), d + R * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
    pts[0], pts[-1] = (-h, 0.0), (0.0, r)
    return pts


def arch_pts(u0, u1, zs, r, n):
    """Pointed arch outline in (u, z) from (u0, zs) over the apex to (u1, zs)."""
    h, uc = (u1 - u0) / 2, (u0 + u1) / 2
    hp = arch_half(h, r, n)
    return [(uc + x, zs + z) for x, z in hp] + [(uc - x, zs + z) for x, z in reversed(hp[:-1])]


def arch_x_at(u0, u1, zs, r, z, n=24):
    """Half width of the arch opening at height z (above the springing)."""
    if z <= zs:
        return (u1 - u0) / 2
    dz = z - zs
    hp = arch_half((u1 - u0) / 2, r, n)
    for (x0, z0), (x1, z1) in zip(hp, hp[1:]):
        if z0 <= dz <= z1:
            t = (dz - z0) / max(1e-9, z1 - z0)
            return -(x0 + (x1 - x0) * t)
    return 0.0


def _outline(u0, u1, zb, zs, r, n):
    ap = arch_pts(u0, u1, zs, r, n)          # (u0, zs) .. apex .. (u1, zs)
    return [(u0, zb), (u1, zb)] + list(reversed(ap))


def fpoly2(b, mat, F, pts_uz, y, nrm_y):
    """Planar polygon (any shape, holes allowed as extra loops) in the u-z plane of frame F at depth y."""
    loops = pts_uz if isinstance(pts_uz[0][0], (tuple, list)) else [pts_uz]
    for (p, q, s) in B.tess_loops(loops):
        b.fpoly(mat, F, [(p[0], y, p[1]), (q[0], y, q[1]), (s[0], y, s[1])], (0, nrm_y, 0))


def strip(b, mat, F, pts, y0, y1, toward, closed=False):
    """Faces from depth y0 to y1 along a polyline in (u, z) (reveal / intrados), facing `toward` (u, z) or,
    if toward is 'out', away from the polyline's centroid."""
    n = len(pts)
    segs = n if closed else n - 1
    cu = sum(p[0] for p in pts) / n
    cz = sum(p[1] for p in pts) / n
    for i in range(segs):
        a, c = pts[i], pts[(i + 1) % n]
        if abs(a[0] - c[0]) < 1e-7 and abs(a[1] - c[1]) < 1e-7:
            continue
        mu, mz = (a[0] + c[0]) / 2, (a[1] + c[1]) / 2
        if toward == 'out':
            nu, nz = mu - cu, mz - cz
        else:
            nu, nz = toward[0] - mu, toward[1] - mz
        b.fpoly(mat, F, [(a[0], y0, a[1]), (c[0], y0, c[1]), (c[0], y1, c[1]), (a[0], y1, a[1])], (nu, 0, nz))


def ring_face(b, mat, F, y, nrm_y, inner, outer):
    """Band between two outlines with the same number of points (open polylines), at depth y."""
    for i in range(len(inner) - 1):
        q = [inner[i], inner[i + 1], outer[i + 1], outer[i]]
        b.fpoly(mat, F, [(p[0], y, p[1]) for p in q], (0, nrm_y, 0))


def U_outline(uc, h, zb, zs, r, n):
    """Open outline of a pointed opening from the bottom of the left jamb over the arch to the bottom of the
    right jamb."""
    return [(uc - h, zb)] + arch_pts(uc - h, uc + h, zs, r, n) + [(uc + h, zb)]


def sbox(b, mat, F, x0, x1, y0, y1, z0, z1, skip='', col=None, uvrot=False):
    b.box(mat, F, x0, x1, y0, y1, z0, z1, skip=skip, uvrot=uvrot)
    if col:
        b.col(col, F, x0, x1, y0, y1, z0, z1)


def seg_obox(b, mat, p0, p1, w, h, up=(0, 0, 1)):
    """Box of cross-section w x h along the segment p0 -> p1 (visual)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.to_track_quat('X', 'Z').to_matrix()
    b.obox(mat, (p0 + p1) / 2, (d.length, w, h), rot)


def pyramid(b, mat, cx, cy, z0, z1, half, sides=4, rot=0.0, base=False):
    """Pyramid with a regular polygon base of apothem `half` (cap of pinnacles, spires)."""
    R = half / math.cos(math.pi / sides)
    pts = [Vector((cx + R * math.cos(rot + math.pi / sides + 2 * math.pi * k / sides),
                   cy + R * math.sin(rot + math.pi / sides + 2 * math.pi * k / sides), z0)) for k in range(sides)]
    apex = Vector((cx, cy, z1))
    for k in range(sides):
        a, c = pts[k], pts[(k + 1) % sides]
        mid = (a + c) / 2
        b.poly(mat, [a, c, apex], normal=Vector((mid.x - cx, mid.y - cy, half * (half / max(1e-6, z1 - z0)))))
    if base:
        b.poly(mat, list(reversed(pts)), normal=(0, 0, -1))


def prism_n(b, mat, cx, cy, z0, z1, half, sides=8, rot=0.0, top=False, bottom=False):
    R = half / math.cos(math.pi / sides)
    pts = [(cx + R * math.cos(rot + math.pi / sides + 2 * math.pi * k / sides), cy + R * math.sin(rot + math.pi / sides + 2 * math.pi * k / sides))
           for k in range(sides)]
    b.prism(mat, B.ROOT_FRAME, pts, z0, z1, top=top, bottom=bottom)
    return pts


def cross(b, x, y, z0, h, arm, t=0.09, mat=IRON, yaw=0.0):
    """Latin cross standing at (x, y, z0), height h, arm span `arm`, bar thickness t."""
    F = B.Frame((x, y, 0), yaw)
    b.box(mat, F, -t / 2, t / 2, -t / 2, t / 2, z0, z0 + h, skip='-z')
    za = z0 + h * 0.68
    b.box(mat, F, -arm / 2, -t / 2, -t / 2, t / 2, za - t / 2, za + t / 2, skip='+x')
    b.box(mat, F, t / 2, arm / 2, -t / 2, t / 2, za - t / 2, za + t / 2, skip='-x')


def ball(b, mat, x, y, z, r, segs=8):
    """Low-poly ball (two stacked frusta and caps)."""
    rings = [(z - r, 0.0), (z - r * 0.6, r * 0.8), (z, r), (z + r * 0.6, r * 0.8), (z + r, 0.0)]
    for (za, ra), (zb_, rb) in zip(rings, rings[1:]):
        for k in range(segs):
            a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
            pa = [Vector((x + ra * math.cos(a0), y + ra * math.sin(a0), za)), Vector((x + ra * math.cos(a1), y + ra * math.sin(a1), za))]
            pb = [Vector((x + rb * math.cos(a1), y + rb * math.sin(a1), zb_)), Vector((x + rb * math.cos(a0), y + rb * math.sin(a0), zb_))]
            pts = [pa[0], pa[1], pb[0], pb[1]]
            clean = []
            for p in pts:
                if not clean or (p - clean[-1]).length > 1e-6:
                    clean.append(p)
            if len(clean) > 1 and (clean[0] - clean[-1]).length < 1e-6:
                clean.pop()
            if len(clean) >= 3:
                mid = sum(clean, Vector()) / len(clean)
                b.poly(mat, clean, normal=mid - Vector((x, y, z)))


# ================================================================================================
# Walls with pointed openings
# ================================================================================================
class Wall:
    """A straight wall from p0 to p1 (outer face line, outside on the right), thickness t, with pointed
    openings. Built in parts (ranges of u and z with their own materials). Openings (dicts, wall u):
    u0, u1, zb, zs (springing), r (rise), kind: 'window' | 'door' | 'open' | 'niche' | 'louvre' | 'rect',
    plus fitting options."""

    def __init__(self, b, p0, p1, t, ops=()):
        self.b = b
        self.p0, self.p1 = Vector((p0[0], p0[1], 0)), Vector((p1[0], p1[1], 0))
        d = self.p1 - self.p0
        self.L = d.length
        self.dir = d / self.L
        self.t = t
        self.F = B.Frame(self.p0, math.atan2(d.y, d.x))
        self.F.length, self.F.t = self.L, t
        self.ops = [dict(o) for o in ops]
        for o in self.ops:
            o.setdefault('kind', 'window')
            o.setdefault('r', 0.0)
            o.setdefault('fy', 0.2)
            o.setdefault('za', o['zs'] + o['r'])

    def part(self, ua, ub, z0, z1, out=BR, inn=INN, col='brick', caps=(False, False), top=False, clip=(),
             out_from=None, in_from=None, inner=True, outer=True, holes=None):
        """holes: shell holes [(u, z, w, h)] in wall u (damaged variant only; ignored when intact)."""
        b = self.b
        pa = self.p0 + self.dir * ua
        pb = self.p0 + self.dir * ub
        ops = []
        for o in self.ops:
            if o['u1'] <= ua + 1e-6 or o['u0'] >= ub - 1e-6 or o['za'] <= z0 + 1e-6 or o['zb'] >= z1 - 1e-6:
                continue
            k = o['kind']
            fy = o['fy']
            ro = o.get('reveal_out', out if k != 'niche' else out)
            ri = o.get('reveal_in', inn or out)
            sill = o.get('sill', STN if k in ('door', 'open') and o['zb'] <= CHF + 0.01 else ri)
            ops.append(B.Opening('rect', o['u0'] - ua, o['u1'] - ua, o['zb'], o['za'], frame_y=fy, reveal_mat=ro,
                                 reveal_mat_in=ri, sill_mat=sill, reveal=fy))
        if not inn:
            inner = False
        dk = {}
        if DM is not None and holes:
            dk = dict(damage=DM, holes=[(u - ua, z, w_, h_) for (u, z, w_, h_) in holes if ua < u < ub and z0 < z < z1])
            if not dk['holes']:
                dk = {}
        B.wall(b, (pa.x, pa.y), (pb.x, pb.y), self.t, z0, z1, ops, out=out, inn=inn if inn else out, caps=caps, top=top,
               col=None if clip else col, clip=clip, out_from=out_from, in_from=in_from, inner=inner, outer=outer, **dk)
        return self

    def part_dado(self, ua, ub, z0, z1, zd, **kw):
        """Two parts split at the dado height zd: darker plaster (lamperia) below on the inner face.
        Damaged variant: a shell hole whose centre lies below zd (a low breach under a window) cannot sit in either
        part, so its stretch of wall is built as its own column: a dado-coloured part from z0 up to just above the
        hole (LOW_TOP) that takes the hole, and the upper part above it."""
        holes = kw.get('holes')
        low = sorted(h for h in (holes or []) if DM is not None and h[1] < zd and ua < h[0] < ub)
        if low:
            caps = kw.pop('caps', (False, False))
            top = kw.pop('top', False)
            inn = kw.pop('inn', INN)
            kw.pop('holes', None)
            rest = [h for h in holes if h not in low]
            klo = dict(kw)                                # lower parts keep out_from / in_from
            kup = dict(kw)
            kup.pop('out_from', None)
            kup.pop('in_from', None)
            gry = GRY if inn == INN else inn
            cols = []
            for h in low:
                hw = 0.975 * h[2] + 0.35                  # the hole, its scabbing inside and the kit's edge margin
                cols.append((h[0] - hw, h[0] + hw, h))
            cur = ua
            pieces = []
            for (a, c, h) in cols:
                if a - cur > 0.05:
                    pieces.append((cur, a, None))
                pieces.append((a, c, h))
                cur = c
            if ub - cur > 0.05:
                pieces.append((cur, ub, None))
            for k, (a, c, h) in enumerate(pieces):
                cp = (caps[0] if k == 0 else False, caps[1] if k == len(pieces) - 1 else False)
                if h is None:
                    self.part(a, c, z0, zd, inn=gry, top=False, caps=cp, **klo)
                    self.part(a, c, zd, LOW_TOP, inn=inn, top=False, caps=cp, **kup)
                else:
                    self.part(a, c, z0, LOW_TOP, inn=gry, top=False, caps=cp, holes=[h], **klo)
                    self.b.cover(self.F, h[0], self.t + 0.55, 0.0)      # firing position at the breach
            self.part(ua, ub, LOW_TOP, z1, inn=inn, top=top, caps=caps, holes=rest, **kup)
            return self
        top = kw.pop('top', False)
        inn = kw.pop('inn', INN)
        holes = kw.pop('holes', None)
        self.part(ua, ub, z0, zd, inn=GRY if inn == INN else inn, top=False, **kw)
        kw['holes'] = holes
        kw.pop('out_from', None)
        kw.pop('in_from', None)
        if kw.get('out') == INN:
            pass
        self.part(ua, ub, zd, z1, inn=inn, top=top, **kw)
        return self

    def fill_arches(self, n=6, col=True, mat_out=BR, mat_in=INN, only=None):
        """Spandrels and intrados of every pointed opening (the walls cut rectangles up to the apex)."""
        b, F, t = self.b, self.F, self.t
        for o in self.ops:
            if only and o['kind'] not in only:
                continue
            if o['r'] <= 1e-6:
                continue
            u0, u1, zs, r = o['u0'], o['u1'], o['zs'], o['r']
            uc, za = (u0 + u1) / 2, zs + r
            mo, mi = o.get('reveal_out', mat_out), o.get('reveal_in', mat_in)
            fy = o['fy']
            depth = t if o['kind'] != 'niche' else fy
            ap = arch_pts(u0, u1, zs, r, n)
            half = len(ap) // 2
            for side, pts, corner in (('l', ap[:half + 1], (u0, za)), ('r', ap[half:], (u1, za))):
                for i in range(len(pts) - 1):
                    tri = [corner, pts[i], pts[i + 1]]
                    b.fpoly(o.get('face_out', mo), F, [(p[0], 0.0, p[1]) for p in tri], (0, -1, 0))
                    if o['kind'] != 'niche' or True:
                        b.fpoly(o.get('face_in', mi), F, [(p[0], t, p[1]) for p in tri], (0, 1, 0))
            # intrados (outer part to the fitting depth, inner part beyond)
            strip(b, mo, F, ap, 0.0, min(fy, depth), (uc, zs))
            if o['kind'] != 'niche' and t - fy > 1e-4:
                strip(b, mi, F, ap, fy, t, (uc, zs))
            if col and o.get('col', True):
                for (fz0, fz1) in ((0.25, 0.55), (0.55, 1.0)):
                    w = arch_x_at(u0, u1, zs, r, zs + r * fz0)
                    xin = (u1 - u0) / 2 - w
                    if xin > 0.03:
                        b.col('brick', F, u0, u0 + xin, 0.0, t, zs + r * fz0, zs + r * fz1)
                        b.col('brick', F, u1 - xin, u1, 0.0, t, zs + r * fz0, zs + r * fz1)
        return self

    def niches(self, back=PW, inner_mat=INN):
        """Blind niches: white back panel at the niche depth, inner face closed, collider plug."""
        b, F, t = self.b, self.F, self.t
        for o in self.ops:
            if o['kind'] != 'niche':
                continue
            out = _outline(o['u0'], o['u1'], o['zb'], o['zs'], o['r'], 6)
            fpoly2(b, back, F, out, o['fy'], -1)
            fpoly2(b, o.get('face_in', inner_mat), F, out, t, 1)
            # a sloping brick sill at the bottom of the niche
            b.col('brick', F, o['u0'], o['u1'], o['fy'], t, o['zb'], o['za'])
        return self


def frame_of(p0, p1):
    d = Vector((p1[0] - p0[0], p1[1] - p0[1], 0))
    return B.Frame((p0[0], p0[1], 0), math.atan2(d.y, d.x))


# ================================================================================================
# Fittings
# ================================================================================================
def lancet(b, F, o, t, tracery=True, bars=0.55, mat_tr=PW, sill=BR, cover_z=None):
    """Two-light traceried lancet (glass in iron saddle bars) in a pointed opening of wall frame F."""
    u0, u1, zb, zs, r = o['u0'], o['u1'], o['zb'], o['zs'], o['r']
    uc, za = (u0 + u1) / 2, zs + r
    fy, tt = o['fy'], 0.1
    W = u1 - u0
    zg = zb + 0.16                                    # glass bottom (sloping sill below)
    gy = fy + tt / 2
    # battle damage: most panes blown in (the leading torn out with them), shards left in the edges
    st = None
    if DM is not None:
        st = dict(broken=DM.rng.random() < DM.p['glass'])
        st['scorch'] = st['broken'] and DM.rng.random() < DM.p['scorch']
    broken = bool(st and st['broken'])
    # glass: the whole opening shape behind the tracery
    if not broken:
        fpoly2(b, GL, F, _outline(u0, u1, zg, zs, r, 6), gy, -1)
    # sloping outer sill (brick laid on edge) from the glass down to the wall face
    b.fpoly(sill, F, [(u0, -0.06, zb - 0.02), (u1, -0.06, zb - 0.02), (u1, fy, zg), (u0, fy, zg)], (0, -1, 1.2), uvrot=True)
    b.fpoly(sill, F, [(u0 - 0.02, -0.06, zb - 0.1), (u1 + 0.02, -0.06, zb - 0.1), (u1 + 0.02, -0.06, zb - 0.02), (u0 - 0.02, -0.06, zb - 0.02)], (0, -1, 0))
    for (uu, s) in ((u0, -1), (u1, 1)):
        b.fpoly(sill, F, [(uu, -0.06, zb - 0.1), (uu, 0.0, zb - 0.1), (uu, fy, zg), (uu, -0.06, zb - 0.02)], (s, 0, 0))
    b.fpoly(sill, F, [(u0 - 0.02, -0.06, zb - 0.1), (u1 + 0.02, -0.06, zb - 0.1), (u1 + 0.02, 0.0, zb - 0.1), (u0 - 0.02, 0.0, zb - 0.1)], (0, 0, -1))
    # inner sill board
    b.box(INN, F, u0, u1, fy + tt, t, zb - 0.0, zb + 0.0001, skip='-y-z-x+x')
    lights = []
    if tracery and W > 0.9:
        m = 0.11 if W > 1.25 else 0.09
        wl = (W - m) / 2
        rs = wl * 0.95
        ztr = zs - 0.12
        # mullion
        b.box(mat_tr, F, uc - m / 2, uc + m / 2, fy, fy + tt, zg, ztr, skip='-z+z')
        la = arch_pts(u0, u0 + wl, ztr, rs, 4)
        ra = arch_pts(u1 - wl, u1, ztr, rs, 4)
        main = arch_pts(u0, u1, zs, r, 6)
        outline = [(u0, ztr)] + main + [(u1, ztr)] + list(reversed(ra))[1:] + list(reversed(la))[:-1]
        # oculus
        orad = min(0.17 * W, (za - (ztr + rs)) * 0.36)
        ozc = za - orad - 0.11 * W
        circ = [(uc + orad * math.cos(2 * math.pi * k / 8), ozc + orad * math.sin(2 * math.pi * k / 8)) for k in range(8)]
        fpoly2(b, mat_tr, F, [outline, circ], fy, -1)
        fpoly2(b, mat_tr, F, [outline, circ], fy + tt, 1)
        strip(b, mat_tr, F, la, fy, fy + tt, (u0 + wl / 2, ztr))
        strip(b, mat_tr, F, ra, fy, fy + tt, (u1 - wl / 2, ztr))
        strip(b, mat_tr, F, circ + [circ[0]], fy, fy + tt, (uc, ozc))
        lights = [(u0, u0 + wl, zg, ztr), (u1 - wl, u1, zg, ztr)]
    else:
        lights = [(u0, u1, zg, zs)]
    # saddle bars and a middle came per light (in front of the glass)
    for (a0, a1, c0, c1) in lights:
        k = max(1, int((c1 - c0) / bars))
        for i in range(1, k + 1):
            z = c0 + (c1 - c0) * i / (k + 0.5)
            b.box(IRON, F, a0, a1, gy - 0.03, gy - 0.004, z - 0.012, z + 0.012, skip='-x+x' + ('' if broken else '+y') + '+z')
        if broken:
            # the light is empty or keeps a ragged rim of glass in the rebate (no lead cames left in it)
            if DM.rng.random() < 0.55:
                B._shards(b, F, a0, a1, c0, min(c1, c0 + 2.6), gy, DM.rng)
            continue
        # lead cames: two verticals per light, a horizontal between the saddle bars (reads as leaded quarries)
        for i in range(1, k + 1):
            z = c0 + (c1 - c0) * (i - 0.5) / (k + 0.5)
            b.fpoly(IRON, F, [(a0, gy - 0.008, z - 0.007), (a1, gy - 0.008, z - 0.007), (a1, gy - 0.008, z + 0.007), (a0, gy - 0.008, z + 0.007)],
                    (0, -1, 0))
        for f in (1 / 3, 2 / 3):
            am = a0 + (a1 - a0) * f
            ztop = c1
            if not tracery:
                ztop = zs
                while ztop < zs + r - 0.05 and arch_x_at(u0, u1, zs, r, ztop + 0.05) > abs(am - uc) + 0.03:
                    ztop += 0.05
            b.fpoly(IRON, F, [(am - 0.008, gy - 0.012, c0), (am + 0.008, gy - 0.012, c0), (am + 0.008, gy - 0.012, ztop),
                              (am - 0.008, gy - 0.012, ztop)], (0, -1, 0))
    if not broken:
        b.col('glass', F, u0, u1, fy, fy + tt, zb, za)
    elif st['scorch']:
        # soot from the fire inside, licking up over the arch (the window opening left clear)
        ztop = min(za + 0.9 + 0.6 * DM.rng.random(), o.get('soot_top', 1e9))
        if ztop > za + 0.12:
            B._soot(b, F, u0 - 0.28, u1 + 0.28, zs - 1.1, ztop, -0.009, DM.rng, notch=(u0 - 0.02, u1 + 0.02, za + 0.02))
    if cover_z is not None:
        b.cover(F, uc, t + 0.55, cover_z)


def louvres(b, F, o, t, step=0.24):
    """Belfry louvres: sloping boards across the opening (both faces drawn), one collider."""
    u0, u1, zb, zs, r = o['u0'], o['u1'], o['zb'], o['zs'], o['r']
    uc = (u0 + u1) / 2
    ym = t / 2
    z = zb + 0.12
    while z < zs + r - 0.18:
        hw = arch_x_at(u0, u1, zs, r, z + 0.12) - 0.01
        if hw < 0.08:
            break
        a0, a1 = uc - hw, uc + hw
        q = [(a0, ym - 0.16, z), (a1, ym - 0.16, z), (a1, ym + 0.12, z + 0.17), (a0, ym + 0.12, z + 0.17)]
        b.fpoly(PLANK, F, q, (0, -0.6, 1))
        b.fpoly(PLANK, F, q, (0, 0.6, -1))
        z += step
    # frame posts at the jambs
    b.box(PLANK, F, u0, u0 + 0.06, ym - 0.17, ym + 0.13, zb, zs, skip='-x')
    b.box(PLANK, F, u1 - 0.06, u1, ym - 0.17, ym + 0.13, zb, zs, skip='+x')
    b.col('wood', F, u0, u1, ym - 0.16, ym + 0.12, zb, zs + r)


def tympanum(b, F, o, glazed=True):
    """Fills the pointed head of a door opening above the door frame: glazing with iron tracery bars or
    boards."""
    u0, u1, zs, r = o['u0'], o['u1'], o['zs'], o['r']
    uc = (u0 + u1) / 2
    y = o['fy'] + 0.05
    ap = arch_pts(u0, u1, zs, r, 6)
    if glazed:
        # fanlight: glass behind a sunburst of iron glazing bars radiating from a small half-round boss
        fpoly2(b, GL, F, ap, y, -1)
        h = (u1 - u0) / 2
        rb = 0.22
        boss = [(uc + rb * math.cos(math.pi * k / 6), zs + rb * math.sin(math.pi * k / 6)) for k in range(7)]
        fpoly2(b, WOOD, F, boss, y - 0.035, -1)
        for k in range(1, 6):
            a = math.pi * k / 6
            ca, sa = math.cos(a), math.sin(a)
            # reach of the ray to the arch outline (sampled)
            L = rb
            while L < h + r:
                px, pz = ca * (L + 0.05), sa * (L + 0.05)
                if abs(px) >= arch_x_at(u0, u1, zs, r, zs + pz) - 0.02:
                    break
                L += 0.05
            if k == 3:
                b.box(IRON, F, uc - 0.015, uc + 0.015, y - 0.035, y - 0.005, zs + rb, zs + L, skip='-z+z+y')
                continue
            p0 = F.p(uc + ca * rb, y - 0.02, zs + sa * rb)
            p1 = F.p(uc + ca * L, y - 0.02, zs + sa * L)
            seg_obox(b, IRON, p0, p1, 0.035, 0.03)
        b.box(WOOD, F, u0, u1, y - 0.04, y + 0.02, zs - 0.02, zs + 0.03, skip='-x+x')
    else:
        fpoly2(b, WOOD, F, ap, y - 0.03, -1)
    b.col('glass' if glazed else 'wood', F, u0, u1, y - 0.05, y + 0.05, zs, zs + r)


def buttress(b, F, u, w, stages, z0=PL_BOT, back=0.0, cap=TIN, plinth=True, slope=0.9, mat=BR):
    """Stepped buttress against a wall (frame F, outside -y) centred at u: stages [(z_top, depth)], each
    offset finished with a sloping weathering; the last slopes back into the wall."""
    x0, x1 = u - w / 2, u + w / 2
    zb = z0
    if plinth:
        d0 = stages[0][1] + PL_PR
        b.box(STN, F, x0 - PL_PR, x1 + PL_PR, -d0, back, z0, PL_TOP, skip='+y-z')
        b.col('concrete', F, x0 - PL_PR, x1 + PL_PR, -d0, back, z0, PL_TOP)
        zb = PL_TOP
    for i, (zt, dep) in enumerate(stages):
        nxt = stages[i + 1][1] if i + 1 < len(stages) else 0.0
        b.box(mat, F, x0, x1, -dep, back, zb, zt, skip='+y-z+z')
        b.col('brick', F, x0, x1, -dep, back, zb if i else z0, zt)
        # weathering: slope from the front edge up to the next stage's face
        zt2 = zt + (dep - nxt) * slope
        b.fpoly(cap, F, [(x0 - 0.02, -dep - 0.03, zt - 0.02), (x1 + 0.02, -dep - 0.03, zt - 0.02), (x1 + 0.02, -nxt, zt2), (x0 - 0.02, -nxt, zt2)],
                (0, -1, 1))
        b.fpoly(mat, F, [(x0, -dep, zt), (x0, -nxt, zt2), (x0, -nxt, zt)], (-1, 0, 0))
        b.fpoly(mat, F, [(x1, -dep, zt), (x1, -nxt, zt), (x1, -nxt, zt2)], (1, 0, 0))
        b.fpoly(cap, F, [(x0 - 0.02, -dep - 0.03, zt - 0.02), (x1 + 0.02, -dep - 0.03, zt - 0.02), (x1 + 0.02, -dep - 0.03, zt - 0.06), (x0 - 0.02, -dep - 0.03, zt - 0.06)], (0, -1, 0))
        if nxt > 0:
            b.col('brick', F, x0, x1, -nxt, back, zt, zt2)
        zb = zt


def pinnacle(b, x, y, z0, zsh, ztop, s, mat=BR, cap=BR, rot=0.0, finial=True):
    """Square pinnacle (fiala): shaft s x s from z0 to zsh, pyramid cap to ztop, small finial."""
    F = B.Frame((x, y, 0), rot)
    b.box(mat, F, -s / 2, s / 2, -s / 2, s / 2, z0, zsh, skip='-z+z')
    b.box(mat, F, -s / 2 - 0.04, s / 2 + 0.04, -s / 2 - 0.04, s / 2 + 0.04, zsh, zsh + 0.08, skip='')
    pyramid(b, cap, x, y, zsh + 0.08, ztop, s / 2 + 0.02, sides=4, rot=rot)
    if finial:
        b.box(cap, F, -0.035, 0.035, -0.035, 0.035, ztop - 0.15, ztop + 0.22, skip='-z')
    b.col('brick', F, -s / 2, s / 2, -s / 2, s / 2, z0, zsh)


def stairs_flight(b, F, x0, width, y0, n, rise, going, z0, open_side='+x', soffit=0.22, tread=BOARDS, side=WOOD,
                  under=INN, rail=WOOD):
    """Straight flight in frame F rising toward +y that is NOT closed underneath: treads, risers, an inclined
    soffit `soffit` below the nosings and a stringer on the open side; colliders per step reach down to the
    soffit only (headroom under the flight stays free)."""
    x1 = x0 + width
    for k in range(1, n):
        ya, yb = y0 + (k - 1) * going, y0 + k * going
        za, zt = z0 + (k - 1) * rise, z0 + k * rise
        b.fpoly(tread, F, [(x0, ya, za), (x1, ya, za), (x1, ya, zt - 0.03), (x0, ya, zt - 0.03)], (0, -1, 0))
        b.box(tread, F, x0, x1 + 0.02, ya - 0.025, yb, zt - 0.035, zt, skip='-x+y-z')
        b.col('wood', F, x0, x1, ya, yb, zt - rise - soffit + 0.05, zt)
    ya = y0 + (n - 1) * going
    b.fpoly(tread, F, [(x0, ya, z0 + (n - 1) * rise), (x1, ya, z0 + (n - 1) * rise), (x1, ya, z0 + n * rise), (x0, ya, z0 + n * rise)], (0, -1, 0))
    # soffit and stringer
    za0, za1 = z0 - soffit, z0 + (n - 1) * rise - soffit
    b.fpoly(under, F, [(x0, y0, za0), (x1, y0, za0), (x1, ya, za1), (x0, ya, za1)], (0, going, -rise))
    b.fpoly(under, F, [(x0, y0, za0), (x1, y0, za0), (x1, y0, z0), (x0, y0, z0)], (0, -1, 0))
    xo = x1 if open_side == '+x' else x0
    sg = 1 if open_side == '+x' else -1
    b.fpoly(side, F, [(xo, y0, za0), (xo, ya, za1), (xo, ya, z0 + n * rise), (xo, y0, z0 + rise)], (sg, 0, 0))
    # handrail with balusters
    hr = 0.92
    xr = xo - sg * 0.03
    p_s = F.p(xr, y0 + going * 0.5, z0 + rise + hr)
    p_e = F.p(xr, y0 + (n - 1.5) * going, z0 + (n - 1) * rise + hr)
    seg_obox(b, rail, p_s, p_e, 0.055, 0.07)
    for k in range(1, n, 2):
        yc = y0 + (k - 0.5) * going
        zt = z0 + k * rise
        zr = z0 + rise + hr + (yc - (y0 + going * 0.5)) * rise / going
        b.box(rail, F, xr - 0.016, xr + 0.016, yc - 0.016, yc + 0.016, zt, zr - 0.03, skip='-z+z')
    for k in range(1, n):
        ya_, yb_ = y0 + (k - 1) * going, y0 + k * going
        zt = z0 + k * rise
        b.col('wood', F, min(xr, xo) - 0.03, max(xr, xo), ya_, yb_, zt, zt + 0.95)


# ================================================================================================
# Roofs
# ================================================================================================
def roof_slab(b, top, vt, flags, mat=TILE, under=PLANK, fascia=PAINT, dmg=False):
    """Roof facet: top polygon (world points), boarded underside vt below, fascia on flagged edges.
    dmg: in the damaged variant the kit tears shell holes in it (first edge = the eave)."""
    top = [Vector(p) for p in top]
    if dmg and DM is not None and B._damaged_slope(b, top, vt, flags, DM, mat, under, fascia):
        return
    n = B._newell(top)
    b.poly(mat, top, normal=n if n.z > 0 else -n)
    bot = [p - Vector((0, 0, vt)) for p in top]
    if under:
        nb = B._newell(bot)
        b.poly(under, bot, normal=nb if nb.z < 0 else -nb)
    cen = sum(top, Vector()) / len(top)
    for k, fl in enumerate(flags):
        if not fl:
            continue
        a, c = top[k], top[(k + 1) % len(top)]
        mid = (a + c) / 2
        b.poly(fascia, [a, c, c - Vector((0, 0, vt)), a - Vector((0, 0, vt))], normal=Vector((mid.x - cen.x, mid.y - cen.y, 0)))


def ridge_tiles(b, p0, p1, mat=TILE, r=0.13, segs=6):
    b.cyl(mat, p0, p1, r, segs=segs, arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))


def gutter_run(b, pts, z, out_dirs, gr=0.075):
    """Half-round gutter along a polyline of eave points (2D), offset outward by gr."""
    for i in range(len(pts) - 1):
        a, c = Vector((pts[i][0], pts[i][1], z)), Vector((pts[i + 1][0], pts[i + 1][1], z))
        o = Vector((out_dirs[i][0], out_dirs[i][1], 0)) * gr
        if DM is not None:
            B._gutter_damaged(b, DM, TIN, a + o, c + o, gr)
            continue
        b.cyl(TIN, a + o, c + o, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
        b.cyl(TIN, a + o, c + o, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)


def downpipe(b, x_e, y_e, x_w, y_w, z_g, z_top_wall, brackets=(1.4, 4.2, 7.0)):
    """Downpipe from the gutter at (x_e, y_e) to the wall at (x_w, y_w) and down to a shoe."""
    zp = z_top_wall - 0.6
    b.cyl(TIN, (x_e, y_e, z_g - 0.03), (x_e, y_e, zp + 0.3), 0.05, segs=6, caps=(False, False))
    b.cyl(TIN, (x_e, y_e, zp + 0.3), (x_w, y_w, zp), 0.05, segs=6, caps=(False, False))
    b.cyl(TIN, (x_w, y_w, zp), (x_w, y_w, 0.3), 0.05, segs=6, caps=(False, False))
    dx, dy = x_w - x_e, y_w - y_e
    L = math.hypot(dx, dy) or 1
    b.cyl(TIN, (x_w, y_w, 0.3), (x_w - dx / L * 0.25, y_w - dy / L * 0.25, 0.08), 0.05, segs=6, caps=(False, True))
    for zz in brackets:
        if zz < zp - 0.3:
            b.cyl(IRON, (x_w, y_w, zz), (x_w + dx / L * 0.12, y_w + dy / L * 0.12, zz), 0.012, segs=4, caps=(False, False))


def gable_clip(xc, zr, tp, u_of_x_sign):
    """Clip planes (a, b, c) in wall (u, z) keeping z <= zr - |x - xc| * tp for a wall whose u maps to x by
    x = x0 + s * u (u_of_x_sign = (x0, s))."""
    x0, s = u_of_x_sign
    # z + tp * |x0 + s u - xc| <= zr  ->  two planes
    return [(tp * s, 1.0, zr - tp * (x0 - xc)), (-tp * s, 1.0, zr + tp * (x0 - xc))]


# ================================================================================================
# Building
# ================================================================================================
def damage_spec():
    """Battle damage of the _damaged variant (September 1939: the tower was taken for an artillery observation
    post and shelled): spire shot off, shell holes in the tower and nave walls, the roofs holed with fallen
    tiles and exposed rafters, most windows blown in, soot over some of them, gutters torn, rubble and the
    top of the spire on the ground. No collapsed corner: the church stays enterable everywhere."""
    return B.Damage('medium', seed=19, roof=0.6, roof_size=1.7, glass=0.8, scorch=0.35, gutters=0.6, rubble=0,
                    collapse=False, detail=0.9)


def build(damaged=False):
    global DM
    DM = damage_spec() if damaged else None
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=31)
    walls = {}
    nave(b, walls)
    tower(b, walls)
    chancel(b, walls)
    sacristy(b, walls)
    roofs(b)
    interior(b)
    if DM is not None:
        debris(b)
        DM.finish(b)
    return b


def debris(b):
    """Ground debris of the damaged variant, inside the intact church's plan bounds (so maps can swap the two):
    the top of the spire with ball and bent cross beside the tower, rubble at the tower foot and along the
    south wall, brick and plaster under the holes inside."""
    rng = B._rng(1939)
    # rubble at the north foot of the tower (masonry from the belfry and the pinnacle), the spire tip on it
    B.heap(b, -4.75, -19.3, 1.15, 0.9, 0.55, rng, yaw=0.5, wall=BR, chunks=22, timber=2, tiles=0)
    fallen_spire_tip(b, (-4.6, -19.45, 0.42), (-6.75, -16.55, 0.16), rng)
    B.scatter(b, -6.6, -18.6, 0.9, 0.7, rng, yaw=0.9, n=12, kinds=('tile', 'batten'), mat_tile=TIN)
    # rubble heap against the south wall below the holes (clear of the side door and its steps)
    for (y, rx) in ((-2.7, 0.95), (4.3, 0.75)):
        B.heap(b, NX + 0.12, y, rx, 0.62, 0.42, rng, yaw=-math.pi / 2, half=True, wall=BR, chunks=16, timber=0, tiles=2)
    # inside, under the organ gallery: rubble blown in through the west wall (low cover, clear of the doorways)
    for x in (-NX + 1.55, -NX + 10.3):
        B.heap(b, x, NIW + 0.05, 0.85, 0.6, 0.38, rng, yaw=0.0, half=True, z0=0.0, skirt=-0.01, wall=BR, chunks=12, timber=0,
               tiles=0, inside=True)
    # inside: brick and plaster under the nave holes, in the side aisles (no colliders: the aisles stay open)
    for (x, y) in ((NIX - 0.4, NW + 11.6), (NIX - 0.4, NW + 19.3), (-NIX + 0.4, NE - 14.4)):
        B.scatter(b, x, y, 0.35, 0.9, rng, yaw=0.0, z0=0.0, n=9, kinds=('brick', 'brick', 'plaster'), skirt=-0.01)


def fallen_spire_tip(b, p0, p1, rng):
    """The top of the spire lying on the ground: an octagonal sheet-metal cone from its torn end p0 (radius r0)
    to the tip p1, a charred mast stub sticking out of the torn end, the ball at the tip and the bent cross."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    d.normalize()
    side = d.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(d).normalized()
    r0 = SPIRE_A * L / (SPIRE_Z - (TZ + 0.25)) * 1.25
    ring0, ring1 = [], []
    for k in range(8):
        a = 2 * math.pi * (k + 0.5) / 8
        dent = 0.78 if k in (5, 6) else 1.0           # flattened where it hit the ground
        off = side * math.cos(a) + up * math.sin(a) * dent
        ring0.append(p0 + off * r0 + d * (rng.random() - 0.5) * 0.35)
        ring1.append(p0 + d * (L * 0.55) + off * r0 * 0.45)
    for k in range(8):
        a0, a1 = ring0[k], ring0[(k + 1) % 8]
        c0, c1 = ring1[k], ring1[(k + 1) % 8]
        mid = (a0 + a1) / 2 - p0
        n_ = mid - d * mid.dot(d)
        b.poly(IRON, [a0, a1, c1, c0], normal=n_)
        b.poly(PLANK, [a0, a1, c1, c0], normal=-n_)
        b.poly(IRON, [c0, c1, p1], normal=n_)
    # charred mast stub out of the torn end
    B.timber_piece(b, p0 + d * 1.2, p0 - d * 0.55 + up * 0.08, 0.16, 0.16, rng)
    # ball at the tip, the cross beyond it, bent over and lying on the ground
    ball(b, IRON, p1.x + d.x * 0.15, p1.y + d.y * 0.15, 0.2, 0.2)
    q0 = Vector((p1.x + d.x * 0.3, p1.y + d.y * 0.3, 0.06))
    dc = (d + side * 0.45)
    dc.z = 0.0
    dc.normalize()
    q1 = q0 + dc * 1.45
    seg_obox(b, IRON, q0, q1, 0.1, 0.1)
    qa = q0 + dc * 1.0
    sc = Vector((-dc.y, dc.x, 0.0))
    seg_obox(b, IRON, qa - sc * 0.42 + Vector((0, 0, 0.0)), qa + sc * 0.42 + Vector((0, 0, 0.0)), 0.1, 0.1)
    # collider along the cone (low cover)
    mid = p0 + (p1 - p0) * 0.4
    yaw = math.atan2(d.y, d.x)
    b.col('steel', B.Frame((mid.x, mid.y, 0.0), yaw), -L * 0.4, L * 0.4, -r0 * 0.8, r0 * 0.8, 0.0, p0.z + r0 * 0.7)


# ---- nave --------------------------------------------------------------------------------------
def nave_side_ops(side):
    """Openings of a nave side wall, u from the west end (south wall) or the east end (north wall)."""
    def u_of(y):
        return (y - NW) if side == 'S' else (NE - y)
    ops = []
    for k, yc in enumerate(WIN_Y):
        uc = u_of(yc)
        if k == 0:
            ops.append(dict(kind='window', u0=uc - 0.75, u1=uc + 0.75, zb=4.65, zs=6.45, r=0.8, fy=0.22, soot_top=ZN - 0.76))
            if side == 'S':
                ops.append(dict(kind='door', u0=uc - 0.75, u1=uc + 0.75, zb=0.0, zs=2.45, r=0.9, fy=0.12))
            else:
                ops.append(dict(kind='window', u0=uc - 0.5, u1=uc + 0.5, zb=1.3, zs=2.45, r=0.7, fy=0.22, low=True, soot_top=4.4))
        else:
            ops.append(dict(kind='window', u0=uc - 0.75, u1=uc + 0.75, zb=2.4, zs=5.9, r=1.35, fy=0.22, soot_top=ZN - 0.76))
    return ops


def nave(b, walls):
    wt = RN['wall_top']
    # --- side walls -------------------------------------------------------------------------------
    for side, p0, p1 in (('S', (NX, NW), (NX, NE)), ('N', (-NX, NE), (-NX, NW))):
        w = Wall(b, p0, p1, NT, nave_side_ops(side))
        w.part_dado(0, w.L, PL_BOT, wt, DADO, out=BR, inn=INN, caps=(True, True), top=True, out_from=PL_TOP, in_from=0.0,
                    holes=HOLES.get('nave_' + side))
        w.fill_arches()
        walls['nave_' + side] = w
        for o in w.ops:
            if o['kind'] == 'window':
                lancet(b, w.F, o, NT, tracery=not o.get('low'), cover_z=0.0 if o.get('low') else None)
        plinth(b, w, [o for o in w.ops if o['kind'] == 'door'])
        # sill course under the tall windows, white frieze and corbelled cornice
        path = [p0, p1]
        # (interrupted at the side portal and the low window under the gallery)
        cuts = sorted((o['u0'] - (0.45 if o['kind'] == 'door' else 0.1), o['u1'] + (0.45 if o['kind'] == 'door' else 0.1))
                      for o in w.ops if o['kind'] == 'door' or o.get('low'))
        ua = 0.0
        for (c0, c1) in cuts + [(w.L, w.L)]:
            if c0 - ua > 0.1:
                pa, pb = w.p0 + w.dir * ua, w.p0 + w.dir * c0
                B.sweep(b, BR, [(pa.x, pa.y), (pb.x, pb.y)], 2.15, [(0.0, 0.0), (0.07, 0.0), (0.07, 0.07), (0.0, 0.15)])
            ua = c1
        frieze(b, w, ZN - 0.75, ZN - 0.32)
        B.sweep(b, BR, path, ZN - 0.32, CORBEL)
        # buttresses between the bays
        for yb in BAYS[1:-1]:
            u = (yb - NW) if side == 'S' else (NE - yb)
            buttress(b, w.F, u, 0.8, [(2.15, 0.95), (5.0, 0.7), (6.9, 0.42)])
    # side door portal (south, west bay) with steps
    ws = walls['nave_S']
    d = [o for o in ws.ops if o['kind'] == 'door'][0]
    portal(b, ws, d, orders=[(0.87, 0.14)], block=(1.18, 0.3), block_top=3.55, apex=4.45, steps_n=3, steps_half=1.3, finial_cross=False)
    door_in(b, ws, d, leaves=2, opens=(96, 92), glazed=False, marker_u=(d['u0'] + d['u1']) / 2)
    # --- west wall (beside and behind the tower) ---------------------------------------------------
    wops = [
        dict(kind='window', u0=1.0, u1=2.05, zb=4.35, zs=6.45, r=0.8, fy=0.22),       # x -5.0 .. -3.95
        dict(kind='window', u0=9.95, u1=11.0, zb=4.35, zs=6.45, r=0.8, fy=0.22),
        dict(kind='open', u0=6.0 - 0.9, u1=6.0 + 0.9, zb=0.0, zs=1.5, r=1.0, fy=0.375,
             reveal_out=INN, reveal_in=INN),                                           # tower -> nave
        dict(kind='open', u0=6.0 + 0.97, u1=6.0 + 2.03, zb=GAL_Z, zs=5.35, r=0.55, fy=0.375,
             reveal_out=INN, reveal_in=INN, sill=BOARDS),                              # landing -> gallery
    ]
    ww = Wall(b, (-NX, NW), (NX, NW), NT, wops)
    ww.part_dado(0, NX - TXI, PL_BOT, ZN, DADO, out=BR, inn=INN, caps=(True, False), out_from=PL_TOP, in_from=0.0, holes=HOLES['nave_W'])
    ww.part(NX - TXI, NX + TXI, PL_BOT, DADO, out=GRY, inn=GRY, in_from=0.0, out_from=0.0)
    ww.part(NX - TXI, NX + TXI, DADO, ZN, out=INN, inn=INN)
    ww.part_dado(NX + TXI, 2 * NX, PL_BOT, ZN, DADO, out=BR, inn=INN, caps=(False, True), out_from=PL_TOP, in_from=0.0, holes=HOLES['nave_W'])
    ww.fill_arches()
    for o in ww.ops:
        if o['kind'] == 'window':
            lancet(b, ww.F, o, NT, tracery=False, bars=0.4)
    walls['nave_W'] = ww
    zr = RN['ridge'] + PAR
    for (ua, ub) in ((0.0, NX - TX), (NX + TX, 2 * NX)):
        x0 = -NX + ua
        clip = gable_clip(0.0, zr, TP, (x0, 1.0))
        gw = Wall(b, (x0, NW), (-NX + ub, NW), NT, [])
        gw.part(0, ub - ua, ZN, NVS + NVR, out=BR, inn=INN, clip=clip, top=True, caps=(False, False))
        gw.part(0, ub - ua, NVS + NVR, RN['ridge'] + PAR + 0.1, out=BR, inn=BR, clip=clip, top=True, caps=(False, False))
        gable_cols(b, x0, -NX + ub, NW, NW + NT, ZN, zr)
        coping(b, [(x0, NW), (-NX + ub, NW)], NT, zr, TP)
    for s_ in (-1, 1):
        parapet_back(b, s_ * NX, s_ * TX, NW + NT + 0.004, 1)
        parapet_back(b, s_ * NX, 0.0, NE - NT - 0.004, -1)
    plinth(b, Wall(b, (-NX, NW), (-TX, NW), NT), [], ext=PL_PR)
    plinth(b, Wall(b, (TX, NW), (NX, NW), NT), [], ext=PL_PR)
    # --- east wall (chancel arch) ------------------------------------------------------------------
    arch = dict(kind='open', u0=NX - 2.8, u1=NX + 2.8, zb=0.0, zs=5.4, r=2.9, fy=0.375, reveal_out=INN, reveal_in=INN)
    eops = [arch]
    # blind niches in the east gable above the chancel roof
    zgr = RN['ridge'] + PAR
    for (dx, zb_, zs_, r_) in ((0.0, 12.8, 14.4, 0.6), (-1.25, 12.4, 13.6, 0.5), (1.25, 12.4, 13.6, 0.5)):
        eops.append(dict(kind='niche', u0=NX + dx - 0.42, u1=NX + dx + 0.42, zb=zb_, zs=zs_, r=r_, fy=0.09, face_in=BR, reveal_in=BR))
    for (dx, zb_, zs_, r_) in ((-2.5, 10.6, 11.6, 0.45), (2.5, 10.6, 11.6, 0.45)):
        eops.append(dict(kind='niche', u0=NX + dx - 0.35, u1=NX + dx + 0.35, zb=zb_, zs=zs_, r=r_, fy=0.09, face_in=BR, reveal_in=BR))
    we = Wall(b, (NX, NE), (-NX, NE), NT, eops)
    we.part_dado(0, NX - CX, PL_BOT, ZN, DADO, out=BR, inn=INN, caps=(True, False), out_from=PL_TOP, in_from=0.0, holes=HOLES['nave_E'])
    we.part(NX - CX, NX + CX, PL_BOT, DADO, out=GRY, inn=GRY, in_from=0.0, out_from=CHF)
    we.part(NX - CX, NX + CX, DADO, ZN, out=INN, inn=INN)
    we.part_dado(NX + CX, 2 * NX, PL_BOT, ZN, DADO, out=BR, inn=INN, caps=(False, True), out_from=PL_TOP, in_from=0.0)
    vac = CVS + CVR
    we.part(0, NX - CX, ZN, vac, out=BR, inn=INN)
    we.part(NX - CX, NX + CX, ZN, vac, out=INN, inn=INN)
    we.part(NX + CX, 2 * NX, ZN, vac, out=BR, inn=INN)
    clip = gable_clip(0.0, zgr, TP, (NX, -1.0))
    we.part(0, 2 * NX, vac, NVS + NVR, out=BR, inn=INN, clip=clip, top=True)
    we.part(0, 2 * NX, NVS + NVR, zgr + 0.1, out=BR, inn=BR, clip=clip, top=True)
    we.fill_arches()
    we.niches()
    gable_cols(b, -NX, NX, NE - NT, NE, vac, zgr)
    coping(b, [(NX, NE), (-NX, NE)], NT, zgr, TP, sign=-1)
    walls['nave_E'] = we
    pw = Wall(b, (NX, NE), (CX, NE), NT, [])
    plinth(b, pw, [])
    pw = Wall(b, (-CX, NE), (-NX, NE), NT, [])
    plinth(b, pw, [])
    # cross on the east gable apex
    pinnacle(b, 0.0, NE - NT / 2, zgr - 0.25, zgr + 0.5, zgr + 1.2, 0.5, cap=BR)
    cross(b, 0.0, NE - NT / 2, zgr + 1.3, 1.3, 0.7, t=0.08)
    # diagonal corner buttresses with pinnacles
    for (cx, cy) in ((NX, NW), (-NX, NW), (NX, NE), (-NX, NE)):
        ox, oy = (1 if cx > 0 else -1), (1 if cy > 0 else -1)
        yaw = math.atan2(-oy, -ox) - math.pi / 2       # local -y points outward along the diagonal
        Fc = B.Frame((cx, cy, 0), yaw)
        buttress(b, Fc, 0.0, 0.85, [(2.75, 1.15), (5.4, 0.9), (ZN - 0.5, 0.62)], back=0.45, slope=0.0)
        # pinnacle rising above the eaves on the buttress top
        pc = Fc.p(0.0, -0.3, 0)
        pinnacle(b, pc.x, pc.y, ZN - 0.5, ZN + 1.55, ZN + 2.9, 0.62, rot=yaw)


CORBEL = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.075), (0.12, 0.075), (0.12, 0.15), (0.19, 0.15), (0.19, 0.24),
          (0.26, 0.24), (0.26, 0.32), (0.0, 0.32)]


def frieze(b, w, z0, z1):
    """White frieze band under the cornice with brick corbels (arcaded frieze, simplified)."""
    F = w.F
    frieze_band(b, F, w.L, z0, z1)


def frieze_band(b, F, L, z0, z1, pitch=0.7):
    """Arcaded corbel frieze (fryz arkadkowy): white plaster band, small brick corbels and pointed brick
    arches between them (the white shows as a row of little pointed arcades)."""
    b.box(PW, F, 0.0, L, -0.015, 0.0, z0, z1, skip='+y-x+x')
    k = max(1, int(L / pitch))
    cw = 0.12
    zs = z1 - 0.2
    za = z1 - 0.05
    us = [(i + 0.5) * L / k for i in range(k)]
    for u in us:
        b.box(BR, F, u - cw / 2, u + cw / 2, -0.08, -0.015, zs - 0.06, z1, skip='+y+z-x+x')
    edges = [0.0] + us + [L]
    for i in range(len(edges) - 1):
        ua, ub = edges[i], edges[i + 1]
        if ub - ua < 0.08:
            continue
        um = (ua + ub) / 2
        y = -0.017
        ql = (ua + (ub - ua) * 0.1, zs + (za - zs) * 0.6)
        qr = (ub - (ub - ua) * 0.1, zs + (za - zs) * 0.6)
        for tri in (((ua, zs), ql, (ua, z1)), (ql, (um, za), (ua, z1)), ((um, za), qr, (ub, z1)), (qr, (ub, zs), (ub, z1)),
                    ((ua, z1), (um, za), (ub, z1))):
            b.fpoly(BR, F, [(p[0], y, p[1]) for p in tri], (0, -1, 0))


def plinth(b, w, doors, top=PL_TOP, ext=PL_PR):
    """Granite plinth band in front of a wall (offset outward), cut at doors."""
    F = w.F
    q0 = F.p(-ext, -PL_PR, 0)
    q1 = F.p(w.L + ext, -PL_PR, 0)
    pops = [B.Opening('door', d['u0'] + ext, d['u1'] + ext, d['zb'], top + 0.01, reveal_mat=STN, sill_mat=STN) for d in doors]
    B.wall(b, (q0.x, q0.y), (q1.x, q1.y), PL_PR, PL_BOT, top, pops, out=STN, inn=STN, caps=(True, True), col='concrete', inner=False)
    # chamfered weathering on top (interrupted at doors)
    cuts = sorted((d['u0'], d['u1']) for d in doors)
    u = -ext
    for (c0, c1) in cuts + [(w.L + ext, w.L + ext)]:
        if c0 - u > 0.01:
            b.fpoly(STN, F, [(u, -PL_PR - 0.001, top), (c0, -PL_PR - 0.001, top), (c0, 0.0, top + 0.06), (u, 0.0, top + 0.06)], (0, -1, 1))
        u = c1


def parapet_back(b, xa, xb, y, ny):
    """Brick face on the roof side of a parapet gable, from the roof surface up to the parapet top (the gable
    wall's inner plaster face would otherwise show above the roof)."""
    zr = RN['ridge']
    za, zb_ = zr - abs(xa) * TP - 0.05, zr - abs(xb) * TP - 0.05
    b.poly(BR, [Vector((xa, y, za)), Vector((xb, y, zb_)), Vector((xb, y, zb_ + PAR + 0.12)), Vector((xa, y, za + PAR + 0.12))],
           normal=(0, ny, 0))


def gable_cols(b, x0, x1, y0, y1, z0, zr):
    """Stepped colliders under a gable's sloping parapet (zr = apex at x = 0)."""
    z = z0
    while z < zr - 0.3:
        zt = min(zr - 0.3, z + 0.7)
        xm = (zr - zt) / TP
        a, c = max(x0, -xm), min(x1, xm)
        if c - a > 0.1:
            b.col('brick', B.ROOT_FRAME, a, c, y0, y1, z, zt)
        z = zt


def coping(b, ends, t, zr, tp, sign=1):
    """Dark brick coping projecting over both faces of a gable's sloping top (both slopes, over the
    wall from ends[0] to ends[1] at y, the apex at x = 0)."""
    (xa, y), (xb, _) = ends
    yy0, yy1 = (y - 0.06, y + t + 0.06) if sign > 0 else (y - t - 0.06, y + 0.06)
    for (x0, x1) in ((min(xa, xb), max(xa, xb)),):
        for s in (-1, 1):
            # slope from x = s * edge to 0 clipped to the wall's x range
            xs = [x for x in (x0, x1)]
            lo, hi = (0.0, x1) if s > 0 else (x0, 0.0)
            lo, hi = max(lo, x0), min(hi, x1)
            if hi - lo < 0.05:
                continue
            za, zc = zr - abs(lo) * tp, zr - abs(hi) * tp
            pa, pc = Vector((lo, (yy0 + yy1) / 2, za + 0.06)), Vector((hi, (yy0 + yy1) / 2, zc + 0.06))
            d = pc - pa
            rot = d.to_track_quat('X', 'Z').to_matrix()
            b.obox(BD, (pa + pc) / 2, (d.length, yy1 - yy0, 0.12), rot)


def door_in(b, w, o, leaves=2, opens=(92, 92), glazed=True, marker_u=None, frame=WOOD):
    """Door leaves under the springing of a pointed doorway, its tympanum, the DOOR_ marker."""
    zt = o['zs'] - 0.09
    B.door(b, w.F, o['u0'], o['u1'], o['zb'], zt, w.t, leaves=leaves, opens=opens, fy=o['fy'], fd=0.12, frame=frame,
           leaf=WOOD, panels=(2, [1.0, 1.0, 1.6]) if leaves == 2 else (2, [1.0, 1.6]), leaf_col=True, marker=False)
    tympanum(b, w.F, o, glazed=glazed)
    if marker_u is not None:
        b.door_marker(w.F, marker_u, w.t / 2, o['zb'])


def portal(b, w, o, orders, block, block_top, apex, steps_n=3, steps_half=1.3, step_rise=0.17, step_going=0.33, finial_cross=True):
    """Portal of a pointed doorway: stepped orders (concentric arches) in a brick block projecting from the
    wall, crowned by a gablet (wimperg) with a finial and flanking pinnacles; stone porch floor; steps."""
    F, t = w.F, w.t
    uc = (o['u0'] + o['u1']) / 2
    h0, zs, r0 = (o['u1'] - o['u0']) / 2, o['zs'], o['r']
    bh, bd = block
    n = 6
    # rise of the orders: keep the arch shape (same proportion of rise to half span)
    prev = (h0, r0, 0.0)
    y = 0.0
    for (hk, dk) in orders:
        rk = r0 * hk / h0
        yk = -dk
        inner = U_outline(uc, prev[0], 0.0, zs, prev[1], n)
        outer = U_outline(uc, hk, 0.0, zs, rk, n)
        if y < 0.0:      # step face at depth y between previous order and this one
            ring_face(b, BR, F, y, -1, [(p[0], max(p[1], PL_TOP if abs(p[0] - uc) > prev[0] - 1e-6 and p[1] < PL_TOP else p[1])) for p in inner], outer)
        # intrados of order k from yk to y
        ap = arch_pts(uc - hk, uc + hk, zs, rk, n)
        strip(b, BR, F, ap, yk, y, (uc, zs))
        for s in (-1, 1):
            xj = uc + s * hk
            b.fpoly(BR, F, [(xj, yk, PL_TOP), (xj, y, PL_TOP), (xj, y, zs), (xj, yk, zs)], (-s, 0, 0))
            b.box(STN, F, min(xj, xj + s * 0.25), max(xj, xj + s * 0.25), yk, y, 0.0, PL_TOP, skip='-z' + ('-x' if s > 0 else '+x'))
        prev = (hk, rk, yk)
        y = yk
    # step face at the wall (order 1 inner ring at y=0 is the wall face itself) - drawn by the wall.
    # front face of the block
    hk, rk = prev[0], prev[1]
    yf = -bd
    if abs(yf - y) > 1e-4:
        ap = arch_pts(uc - hk, uc + hk, zs, rk, n)
        strip(b, BR, F, ap, yf, y, (uc, zs))
        for s in (-1, 1):
            xj = uc + s * hk
            b.fpoly(BR, F, [(xj, yf, PL_TOP), (xj, y, PL_TOP), (xj, y, zs), (xj, yf, zs)], (-s, 0, 0))
    outline = [(uc - bh, PL_TOP), (uc - hk, PL_TOP)] + arch_pts(uc - hk, uc + hk, zs, rk, n) + \
              [(uc + hk, PL_TOP), (uc + bh, PL_TOP), (uc + bh, block_top), (uc, apex), (uc - bh, block_top)]
    fpoly2(b, BR, F, outline, yf, -1)
    # sides and sloping coping of the block
    for s in (-1, 1):
        xs = uc + s * bh
        b.fpoly(BR, F, [(xs, yf, PL_TOP), (xs, 0.0, PL_TOP), (xs, 0.0, block_top), (xs, yf, block_top)], (s, 0, 0))
        b.box(STN, F, min(xs, uc + s * hk), max(xs, uc + s * hk) + 0.0, yf - 0.04, 0.0, PL_BOT, PL_TOP, skip='+y-z')
        p_lo = F.p(xs + s * 0.05, (yf - 0.05) / 2, block_top + 0.03)
        p_hi = F.p(uc, (yf - 0.05) / 2, apex + 0.03)
        seg_obox(b, BD, p_lo, p_hi, abs(yf) + 0.1, 0.1)
        b.col('brick', F, min(xs, uc + s * hk), max(xs, uc + s * hk), yf, 0.0, 0.0, block_top)
        # flanking pinnacle
        pp = F.p(xs - s * 0.14, yf + 0.14 - 0.02, 0)
        pinnacle(b, pp.x, pp.y, block_top - 0.4, block_top + 0.55, block_top + 1.25, 0.3, rot=F.yaw)
    b.col('brick', F, uc - bh, uc + bh, yf, 0.0, zs + rk, block_top)
    zz = block_top
    while zz < apex - 0.3:
        zt = min(apex - 0.3, zz + 0.5)
        hw = (apex - zt) / (apex - block_top) * bh
        b.col('brick', F, uc - hw, uc + hw, yf, 0.0, zz, zt)
        zz = zt
    # white roundel in the gablet and a finial cross
    zcirc = (block_top + apex) / 2 - 0.05
    rc = min(0.38, (apex - block_top) * 0.28)
    circ = [(uc + rc * math.cos(2 * math.pi * k / 12), zcirc + rc * math.sin(2 * math.pi * k / 12)) for k in range(12)]
    fpoly2(b, PW, F, circ, yf - 0.006, -1)
    # moulded brick ring round the roundel and a brick cross laid in it
    co = [(uc + (rc + 0.07) * math.cos(2 * math.pi * k / 12), zcirc + (rc + 0.07) * math.sin(2 * math.pi * k / 12)) for k in range(13)]
    ci = [(uc + rc * math.cos(2 * math.pi * k / 12), zcirc + rc * math.sin(2 * math.pi * k / 12)) for k in range(13)]
    ring_face(b, BR, F, yf - 0.03, -1, ci, co)
    strip(b, BR, F, co, yf - 0.03, yf, 'out')
    for (a0, a1, c0, c1) in ((uc - 0.045, uc + 0.045, zcirc - rc * 0.75, zcirc + rc * 0.75), (uc - rc * 0.55, uc + rc * 0.55, zcirc + rc * 0.1, zcirc + rc * 0.28)):
        b.fpoly(BR, F, [(a0, yf - 0.012, c0), (a1, yf - 0.012, c0), (a1, yf - 0.012, c1), (a0, yf - 0.012, c1)], (0, -1, 0))
    pa = F.p(uc, yf / 2, 0)
    if finial_cross:
        cross(b, pa.x, pa.y, apex + 0.08, 0.75, 0.42, t=0.06, yaw=F.yaw)
    # porch floor inside the orders
    b.box(STN, F, uc - hk, uc + hk, yf, 0.0, PL_BOT, 0.0, skip='-z')
    b.col('concrete', F, uc - hk, uc + hk, yf, 0.0, PL_BOT, 0.0)
    # steps
    for k in range(steps_n):
        ztop = -(k + 1) * step_rise
        ya, yb = yf - (k + 1) * step_going, yf - k * step_going
        hw = steps_half + 0.12 * k
        b.box(STN, F, uc - hw, uc + hw, ya, yb, PL_BOT, ztop, skip='-z' + ('+y' if k == 0 else ''))
        b.col('concrete', F, uc - hw, uc + hw, ya, yb, PL_BOT, ztop)
    # steps' top level against the porch: fill the riser above the first step
    b.fpoly(STN, F, [(uc - hk, yf, -step_rise), (uc + hk, yf, -step_rise), (uc + hk, yf, 0.0), (uc - hk, yf, 0.0)], (0, -1, 0))


# ---- tower -------------------------------------------------------------------------------------
def tower_face_ops(face):
    """Openings of a tower face (u from the face's left end seen from outside, 0..6)."""
    ops = []
    if face == 'front':
        ops.append(dict(kind='door', u0=1.7, u1=4.3, zb=0.0, zs=2.8, r=1.8, fy=0.18))
        ops.append(dict(kind='window', u0=2.3, u1=3.7, zb=7.6, zs=9.5, r=1.1, fy=0.25, soot_top=10.94))
    elif face in ('south', 'north'):
        if face == 'south':
            ops.append(dict(kind='window', u0=2.4, u1=3.3, zb=1.1, zs=2.75, r=0.6, fy=0.25))      # vestibule
        else:
            ops.append(dict(kind='window', u0=2.75, u1=3.45, zb=1.9, zs=3.0, r=0.5, fy=0.25))     # over the stair
        ops.append(dict(kind='window', u0=2.35, u1=2.95, zb=7.5, zs=9.6, r=0.5, fy=0.25, soot_top=10.94))
    if face != 'back':
        for uc in (1.95, 4.05) if face == 'front' else (1.7, 3.6):
            ops.append(dict(kind='niche', u0=uc - 0.38, u1=uc + 0.38, zb=11.4, zs=13.75, r=0.65, fy=0.1, face_in=BR, reveal_in=BR))
    # paired belfry openings (on the back face they start above the nave roof)
    for uc in (2.35, 3.65):
        ops.append(dict(kind='louvre', u0=uc - 0.5, u1=uc + 0.5, zb=16.3 if face == 'back' else 15.3, zs=17.65, r=1.0, fy=0.45, reveal_in=BR))
    return ops


def tower(b, walls):
    zt = TZ
    faces = {
        'front': ((-TX, TY0), (TX, TY0)),
        'south': ((TX, TY0), (TX, NW)),
        'north': ((-TX, NW), (-TX, TY0)),
    }
    for name, (p0, p1) in faces.items():
        ops = tower_face_ops(name)
        if name != 'front':
            # u along the side faces: shift so that the openings sit in the projecting part
            pass
        w = Wall(b, p0, p1, TT, ops)
        caps = (name == 'north', name == 'south') if name != 'front' else (True, True)
        w.part(0, w.L, PL_BOT, CEIL_V, out=BR, inn=INN, caps=(False, False), out_from=PL_TOP, in_from=0.0)
        w.part(0, w.L, CEIL_V, zt, out=BR, inn=BR, caps=(False, False), top=True, holes=HOLES.get('tower_' + name))
        w.fill_arches(mat_in=INN)
        w.niches(inner_mat=BR)
        walls['tower_' + name] = w
        for o in w.ops:
            if o['kind'] == 'window':
                lancet(b, w.F, o, TT, tracery=(o['u1'] - o['u0']) > 1.2, bars=0.4, cover_z=0.0 if o['zb'] < 1.5 else None)
            elif o['kind'] == 'louvre':
                louvres(b, w.F, o, TT)
                hood(b, w.F, o)
        plinth(b, w, [o for o in ops if o['kind'] == 'door'])
    # back wall above the nave roof (= the nave west wall carried up), exterior facing east
    bops = tower_face_ops('back')
    wb_ = Wall(b, (TX, NIW), (-TX, NIW), NT, [dict(o) for o in bops])
    wb_.part(0, 2 * TX, ZN, NVS + NVR, out=INN, inn=BR, caps=(True, True))
    wb_.part(0, 2 * TX, NVS + NVR, zt, out=BR, inn=BR, caps=(True, True), top=True)
    wb_.fill_arches(mat_in=BR)
    for o in wb_.ops:
        if o['kind'] == 'louvre':
            louvres(b, wb_.F, o, NT)
            hood(b, wb_.F, o)
    walls['tower_back'] = wb_
    # front corner buttresses (pairs)
    wf, wsth, wnth = walls['tower_front'], walls['tower_south'], walls['tower_north']
    st = [(6.0, 0.8), (10.4, 0.6), (14.2, 0.4)]
    buttress(b, wf.F, 0.375, 0.75, st)
    buttress(b, wf.F, 2 * TX - 0.375, 0.75, st)
    buttress(b, wsth.F, 0.375, 0.75, st)
    buttress(b, wnth.F, wnth.L - 0.375, 0.75, st)
    # portal + door
    d = [o for o in wf.ops if o['kind'] == 'door'][0]
    portal(b, wf, d, orders=[(1.45, 0.22), (1.62, 0.48)], block=(1.95, 0.48), block_top=4.95, apex=6.3, steps_half=2.0)
    door_in(b, wf, d, leaves=2, opens=(0, 92), glazed=True, marker_u=3.0 + 0.6)
    # string courses and cornice
    path3 = [(-TX, NW), (-TX, TY0), (TX, TY0), (TX, NW)]
    for z in (7.3, 10.95):
        B.sweep(b, BR, path3, z, [(0.0, 0.0), (0.07, 0.0), (0.07, 0.07), (0.0, 0.15)])
    loop = [(-TX, NIW), (-TX, TY0), (TX, TY0), (TX, NIW)]
    B.sweep(b, BR, loop, 14.9, [(0.0, 0.0), (0.07, 0.0), (0.07, 0.07), (0.0, 0.15)], closed=True)
    # white frieze under the cornice on all four faces
    for (p0, p1) in (((-TX, TY0), (TX, TY0)), ((TX, TY0), (TX, NIW)), ((TX, NIW), (-TX, NIW)), ((-TX, NIW), (-TX, TY0))):
        F = frame_of(p0, p1)
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        frieze_band(b, F, L, zt - 0.8, zt - 0.32, pitch=0.68)
    B.sweep(b, BR, loop, zt - 0.32, CORBEL, closed=True)
    # vestibule floor, ceiling; first-floor room floor; belfry floor; top deck
    B.slab(b, -TXI, TXI, TYI, NW, 0.0, 0.6, top=STN, bottom=None, col='concrete')
    B.slab(b, -TXI, TXI, TYI, NW, CEIL_V, 0.3, top=BOARDS, bottom=PLANK, col='wood')
    B.slab(b, -TXI, TXI, TYI, NW, 14.95, 0.25, top=BOARDS, bottom=PLANK, col='wood')
    B.slab(b, -TXI, TXI, TYI, NW, zt, 0.25, top=TIN, bottom=PLANK, col='wood')
    tower_stairs(b)
    tower_top(b)


def hood(b, F, o, w=0.14, pr=0.03, mat=BR):
    """Hood moulding (drip) following a pointed arch on the outer face, with short horizontal stops."""
    u0, u1, zs, r = o['u0'], o['u1'], o['zs'], o['r']
    n = 6
    inner = arch_pts(u0, u1, zs, r, n)
    h = (u1 - u0) / 2
    outer = arch_pts(u0 - w, u1 + w, zs, r * (h + w) / h, n)
    ring_face(b, mat, F, -pr, -1, inner, outer)
    strip(b, mat, F, outer, -pr, 0.0, 'out')
    strip(b, mat, F, inner, -pr, 0.0, ((u0 + u1) / 2, zs))
    for s in (-1, 1):
        ue = u0 if s < 0 else u1
        uo = ue + s * w
        b.box(mat, F, min(ue, uo + s * 0.12), max(ue, uo + s * 0.12), -pr, 0.0, zs - 0.12, zs, skip='+y')


def tower_stairs(b):
    """Dog-leg stair to the organ gallery: flight 1 up the north wall, landing, flight 2 along the east wall
    over the passage to the nave, landing at the gallery level, opening through the east wall."""
    rise, going = GAL_Z / 20, 0.27
    n1, n2 = 11, 9
    y0 = TYI + 0.6                  # room at the foot of the flight to step on from the doorway side
    B.stairs(b, b.F, -TXI, 0.9, y0, n1, rise, going, 0.0, open_side='+x', tread=BOARDS, side=WOOD, rail=WOOD)
    z1 = n1 * rise
    ly0 = y0 + (n1 - 1) * going
    # landing 1 (masonry block, plastered, boarded top)
    b.box(INN, b.F, -TXI, -TXI + 0.9, ly0, NW, 0.0, z1 - 0.03, skip='-z-x+y')
    b.box(BOARDS, b.F, -TXI, -TXI + 0.9, ly0 - 0.025, NW, z1 - 0.035, z1, skip='-z-x+y')
    b.col('wood', b.F, -TXI, -TXI + 0.9, ly0, NW, 0.0, z1)
    # flight 2 rises toward +x along the east wall: frame with local +y = world +x
    F2 = B.Frame((0, 0, 0), -math.pi / 2)
    x2 = -TXI + 0.9
    stairs_flight(b, F2, -NW, 0.9, x2, n2, rise, going, z1, open_side='+x', soffit=0.16)
    xl = x2 + (n2 - 1) * going
    # landing 2 (timber, on the walls), balustrade on the open side
    yl = NW - 0.9
    b.box(BOARDS, b.F, xl, TXI, yl, NW, GAL_Z - 0.035, GAL_Z, skip='+x+y')
    b.box(WOOD, b.F, xl, TXI, yl, NW, GAL_Z - 0.25, GAL_Z - 0.035, skip='+x+y+z')
    b.col('wood', b.F, xl, TXI, yl, NW, GAL_Z - 0.25, GAL_Z)
    B.balustrade(b, b.F, [(xl - 0.04, yl - 0.04), (TXI, yl - 0.04)], GAL_Z)


def tower_top(b):
    """Gablets with clock dials, corner pinnacles, octagonal spire with dormers, ball and cross."""
    zt = TZ
    tyc = (TY0 + NIW) / 2         # tower centre (y)
    hz = 2.9                      # gablet rise
    faces = [(-TX, TY0, TX, TY0), (TX, TY0, TX, NIW), (TX, NIW, -TX, NIW), (-TX, NIW, -TX, TY0)]
    gt = 0.35
    for (xa, ya, xb, yb) in faces:
        F = frame_of((xa, ya), (xb, yb))
        L = math.hypot(xb - xa, yb - ya)
        u0, u1 = 0.72, L - 0.72
        uc = L / 2
        tpg = hz / (uc - u0)
        clip = [(tpg, 1.0, zt + hz + tpg * uc), (-tpg, 1.0, zt + hz - tpg * uc)]
        dial_z = zt + 1.25
        ops = []
        w = Wall(b, (xa, ya), (xb, yb), gt, ops)
        pa = F.p(u0, 0, 0)
        pb = F.p(u1, 0, 0)
        B.wall(b, (pa.x, pa.y), (pb.x, pb.y), gt, zt, zt + hz + 0.1,
               [], out=BR, inn=BR, caps=(False, False), top=True, col=None,
               clip=[(tpg, 1.0, zt + hz + tpg * (uc - u0)), (-tpg, 1.0, zt + hz - tpg * (uc - u0))])
        # coping
        for s in (-1, 1):
            plo = F.p(uc + s * (uc - u0 + 0.02), gt / 2, zt + 0.04)
            phi = F.p(uc, gt / 2, zt + hz + 0.06)
            seg_obox(b, BD, plo, phi, gt + 0.12, 0.12)
        zz = zt
        while zz < zt + hz - 0.4:
            z2 = min(zt + hz - 0.4, zz + 0.8)
            hw = (zt + hz - z2) / tpg
            b.col('brick', F, uc - hw, uc + hw, 0.0, gt, zz, z2)
            zz = z2
        # clock dial: white face, iron ring, hour marks and hands
        rd = 0.6
        circ = [(uc + rd * math.cos(2 * math.pi * k / 16), dial_z + rd * math.sin(2 * math.pi * k / 16)) for k in range(16)]
        fpoly2(b, PW, F, circ, -0.03, -1)
        ring_o = [(uc + (rd + 0.09) * math.cos(2 * math.pi * k / 16), dial_z + (rd + 0.09) * math.sin(2 * math.pi * k / 16)) for k in range(17)]
        ring_i = [(uc + rd * math.cos(2 * math.pi * k / 16), dial_z + rd * math.sin(2 * math.pi * k / 16)) for k in range(17)]
        ring_face(b, IRON, F, -0.04, -1, ring_i, ring_o)
        strip(b, IRON, F, ring_o, -0.04, 0.0, 'out')
        for k in range(12):
            a = 2 * math.pi * k / 12
            r0, r1 = rd - (0.16 if k % 3 == 0 else 0.1), rd - 0.03
            ca, sa = math.cos(a), math.sin(a)
            wq = 0.025 if k % 3 == 0 else 0.015
            q = [(uc + ca * r0 - sa * wq, dial_z + sa * r0 + ca * wq), (uc + ca * r1 - sa * wq, dial_z + sa * r1 + ca * wq),
                 (uc + ca * r1 + sa * wq, dial_z + sa * r1 - ca * wq), (uc + ca * r0 + sa * wq, dial_z + sa * r0 - ca * wq)]
            fpoly2(b, IRON, F, q, -0.035, -1)
        for (ang, ln, wd) in ((math.radians(60), 0.42, 0.035), (math.radians(-35), 0.6, 0.025)):
            ca, sa = math.cos(ang), math.sin(ang)
            q = [(uc - sa * wd, dial_z + ca * wd), (uc + ca * ln - sa * wd, dial_z + sa * ln + ca * wd),
                 (uc + ca * ln + sa * wd, dial_z + sa * ln - ca * wd), (uc + sa * wd, dial_z - ca * wd)]
            fpoly2(b, IRON, F, q, -0.045, -1)
        # small finial on the gablet apex
        pf = F.p(uc, gt / 2, 0)
        b.box(BR, B.Frame((pf.x, pf.y, 0), F.yaw), -0.12, 0.12, -0.12, 0.12, zt + hz - 0.05, zt + hz + 0.4)
        pyramid(b, IRON, pf.x, pf.y, zt + hz + 0.4, zt + hz + 1.0, 0.13, rot=F.yaw)
        # saddle roof from the gablet back into the spire
        for s in (-1, 1):
            e0 = F.p(uc + s * (uc - u0), gt, zt)
            e1 = F.p(uc, gt, zt + hz)
            e2 = F.p(uc, L / 2 + 0.3, zt + hz)
            e3 = F.p(uc + s * (uc - u0), L / 2 + 0.3, zt)
            nrm = B._newell([e0, e1, e2, e3])
            b.poly(IRON, [e0, e1, e2, e3], normal=nrm if nrm.z > 0 else -nrm)
    # corner pinnacles
    for (cx, cy) in ((-TX, TY0), (TX, TY0), (TX, NIW), (-TX, NIW)):
        px = cx - math.copysign(0.36, cx)
        py = cy + (0.36 if cy < tyc else -0.36)
        if DM is not None and (cx, cy) == (TX, TY0):
            # the front south pinnacle knocked off: a ragged stump
            Fp = B.Frame((px, py, 0), 0.0)
            hs = 0.36
            for (x0, x1, y0, y1, zz) in ((-hs, 0.0, -hs, 0.0, 1.15), (0.0, hs, -hs, 0.0, 0.7), (0.0, hs, 0.0, hs, 0.95), (-hs, 0.0, 0.0, hs, 1.35)):
                b.box(BR, Fp, x0, x1, y0, y1, zt - 0.32, zt + zz, skip='-z')
            b.col('brick', Fp, -hs, hs, -hs, hs, zt - 0.32, zt + 0.9)
            continue
        pinnacle(b, px, py, zt - 0.32, zt + 2.3, zt + 4.1, 0.72, cap=IRON)
    # spire
    z0 = zt + 0.25
    apex = SPIRE_Z
    sides = 8
    R = SPIRE_A / math.cos(math.pi / 8)
    base = [Vector((R * math.cos(math.pi / 8 + 2 * math.pi * k / 8), tyc + R * math.sin(math.pi / 8 + 2 * math.pi * k / 8), z0)) for k in range(8)]
    top = Vector((0.0, tyc, apex))
    # slight bell-cast: a short steeper skirt at the base
    kink = 0.12
    zk = z0 + (apex - z0) * kink
    Rk = R * (1 - kink) * 0.97
    mid = [Vector((Rk * math.cos(math.pi / 8 + 2 * math.pi * k / 8), tyc + Rk * math.sin(math.pi / 8 + 2 * math.pi * k / 8), zk)) for k in range(8)]
    if DM is not None:
        broken_spire(b, base, mid, top, z0, zk, tyc)
        return
    for k in range(sides):
        a, c = base[k], base[(k + 1) % 8]
        ma, mc = mid[k], mid[(k + 1) % 8]
        nrm = Vector(((a.x + c.x) / 2, (a.y + c.y) / 2 - tyc, 0.4))
        b.poly(IRON, [a, c, mc, ma], normal=nrm)
        b.poly(IRON, [ma, mc, top], normal=Vector(((a.x + c.x) / 2, (a.y + c.y) / 2 - tyc, 0.25)))
    # spire colliders (stacked square boxes inscribed in the octagon)
    z = z0
    while z < apex - 1.5:
        z2 = min(apex - 1.5, z + 1.6)
        ap = SPIRE_A * (apex - z2) / (apex - z0)
        b.col('steel', B.ROOT_FRAME, -ap * 0.95, ap * 0.95, tyc - ap * 0.95, tyc + ap * 0.95, z, z2)
        z = z2
    # ball and cross
    ball(b, IRON, 0.0, tyc, apex + 0.12, 0.2)
    cross(b, 0.0, tyc, apex + 0.3, 1.5, 0.85, t=0.1, yaw=0.0)


def broken_spire(b, base, mid, top, z0, zk, tyc):
    """Damaged variant: the spire shot off at about SPIRE_BREAK (church towers were used as observation posts
    and were shelled first). The sheet-metal skin ends in a ragged edge, the boarding shows on the inside, the
    charred timber frame (hip rafters, king post, a collar ring) sticks up out of the stump; ball, cross and the
    top of the spire lie beside the tower (fallen_spire_tip)."""
    rng = B._rng(4711)
    apex = top.z
    fb = (SPIRE_BREAK - zk) / (apex - zk)
    fk = [fb + (rng.random() - 0.5) * 0.13 for _ in range(8)]
    fk[2] -= 0.07                                       # a deeper bite on the side the shell came from
    fk[3] -= 0.05

    def on_edge(k, f):
        m = mid[k % 8]
        return m + (top - m) * f

    zmax = z0
    for k in range(8):
        a, c = base[k], base[(k + 1) % 8]
        ma, mc = mid[k], mid[(k + 1) % 8]
        nrm = Vector(((a.x + c.x) / 2, (a.y + c.y) / 2 - tyc, 0.4))
        nf = Vector(((a.x + c.x) / 2, (a.y + c.y) / 2 - tyc, 0.25))
        b.poly(IRON, [a, c, mc, ma], normal=nrm)
        b.poly(PLANK, [a, c, mc, ma], normal=-nrm)
        va, vc = on_edge(k, fk[k]), on_edge(k + 1, fk[(k + 1) % 8])
        # ragged top edge: two jags between the hips (points on the facet plane)
        em = (ma + mc) / 2
        js = []
        for t_ in (0.33, 0.67):
            f = fk[k] + (fk[(k + 1) % 8] - fk[k]) * t_ + (rng.random() - 0.55) * 0.12
            f = max(0.08, f)
            edge_pt = ma + (mc - ma) * t_
            js.append(edge_pt + (top - edge_pt) * f)
        rim = [vc, js[1], js[0], va]
        for (p, q) in zip(rim, rim[1:]):
            b.poly(IRON, [ma, mc, p, q] if p is vc else [ma, p, q], normal=nf)
            b.poly(PLANK, [ma, mc, p, q] if p is vc else [ma, p, q], normal=-nf)
        zmax = max(zmax, va.z, vc.z, *[j.z for j in js])
    # timber frame (inset from the skin), charred and splintered
    cen = Vector((0.0, tyc, 0.0))
    for k in range(8):
        lo = mid[k] + (cen + Vector((0, 0, mid[k].z)) - mid[k]) * 0.1
        hi_f = fk[k] + 0.04 + 0.1 * rng.random()
        hi = on_edge(k, hi_f)
        hi = hi + (Vector((0.0, tyc, hi.z)) - hi) * 0.12
        if k in (1, 6):
            # snapped and bent outward
            d = (hi - lo).normalized()
            out = Vector((hi.x, hi.y - tyc, 0.0)).normalized()
            p1 = hi + (d * 0.3 + out * (0.6 + 0.4 * rng.random()) - Vector((0, 0, 0.15))).normalized() * (0.6 + 0.4 * rng.random())
            B.timber_piece(b, lo, hi, 0.14, 0.14, rng, splinter=False, ends=False)
            B.timber_piece(b, hi, p1, 0.13, 0.13, rng)
        elif k in (3, 4):
            # burnt off below the rim
            B.timber_piece(b, lo, lo + (hi - lo) * (0.75 + 0.15 * rng.random()), 0.14, 0.14, rng)
        else:
            B.timber_piece(b, lo, hi + (hi - lo).normalized() * (0.1 + 0.45 * rng.random()), 0.14, 0.14, rng)
    # king post, leaning a little
    B.timber_piece(b, (0.0, tyc, z0 - 0.1), (0.25, tyc - 0.15, SPIRE_BREAK + 0.9), 0.22, 0.22, rng)
    # collar ring below the break (some pieces gone)
    zc = SPIRE_BREAK - 0.7
    fz = (zc - zk) / (apex - zk)
    ring = [on_edge(k, fz) + (Vector((0.0, tyc, zc)) - on_edge(k, fz)) * 0.14 for k in range(8)]
    for k in range(8):
        if k in (2, 5):
            continue
        B.timber_piece(b, ring[k], ring[(k + 1) % 8], 0.12, 0.14, rng, splinter=False, ends=False)
    # colliders up to the break
    z = z0
    while z < SPIRE_BREAK - 0.6:
        z2 = min(SPIRE_BREAK - 0.6, z + 1.6)
        ap = SPIRE_A * (apex - z2) / (apex - z0)
        b.col('steel', B.ROOT_FRAME, -ap * 0.95, ap * 0.95, tyc - ap * 0.95, tyc + ap * 0.95, z, z2)
        z = z2


# ---- chancel -----------------------------------------------------------------------------------
def chancel_corners():
    """Outer corners of the chancel polygon walked with the outside on the right (south side first)."""
    a = CX * T225
    return [(CX, NE), (CX, YA), (a, YC + CX), (-a, YC + CX), (-CX, YA), (-CX, NE)]


def chancel(b, walls):
    wt = RC['wall_top']
    P = chancel_corners()
    win = dict(kind='window', zb=2.5, zs=5.2, r=1.05, fy=0.2, soot_top=ZC - 0.73)
    specs = [
        ('S', P[0], P[1], [dict(win, u0=1.7 - 0.62, u1=1.7 + 0.62), dict(win, u0=5.2 - 0.62, u1=5.2 + 0.62)]),
        ('SE', P[1], P[2], [dict(win, u0=1.657 - 0.6, u1=1.657 + 0.6)]),
        ('E', P[2], P[3], [dict(win, u0=1.657 - 0.6, u1=1.657 + 0.6, zb=4.3, zs=5.3, r=0.95)]),
        ('NE', P[3], P[4], [dict(win, u0=1.657 - 0.6, u1=1.657 + 0.6)]),
        ('N', P[4], P[5], [dict(kind='open', u0=YA - 15.0 - 0.5, u1=YA - 15.0 + 0.5, zb=CHF, zs=2.6, r=0.4, fy=0.35,
                                reveal_out=INN, reveal_in=INN, sill=BOARDS)]),
    ]
    for name, p0, p1, ops in specs:
        w = Wall(b, p0, p1, CT, ops)
        if name == 'N':
            ua, ub = YA - SY1, YA - SY0          # sacristy part
            w.part_dado(0, ua, PL_BOT, wt, DADO + CHF, out=BR, inn=INN, caps=(True, False), top=True, out_from=PL_TOP, in_from=CHF)
            w.part(ua, ub, PL_BOT, DADO + CHF, out=INN, inn=GRY, out_from=CHF, in_from=CHF)
            w.part(ua, ub, DADO + CHF, ZS - 0.2, out=INN, inn=INN)
            w.part(ua, ub, ZS - 0.2, wt, out=BR, inn=INN, top=True)
            w.part_dado(ub, w.L, PL_BOT, wt, DADO + CHF, out=BR, inn=INN, caps=(False, False), top=True, out_from=PL_TOP, in_from=CHF)
            pw1 = Wall(b, p0, (p0[0], SY1 + 0.0), CT, [])
            plinth(b, pw1, [], ext=0.0)
            pw2 = Wall(b, (p0[0], SY0), p1, CT, [])
            plinth(b, pw2, [], ext=0.0)
        else:
            w.part_dado(0, w.L, PL_BOT, wt, DADO + CHF, out=BR, inn=INN, caps=(name == 'S', False), top=True, out_from=PL_TOP, in_from=CHF)
            plinth(b, w, [], ext=0.03)
        w.fill_arches()
        for o in w.ops:
            if o['kind'] == 'window':
                lancet(b, w.F, o, CT, tracery=True)
        walls['chancel_' + name] = w
    # chancel <-> sacristy door leaf
    wn = walls['chancel_N']
    o = wn.ops[0]
    tympanum(b, wn.F, o, glazed=False)
    B.interior_door(b, wn.F, (o['u0'] + o['u1']) / 2, wd=1.0, hd=o['zs'] - CHF - 0.02, z0=CHF, open_deg=95, swing=-1, t=CT, hinge='left')
    # cornice and frieze
    path = [P[0], P[1], P[2], P[3], P[4], P[5]]
    for name in ('S', 'SE', 'E', 'NE', 'N'):
        frieze(b, walls['chancel_' + name], ZC - 0.72, ZC - 0.32)
    B.sweep(b, BR, path, ZC - 0.32, CORBEL)
    B.sweep(b, BR, path[:5], 2.25, [(0.0, 0.0), (0.07, 0.0), (0.07, 0.07), (0.0, 0.15)])
    # buttresses: one on the south wall, radial ones at the apse corners
    buttress(b, walls['chancel_S'].F, 3.45, 0.7, [(2.25, 0.85), (4.8, 0.6), (ZC - 0.85, 0.36)])
    for k in (1, 2, 3, 4):
        cx, cy = P[k]
        dvec = Vector((cx, cy - YC, 0)).normalized()
        yaw = math.atan2(-dvec.y, -dvec.x) - math.pi / 2
        Fc = B.Frame((cx, cy, 0), yaw)
        buttress(b, Fc, 0.0, 0.7, [(2.25, 0.95), (4.8, 0.68), (ZC - 0.85, 0.4)], back=0.35)


# ---- sacristy ----------------------------------------------------------------------------------
def sacristy(b, walls):
    wt = RS['wall_top']
    win = dict(kind='window', zb=CHF + 1.15, zs=CHF + 2.35, r=0.5, fy=0.2, soot_top=ZS - 0.3)
    yc = (SY0 + SY1) / 2
    ops_n = [dict(win, u0=SY1 - 16.1 - 0.42, u1=SY1 - 16.1 + 0.42), dict(win, u0=SY1 - 13.9 - 0.42, u1=SY1 - 13.9 + 0.42)]
    wn = Wall(b, (SX0, SY1), (SX0, SY0), ST_, ops_n)
    wn.part(0, wn.L, PL_BOT, wt, out=BR, inn=INN, caps=(False, False), out_from=PL_TOP, in_from=CHF)
    zr = RS['ridge'] + 0.3
    tps = RS['tp']
    clip = [(tps, 1.0, zr + tps * (SY1 - yc)), (-tps, 1.0, zr - tps * (SY1 - yc))]
    # u = SY1 - y ; z <= zr - tps*|y - yc| = zr - tps*|SY1 - u - yc|
    clip = [(-tps, 1.0, zr - tps * (SY1 - yc)), (tps, 1.0, zr + tps * (SY1 - yc))]
    gw = Wall(b, (SX0, SY1), (SX0, SY0), ST_, [dict(kind='niche', u0=2.6 - 0.32, u1=2.6 + 0.32, zb=wt + 0.3, zs=wt + 1.25, r=0.45, fy=0.08,
                                                    face_in=INN, reveal_in=INN)])
    gw.part(0, gw.L, wt, zr + 0.2, out=BR, inn=INN, clip=clip, top=True)
    gw.fill_arches()
    gw.niches()
    walls['sac_N'] = wn
    for o in wn.ops:
        lancet(b, wn.F, o, ST_, tracery=False, bars=0.36, cover_z=CHF)
        # security bars (sacristy)
        for k in range(4):
            u = o['u0'] + (o['u1'] - o['u0']) * (k + 0.5) / 4
            b.box(IRON, wn.F, u - 0.012, u + 0.012, 0.04, 0.065, o['zb'] + 0.02, o['zs'] + 0.25, skip='-z+z')
    wn.fill_arches()
    plinth(b, wn, [], ext=PL_PR)
    # west and east walls (eaves sides)
    ww = Wall(b, (SX0, SY0), (SX1, SY0), ST_, [])
    ww.part(0, ww.L, PL_BOT, wt, out=BR, inn=INN, caps=(True, False), top=True, out_from=PL_TOP, in_from=CHF)
    plinth(b, ww, [], ext=0.0)
    door = dict(kind='door', u0=1.6 - 0.725, u1=1.6 + 0.725, zb=CHF, zs=CHF + 2.25, r=0.75, fy=0.12)
    we = Wall(b, (SX1, SY1), (SX0, SY1), ST_, [door])
    we.part(0, we.L, PL_BOT, wt, out=BR, inn=INN, caps=(False, True), top=True, out_from=PL_TOP, in_from=CHF)
    we.fill_arches()
    plinth(b, we, [door], ext=0.0)
    door_in(b, we, we.ops[0], leaves=1, opens=(100,), glazed=False, marker_u=(door['u0'] + door['u1']) / 2 + 0.08)
    # steps down from the door (threshold at the chancel level)
    F = we.F
    for k in range(3):
        ztop = CHF - (k + 1) * 0.17
        hw = 0.85 + 0.1 * k
        uc = (door['u0'] + door['u1']) / 2
        b.box(STN, F, uc - hw, uc + hw, -PL_PR - (k + 1) * 0.32, -PL_PR - k * 0.32, PL_BOT, ztop, skip='-z' + ('+y' if k == 0 else ''))
        b.col('concrete', F, uc - hw, uc + hw, -PL_PR - (k + 1) * 0.32, -PL_PR - k * 0.32, PL_BOT, ztop)
    # cornice along the eaves walls
    for wl in (ww, we):
        B.sweep(b, BR, [(wl.p0.x, wl.p0.y), (wl.p1.x, wl.p1.y)], ZS - 0.25, CORBEL[:6] + [(0.12, 0.25), (0.0, 0.25)])
    coping_s(b, zr, tps, yc)
    # corner buttresses (north corners, diagonal)
    for cy in (SY0, SY1):
        oy = -1 if cy == SY0 else 1
        yaw = math.atan2(-oy, 1.0) - math.pi / 2
        Fc = B.Frame((SX0, cy, 0), yaw)
        buttress(b, Fc, 0.0, 0.6, [(2.2, 0.75), (ZS - 0.6, 0.45)], back=0.3)
    # floor, ceiling
    B.slab(b, SX0 + ST_, SX1, SY0 + ST_, SY1 - ST_, CHF, 0.6 + CHF, top=BOARDS, bottom=None, col='wood')
    B.slab(b, SX0 + ST_, SX1, SY0 + ST_, SY1 - ST_, ZS - 0.2, 0.2, top=PLANK, bottom=INN, col='wood')
    # vestment press and table
    Fs = B.Frame((0, 0, CHF))
    # (clear of the cover points at the north windows, the outer door's swing and the chancel door)
    B.wardrobe(b, Fs, -4.95, SY0 + ST_ + 0.33, yaw=math.pi, w=1.5, d=0.6, h=2.0)
    B.table(b, Fs, -5.6, 15.0, w=1.2, d=0.7, h=0.9)
    B.chair(b, Fs, -5.6, 14.3, yaw=0.0)


def coping_s(b, zr, tp, yc):
    for s in (-1, 1):
        lo, hi = Vector((SX0 + ST_ / 2, yc + s * (SY1 - SY0) / 2, zr - (SY1 - SY0) / 2 * tp + 0.06)), Vector((SX0 + ST_ / 2, yc, zr + 0.06))
        d = hi - lo
        rot = d.to_track_quat('X', 'Z').to_matrix()
        b.obox(BD, (lo + hi) / 2, (d.length, ST_ + 0.12, 0.12), rot)
    pinnacle(b, SX0 + ST_ / 2, yc, zr - 0.2, zr + 0.35, zr + 0.9, 0.4, cap=BR)
    cross(b, SX0 + ST_ / 2, yc, zr + 0.95, 0.8, 0.45, t=0.06)


# ---- roofs -------------------------------------------------------------------------------------
def roofs(b):
    # nave: two slopes between the parapet gables
    R = RN
    xe = NX + OV
    ya, yb = NW + 0.06, NE - 0.06
    for s in (-1, 1):
        top = [(s * xe, ya, R['edge']), (s * xe, yb, R['edge']), (0.0, yb, R['ridge']), (0.0, ya, R['ridge'])]
        roof_slab(b, top, R['vt'], ['eave', 'verge', None, 'verge'], dmg=True)
    ridge_tiles(b, (0.0, ya, R['ridge'] - 0.02), (0.0, yb, R['ridge'] - 0.02))
    zg = R['edge'] - R['vt'] * 0.45
    for s in (-1, 1):
        gutter_run(b, [(s * xe, ya), (s * xe, yb)], zg, [(s, 0)])
        for yy in (BAYS[1] - 0.55, BAYS[4] + 0.55):
            downpipe(b, s * (xe + 0.075), yy, s * (NX + 0.1), yy, zg, R['wall_top'])
    nave_roof_cols(b)
    sygnaturka(b, 0.0, NIE - 1.9)
    # chancel with the three-sided apse: two slopes and three hipped facets meeting at the octagon centre
    R = RC
    ae = CX + OV
    a2 = ae * T225
    y0 = NE - 0.3
    E = [(ae, y0), (ae, YC + a2), (a2, YC + ae), (-a2, YC + ae), (-ae, YC + a2), (-ae, y0)]
    zE, zR = R['edge'], R['ridge']
    R0, R1 = (0.0, y0, zR), (0.0, YC, zR)
    v = lambda p: (p[0], p[1], zE)  # noqa: E731
    roof_slab(b, [v(E[0]), v(E[1]), R1, R0], R['vt'], ['eave', None, None, None], dmg=True)
    roof_slab(b, [v(E[1]), v(E[2]), R1], R['vt'], ['eave', None, None])
    roof_slab(b, [v(E[2]), v(E[3]), R1], R['vt'], ['eave', None, None])
    roof_slab(b, [v(E[3]), v(E[4]), R1], R['vt'], ['eave', None, None])
    roof_slab(b, [v(E[4]), v(E[5]), R0, R1], R['vt'], ['eave', None, None, None])
    ridge_tiles(b, (0.0, y0, zR - 0.02), (0.0, YC + 0.05, zR - 0.02))
    for k in (1, 2, 3, 4):
        b.cyl(TILE, (E[k][0], E[k][1], zE - 0.02), (0.0, YC, zR - 0.02), 0.11, segs=4,
              arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))
    zg = zE - R['vt'] * 0.45
    outs = []
    for k in range(5):
        a, c = Vector((E[k][0], E[k][1], 0)), Vector((E[k + 1][0], E[k + 1][1], 0))
        d = (c - a).normalized()
        outs.append((d.y, -d.x))
    gutter_run(b, E, zg, outs)
    for s in (-1, 1):
        downpipe(b, s * (ae + 0.075), NE + 0.75, s * (CX + 0.1), NE + 0.75, zg, R['wall_top'])
    chancel_roof_cols(b)
    # sacristy: gable roof, ridge along x from the north parapet gable into the chancel wall
    R = RS
    yc = (SY0 + SY1) / 2
    ov = R['ov']
    xa, xb = SX0 + 0.06, SX1 + 0.3
    for s in (-1, 1):
        ye = yc + s * ((SY1 - SY0) / 2 + ov)
        top = [(xa, ye, R['edge']), (xb, ye, R['edge']), (xb, yc, R['ridge']), (xa, yc, R['ridge'])]
        roof_slab(b, top, R['vt'], ['eave', None, None, 'verge'], dmg=True)
        gutter_run(b, [(xa, ye), (xb - 0.3, ye)], R['edge'] - R['vt'] * 0.45, [(0, s)])
    ridge_tiles(b, (xa, yc, R['ridge'] - 0.02), (xb, yc, R['ridge'] - 0.02))
    downpipe(b, SX0 + 0.5, SY0 - ov - 0.075, SX0 + 0.5, SY0 - 0.1, R['edge'] - R['vt'] * 0.45, R['wall_top'], brackets=(1.4, 3.0))
    downpipe(b, SX0 + 0.5, SY1 + ov + 0.075, SX0 + 0.5, SY1 + 0.1, R['edge'] - R['vt'] * 0.45, R['wall_top'], brackets=(1.4, 3.0))
    z = ZS - 0.2
    while z < R['ridge'] - 0.1:
        z2 = min(R['ridge'], z + 0.4)
        ins = max(0.0, (z2 - R['edge']) / R['tp'] - ov)
        hw = (SY1 - SY0) / 2 - ins
        if hw > 0.1:
            b.col('brick', B.ROOT_FRAME, SX0, SX1, yc - hw, yc + hw, z, z2)
        z = z2


def vault_x(half, rise, dz):
    """Horizontal distance from the springing wall to the vault surface at height dz above the springing."""
    if dz <= 0:
        return 0.0
    hp = arch_half(half, rise, 24)
    for (x0, z0), (x1, z1) in zip(hp, hp[1:]):
        if z0 <= dz <= z1:
            t = (dz - z0) / max(1e-9, z1 - z0)
            return half + (x0 + (x1 - x0) * t)
    return half


def nave_roof_cols(b):
    R = RN
    z = NVS
    VA = NVS + NVR
    while z < R['ridge'] - 0.1:
        z2 = min(R['ridge'], z + 0.5)
        xr = min(NX, R['hw'] + R['ov'] - (z2 - R['edge']) / R['tp'])    # under the roof surface
        if z2 <= VA + 1e-6:
            xv = NIX - vault_x(NIX, NVR, (z + z2) / 2 - NVS)            # vault surface
            for s in (-1, 1):
                if xr - xv > 0.05:
                    b.col('brick', B.ROOT_FRAME, min(s * xv, s * xr), max(s * xv, s * xr), NIW, NIE, z, z2)
        elif xr > 0.05:
            b.col('brick', B.ROOT_FRAME, -xr, xr, NIW, NIE, z, z2)
        z = z2


def chancel_roof_cols(b):
    R = RC
    VA = CVS + CVR
    z = CVS
    C = Vector((0.0, YC, 0))
    P = chancel_corners()
    a_out = CX
    while z < R['ridge'] - 0.1:
        z2 = min(R['ridge'], z + 0.5)
        q_out = max(0.0, (z2 - R['edge']) / R['tp'] - R['ov'])          # inset of the roof surface from the wall face
        if z2 <= VA + 1e-6:
            q_in = CT + vault_x(CIX, CVR, (z + z2) / 2 - CVS)
        else:
            q_in = a_out
        if q_in - q_out < 0.05:
            z = z2
            continue
        # straight part: one box per side (or a full one above the vault)
        if q_in >= a_out - 1e-6:
            b.col('brick', B.ROOT_FRAME, -(a_out - q_out), a_out - q_out, NE, YC, z, z2)
        else:
            for s in (-1, 1):
                xa, xb = s * (a_out - q_out), s * (a_out - q_in)
                b.col('brick', B.ROOT_FRAME, min(xa, xb), max(xa, xb), NE, YC, z, z2)
        # apse facets (side halves, two diagonals, east): trapezoid strips as boxes
        facets = [((CX, YC), P[1]), (P[1], P[2]), (P[2], P[3]), (P[3], P[4]), (P[4], (-CX, YC))]
        for (pa, pb) in facets:
            pa, pb = Vector((pa[0], pa[1], 0)), Vector((pb[0], pb[1], 0))
            qm = (q_out + q_in) / 2
            sa, sb = pa + (C - pa) * (qm / a_out), pb + (C - pb) * (qm / a_out)
            # endpoints on the y = YC line shrink straight toward the ridge line (x only)
            if abs(pa.y - YC) < 1e-6:
                sa = Vector((pa.x * (1 - qm / a_out), YC, 0))
            if abs(pb.y - YC) < 1e-6:
                sb = Vector((pb.x * (1 - qm / a_out), YC, 0))
            mid = (sa + sb) / 2
            L = (sb - sa).length
            if L < 0.05:
                continue
            d = (sb - sa) / L
            nin = Vector((-d.y, d.x, 0))
            Fb = B.Frame(mid, math.atan2(d.y, d.x))
            b.col('brick', Fb, -L / 2, L / 2, -(qm - q_out), (q_in - qm), z, z2)
        z = z2


def sygnaturka(b, x, y):
    """Ridge turret over the chancel arch: sheet-metal clad base astride the ridge, open octagonal lantern on
    posts with a bell, cornice, octagonal spirelet, ball and cross."""
    R = RN
    zr = R['ridge']
    hb = 0.5
    zb0 = zr - hb * R['tp'] - 0.1
    F = B.Frame((x, y, 0))
    b.box(IRON, F, -hb, hb, -hb, hb, zb0, zr + 0.3, skip='-z')
    b.box(IRON, F, -hb - 0.06, hb + 0.06, -hb - 0.06, hb + 0.06, zr + 0.3, zr + 0.4)
    b.col('steel', F, -hb, hb, -hb, hb, zb0, zr + 0.4)
    z0 = zr + 0.4
    zl = z0 + 1.3
    a = 0.42
    Rr = a / math.cos(math.pi / 8)
    pts = [(x + Rr * math.cos(math.pi / 8 + k * math.pi / 4), y + Rr * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    for k in range(8):
        px, py = pts[k]
        b.box(WOOD, B.Frame((px, py, 0)), -0.04, 0.04, -0.04, 0.04, z0, zl, skip='-z+z')
    # low boarded parapet between the posts, bell under the cornice
    prism_n(b, PLANK, x, y, z0, z0 + 0.35, a, top=False)
    b.fpoly(PLANK, B.ROOT_FRAME, [(p[0], p[1], z0 + 0.35) for p in pts], (0, 0, 1))
    bell = [(0.0, zl - 0.25), (0.08, zl - 0.27), (0.13, zl - 0.45), (0.2, zl - 0.7)]
    for (r0, za_), (r1, zb_) in zip(bell, bell[1:]):
        for k in range(8):
            a0, a1 = 2 * math.pi * k / 8, 2 * math.pi * (k + 1) / 8
            q = [Vector((x + r1 * math.cos(a0), y + r1 * math.sin(a0), zb_)), Vector((x + r1 * math.cos(a1), y + r1 * math.sin(a1), zb_)),
                 Vector((x + r0 * math.cos(a1), y + r0 * math.sin(a1), za_)), Vector((x + r0 * math.cos(a0), y + r0 * math.sin(a0), za_))]
            if r0 < 1e-6:
                q = q[:3]
            mid = sum(q, Vector()) / len(q)
            b.poly(TIN, q, normal=Vector((mid.x - x, mid.y - y, 0.3)))
    prism_n(b, IRON, x, y, zl, zl + 0.16, a + 0.1, top=False, bottom=True)
    pyramid(b, IRON, x, y, zl + 0.16, zl + 2.6, a + 0.1, sides=8, rot=0.0)
    ball(b, IRON, x, y, zl + 2.68, 0.08, segs=6)
    cross(b, x, y, zl + 2.74, 0.75, 0.42, t=0.05)


# ---- interior ----------------------------------------------------------------------------------
def interior(b):
    # floors: nave (stone), chancel platform (three steps up), gallery
    B.slab(b, -NIX, NIX, NIW, NIE, 0.0, 0.6, top=STN, bottom=None, col='concrete')
    chancel_floor(b)
    vaults(b)
    gallery(b)
    pews(b)
    pulpit(b, -NIX, BAYS[3])
    stations(b)
    # the passage from the vestibule into the nave: a doorway for the AI navigation grid
    b.door_marker(B.ROOT_FRAME, 0.0, NW + NT / 2, 0.0)
    altars(b)


def chancel_floor(b):
    a_in = CIX
    s_in = a_in * T225
    poly = [(-2.8, NIE), (2.8, NIE), (2.8, NE), (CIX, NE), (CIX, YC + s_in), (s_in, YC + a_in), (-s_in, YC + a_in), (-CIX, YC + s_in), (-CIX, NE), (-2.8, NE)]
    b.fpoly(STN, B.ROOT_FRAME, [(x, y, CHF) for x, y in poly], (0, 0, 1))
    b.col('concrete', B.ROOT_FRAME, -CIX, CIX, NE, YC + s_in, -0.6, CHF)
    b.col('concrete', B.ROOT_FRAME, -2.8, 2.8, NIE, NE, -0.6, CHF)
    b.col('concrete', B.ROOT_FRAME, -s_in, s_in, YC + s_in - 0.01, YC + a_in, -0.6, CHF)
    for s in (-1, 1):
        mid = Vector((s * (CIX + s_in) / 2, YC + (s_in + a_in) / 2, 0))
        L = math.hypot(CIX - s_in, a_in - s_in)
        Fb = B.Frame(mid, math.atan2(a_in - s_in, -(CIX - s_in)) if s > 0 else math.atan2(-(a_in - s_in), -(CIX - s_in)))
        b.col('concrete', Fb, -L / 2, L / 2, -0.0, 0.7, -0.6, CHF)
    # three steps from the nave
    for k in range(3):
        ztop = CHF - k * 0.17
        ya, yb = NIE - (k + 1) * 0.32, NIE - k * 0.32
        hw = 2.8 + 0.0 * k
        b.box(STN, B.ROOT_FRAME, -hw, hw, ya, yb, -0.1, ztop, skip='-z+y')
        b.col('concrete', B.ROOT_FRAME, -hw, hw, ya, yb, -0.6, ztop)
    # side altar platforms
    for s in (-1, 1):
        x0, x1 = sorted((s * 3.2, s * NIX))
        b.box(BOARDS, B.ROOT_FRAME, x0, x1, NIE - 1.2, NIE, -0.1, 0.17, skip='-z+y')
        b.col('wood', B.ROOT_FRAME, x0, x1, NIE - 1.2, NIE, -0.1, 0.17)
    # communion rail on the top step, gate open in the middle
    B.balustrade(b, B.ROOT_FRAME, [(-2.75, NIE + 0.25), (-0.65, NIE + 0.25)], CHF, h=0.78, spacing=0.21)
    B.balustrade(b, B.ROOT_FRAME, [(0.65, NIE + 0.25), (2.75, NIE + 0.25)], CHF, h=0.78, spacing=0.21)
    # rood beam with crucifix in the chancel arch
    zbm = 5.15
    b.box(WOOD, B.ROOT_FRAME, -2.85, 2.85, NIE + 0.28, NIE + 0.5, zbm, zbm + 0.24)
    cx, cy = 0.0, NIE + 0.39
    b.box(WOOD, B.ROOT_FRAME, -0.07, 0.07, cy - 0.06, cy + 0.06, zbm + 0.24, zbm + 2.25)
    b.box(WOOD, B.ROOT_FRAME, -0.62, 0.62, cy - 0.06, cy + 0.06, zbm + 1.55, zbm + 1.69)
    b.box(CREAM, B.ROOT_FRAME, -0.09, 0.09, cy - 0.13, cy - 0.06, zbm + 0.75, zbm + 1.55)
    b.box(CREAM, B.ROOT_FRAME, -0.5, 0.5, cy - 0.11, cy - 0.06, zbm + 1.5, zbm + 1.58)
    b.box(CREAM, B.ROOT_FRAME, -0.08, 0.08, cy - 0.14, cy - 0.06, zbm + 1.58, zbm + 1.75)


def vaults(b):
    """Pointed barrel vaults (plastered) with brick transverse ribs on wall shafts; the apse is closed by
    five vault cells meeting at the octagon centre."""
    n = 8
    hp = arch_half(NIX, NVR, n)
    xs = [(x, NVS + z) for (x, z) in hp] + [(-x, NVS + z) for (x, z) in reversed(hp[:-1])]
    for i in range(len(xs) - 1):
        (xa, za), (xc, zc) = xs[i], xs[i + 1]
        q = [(xa, NIW, za), (xc, NIW, zc), (xc, NIE, zc), (xa, NIE, za)]
        b.poly(INN, q, normal=Vector((-(xa + xc) / 2, 0, NVS - 3.0 - (za + zc) / 2)))
    if DM is not None:
        # extrados (the brick back of the vault in the attic), seen through the shell holes in the roof
        extrados(b, NIX, NVS, NVR, NIW, NIE, n)
    for yb in BAYS[1:-1]:
        rib(b, xs, yb, NVS)
        for s in (-1, 1):
            # wall shaft from a corbel to the springing
            x0, x1 = sorted((s * NIX, s * (NIX - 0.16)))
            b.box(BR, B.ROOT_FRAME, x0, x1, yb - 0.16, yb + 0.16, NVS - 1.8, NVS, skip='+z' + ('+x' if s > 0 else '-x'))
            b.box(BR, B.ROOT_FRAME, *sorted((s * NIX, s * (NIX - 0.24))), yb - 0.2, yb + 0.2, NVS - 2.15, NVS - 1.8, skip=('+x' if s > 0 else '-x'))
    # chancel barrel from the arch wall to the octagon centre
    hp = arch_half(CIX, CVR, n)
    xc_ = [(x, CVS + z) for (x, z) in hp] + [(-x, CVS + z) for (x, z) in reversed(hp[:-1])]
    for i in range(len(xc_) - 1):
        (xa, za), (xc, zc) = xc_[i], xc_[i + 1]
        q = [(xa, NE, za), (xc, NE, zc), (xc, YC, zc), (xa, YC, za)]
        b.poly(INN, q, normal=Vector((-(xa + xc) / 2, 0, CVS - 3.0 - (za + zc) / 2)))
    rib(b, xc_, (NE + YC) / 2, CVS, w=0.26)
    if DM is not None:
        extrados(b, CIX, CVS, CVR, NE, YC, n)
    # apse cells: each facet's strip shrinks toward the centre
    a_in = CIX
    s_in = a_in * T225
    C = Vector((0.0, YC, 0))
    corners = [Vector((CIX, YC, 0)), Vector((CIX, YC + s_in, 0)), Vector((s_in, YC + a_in, 0)), Vector((-s_in, YC + a_in, 0)),
               Vector((-CIX, YC + s_in, 0)), Vector((-CIX, YC, 0))]
    prof = [((CIX + x) / CIX, CVS + z) for (x, z) in hp]   # (fraction toward centre, height)
    for k in range(5):
        pa, pc = corners[k], corners[k + 1]
        for i in range(len(prof) - 1):
            (fa, za), (fb, zb_) = prof[i], prof[i + 1]

            def P(p, f, z):
                if abs(p.y - YC) < 1e-6:
                    return Vector((p.x * (1 - f), YC, z))
                return Vector((p.x + (C.x - p.x) * f, p.y + (C.y - p.y) * f, z))
            q = [P(pa, fa, za), P(pc, fa, za), P(pc, fb, zb_), P(pa, fb, zb_)]
            clean = []
            for p in q:
                if not clean or (p - clean[-1]).length > 1e-5:
                    clean.append(p)
            if len(clean) > 1 and (clean[0] - clean[-1]).length < 1e-5:
                clean.pop()
            if len(clean) >= 3:
                mid = sum(clean, Vector()) / len(clean)
                b.poly(INN, clean, normal=Vector((C.x - mid.x, C.y - mid.y, -1.5)))
    # radial ribs along the cell edges
    for k in (1, 2, 3, 4):
        p = corners[k]
        pts = []
        for (f, z) in prof:
            pts.append(Vector((p.x + (C.x - p.x) * f, p.y + (C.y - p.y) * f, z - 0.05)))
        side = Vector((-(C - p).y, (C - p).x, 0)).normalized() * 0.1
        for i in range(len(pts) - 1):
            a, c = pts[i], pts[i + 1]
            tdir = (c - a).normalized()
            down = side.normalized().cross(tdir).normalized() * 0.14
            if down.z > 0:
                down = -down
            for sg in (-1, 1):
                q = [a + side * sg, c + side * sg, c + side * sg + down, a + side * sg + down]
                b.poly(BR, q, normal=side * sg)
            b.poly(BR, [a - side + down, c - side + down, c + side + down, a + side + down], normal=down)


def extrados(b, half, zs, rise, y0, y1, n, th=0.25):
    """Upper (attic) surface of a pointed barrel vault th thick, from y0 to y1, facing up."""
    hp = arch_half(half + th, rise + th, n)
    xs = [(x, zs + z) for (x, z) in hp] + [(-x, zs + z) for (x, z) in reversed(hp[:-1])]
    for i in range(len(xs) - 1):
        (xa, za), (xc, zc) = xs[i], xs[i + 1]
        b.poly(BD, [(xa, y0, za), (xc, y0, zc), (xc, y1, zc), (xa, y1, za)], normal=Vector(((xa + xc) / 2, 0, (za + zc) / 2 - zs + 3.0)))


def rib(b, xs, y, zs, w=0.3, d=0.16):
    """Transverse rib (brick) under a vault profile xs [(x, z)] at y."""
    for i in range(len(xs) - 1):
        (xa, za), (xc, zc) = xs[i], xs[i + 1]
        # rib section: the vault surface down by d
        def inward(x, z):
            return Vector((x, 0, z))
        pa, pc = Vector((xa, 0, za)), Vector((xc, 0, zc))
        tvec = (pc - pa).normalized()
        nvec = Vector((tvec.z, 0, -tvec.x))           # points away from the vault (down/inward)
        if nvec.z > 0:
            nvec = -nvec
        a0, c0 = pa + nvec * d, pc + nvec * d
        for (yy, ny) in ((y - w / 2, -1), (y + w / 2, 1)):
            b.poly(BR, [Vector((pa.x, yy, pa.z)), Vector((pc.x, yy, pc.z)), Vector((c0.x, yy, c0.z)), Vector((a0.x, yy, a0.z))], normal=(0, ny, 0))
        b.poly(BR, [Vector((a0.x, y - w / 2, a0.z)), Vector((c0.x, y - w / 2, c0.z)), Vector((c0.x, y + w / 2, c0.z)), Vector((a0.x, y + w / 2, a0.z))],
               normal=Vector((nvec.x, 0, nvec.z)))


def gallery(b):
    """Organ gallery over the west bay: boarded floor on a three-arch arcade, panelled parapet, organ."""
    B.slab(b, -NIX, NIX, NIW, GAL_Y, GAL_Z, 0.3, top=BOARDS, bottom=INN, col='wood')
    b.box(WOOD, B.ROOT_FRAME, -NIX, NIX, GAL_Y - 0.01, GAL_Y + 0.04, GAL_Z - 0.3, GAL_Z, skip='-y-x+x')
    # arcade under the gallery front (both faces plastered)
    ops = [dict(kind='open', u0=0.25, u1=2.45, zb=0.0, zs=2.45, r=0.95, fy=0.2, reveal_out=BR, reveal_in=BR, sill=STN, face_out=INN, face_in=INN),
           dict(kind='open', u0=2.85, u1=7.65, zb=0.0, zs=2.3, r=1.05, fy=0.2, reveal_out=BR, reveal_in=BR, sill=STN, face_out=INN, face_in=INN),
           dict(kind='open', u0=8.05, u1=10.25, zb=0.0, zs=2.45, r=0.95, fy=0.2, reveal_out=BR, reveal_in=BR, sill=STN, face_out=INN, face_in=INN)]
    wa = Wall(b, (-NIX, GAL_Y - 0.4), (NIX, GAL_Y - 0.4), 0.4, ops)
    wa.part(0, wa.L, 0.0, GAL_Z - 0.3, out=INN, inn=INN, caps=(False, False), top=False, in_from=0.0, out_from=0.0)
    wa.fill_arches(mat_out=INN, mat_in=INN)
    # parapet (panelled, with a moulded handrail)
    F = B.Frame((0, GAL_Y, 0), math.pi)          # local -y = +y world (faces the nave)
    b.panel_grid(WOOD, F, -NIX, NIX, GAL_Z, GAL_Z + 0.95, -0.06, 0.0, 9, 1, 0.09, 0.09, inset=0.015)
    b.box(WOOD, F, -NIX, NIX, -0.1, 0.04, GAL_Z + 0.95, GAL_Z + 1.02)
    b.col('wood', F, -NIX, NIX, -0.1, 0.04, GAL_Z, GAL_Z + 1.02)
    # organ: case standing 1.1 m in front of the west wall (walkway behind), three pipe towers
    yb, yf = NIW + 1.15, NIW + 2.05
    z0 = GAL_Z
    b.box(WOOD, B.ROOT_FRAME, -2.3, 2.3, yb, yf, z0, z0 + 1.9)
    b.col('wood', B.ROOT_FRAME, -2.3, 2.3, yb, yf, z0, z0 + 1.9)
    Fo = B.Frame((0, yf, 0), math.pi)
    b.panel_grid(WOOD, Fo, -2.3, 2.3, z0 + 0.1, z0 + 1.75, -0.03, 0.0, 4, 1, 0.08, 0.08, inset=0.012, back=False)
    b.box(WOOD, B.ROOT_FRAME, -2.4, 2.4, yb - 0.05, yf + 0.08, z0 + 1.9, z0 + 2.05)
    # console (keys) and bench at the front
    b.box(WOOD, B.ROOT_FRAME, -0.7, 0.7, yf, yf + 0.35, z0 + 0.75, z0 + 0.82)
    b.box(CREAM, B.ROOT_FRAME, -0.62, 0.62, yf, yf + 0.18, z0 + 0.82, z0 + 0.86, skip='-y')
    B.bench(b, B.Frame((0, 0, z0)), 0.0, yf + 0.75, w=1.3)
    towers = [(-1.75, 0.55, 4.5), (0.0, 0.75, 5.6), (1.75, 0.55, 4.5)]
    for (cxp, hw, ztop) in towers:
        zt_ = z0 + ztop
        b.box(WOOD, B.ROOT_FRAME, cxp - hw, cxp + hw, yb + 0.1, yb + 0.65, z0 + 2.05, zt_, skip='-z')
        b.col('wood', B.ROOT_FRAME, cxp - hw, cxp + hw, yb + 0.1, yb + 0.65, z0 + 2.05, zt_)
        # crown: little gable with pinnacles
        pyramid(b, WOOD, cxp, yb + 0.38, zt_, zt_ + 0.6, hw * 0.9, sides=4, rot=0.0)
        np_ = 5 if hw > 0.6 else 4
        for i in range(np_):
            px = cxp - hw + 0.13 + (2 * hw - 0.26) * i / (np_ - 1)
            hgt = (zt_ - 0.35) - (z0 + 2.15) - abs(i - (np_ - 1) / 2) * 0.32
            b.cyl(GRY, (px, yb + 0.7, z0 + 2.12), (px, yb + 0.7, z0 + 2.2 + hgt), 0.065, segs=6, caps=(False, False))
    # flats between the towers
    for (xa, xb_) in ((-1.2, -0.75), (0.75, 1.2)):
        b.box(WOOD, B.ROOT_FRAME, xa, xb_, yb + 0.1, yb + 0.6, z0 + 2.05, z0 + 3.6, skip='-z')
        for i in range(3):
            px = xa + 0.08 + (xb_ - xa - 0.16) * i / 2
            b.cyl(GRY, (px, yb + 0.66, z0 + 2.12), (px, yb + 0.66, z0 + 3.3 - i * 0.12 * (1 if xa < 0 else -1) - 0.1), 0.045, segs=5, caps=(False, False))


def pews(b):
    """Pews either side of the central aisle (2.0 m), 16 rows at 1.0 m pitch."""
    for k in range(16):
        y = -8.2 + k * 1.0
        for s in (-1, 1):
            xa, xb = sorted((s * 1.0, s * 4.4))
            pew(b, xa, xb, y)


def stations(b):
    """Stations of the Cross: 14 small framed pictures with a cross on top, 7 on each side wall."""
    for s in (-1, 1):
        for yc in [WIN_Y[1] - 1.45, WIN_Y[1] + 1.45, WIN_Y[2] - 1.45, WIN_Y[2] + 1.45, WIN_Y[3] - 1.45, WIN_Y[3] + 1.45, WIN_Y[4] - 1.45]:
            if s < 0 and abs(yc - BAYS[3]) < 1.6:
                yc = BAYS[3] - 1.9 if yc < BAYS[3] else BAYS[3] + 2.6
            yaw = -math.pi / 2 if s > 0 else math.pi / 2
            F = B.Frame((s * NIX, yc, 0), yaw)      # local -y = into the nave
            b.box(OCH, F, -0.3, 0.3, -0.05, 0.0, 2.05, 2.85, skip='+y')
            b.fpoly(WOOD, F, [(-0.23, -0.052, 2.13), (0.23, -0.052, 2.13), (0.23, -0.052, 2.77), (-0.23, -0.052, 2.77)], (0, -1, 0))
            b.fpoly(OCH, F, [(-0.018, -0.03, 2.85), (0.018, -0.03, 2.85), (0.018, -0.03, 3.17), (-0.018, -0.03, 3.17)], (0, -1, 0))
            b.fpoly(OCH, F, [(-0.1, -0.03, 3.04), (0.1, -0.03, 3.04), (0.1, -0.03, 3.075), (-0.1, -0.03, 3.075)], (0, -1, 0))


def pew(b, xa, xb, y):
    """One pew (worshippers face +y): seat, sloped back with a book ledge, kneeler, carved ends."""
    F = B.ROOT_FRAME
    b.box(WOOD, F, xa + 0.06, xb - 0.06, y, y + 0.4, 0.42, 0.46, skip='-x+x')
    b.box(WOOD, F, xa + 0.06, xb - 0.06, y - 0.05, y, 0.46, 0.95, skip='-x+x')
    b.box(WOOD, F, xa + 0.06, xb - 0.06, y - 0.27, y - 0.05, 0.82, 0.85, skip='-x+x-z+y')
    for (x0, x1) in ((xa, xa + 0.06), (xb - 0.06, xb)):
        b.box(WOOD, F, x0, x1, y - 0.52, y + 0.42, 0.0, 0.98, skip='-z')
    b.col('wood', F, xa, xb, y - 0.27, y + 0.42, 0.0, 0.95)


def pulpit(b, xw, y):
    """Hexagonal pulpit on a post against the north wall, stair from the east, back board, sounding board."""
    cx, cy = xw + 0.72, y
    zf = 2.0
    a = 0.62
    # basket (hexagon, wall side open) and its tapering foot
    R = a / math.cos(math.pi / 6)
    pts = [Vector((cx + R * math.cos(k * math.pi / 3), cy + R * math.sin(k * math.pi / 3), 0)) for k in range(6)]
    for k in range(6):
        p, q = pts[k], pts[(k + 1) % 6]
        mid = (p + q) / 2
        if mid.x < cx - 0.4:
            continue
        nrm = Vector((mid.x - cx, mid.y - cy, 0))
        entrance = mid.y > cy + 0.4 and abs(mid.x - cx) < 0.2      # side facing the stair: open
        for (z0, z1, m) in (((zf - 0.1, zf + 1.0, WOOD), (zf + 1.0, zf + 1.08, CREAM)) if not entrance else ((zf - 0.1, zf, WOOD),)):
            b.poly(m, [Vector((p.x, p.y, z0)), Vector((q.x, q.y, z0)), Vector((q.x, q.y, z1)), Vector((p.x, p.y, z1))], normal=nrm)
        b.poly(WOOD, [Vector((p.x, p.y, zf - 0.1)), Vector((q.x, q.y, zf - 0.1)), Vector((cx, cy, zf - 0.75))], normal=Vector((nrm.x, nrm.y, -0.8)))
        if entrance:
            continue
        b.poly(WOOD, [Vector((p.x * 0.95 + cx * 0.05, p.y * 0.95 + cy * 0.05, zf + 1.08)), Vector((q.x * 0.95 + cx * 0.05, q.y * 0.95 + cy * 0.05, zf + 1.08)),
                      Vector((q.x * 0.88 + cx * 0.12, q.y * 0.88 + cy * 0.12, zf + 1.08)), Vector((p.x * 0.88 + cx * 0.12, p.y * 0.88 + cy * 0.12, zf + 1.08))], normal=(0, 0, 1))
    b.fpoly(BOARDS, B.ROOT_FRAME, [(p.x, p.y, zf) for p in pts], (0, 0, 1))
    b.box(WOOD, B.ROOT_FRAME, cx - 0.08, cx + 0.08, cy - 0.08, cy + 0.08, 0.0, zf - 0.7, skip='-z+z')
    b.box(WOOD, B.ROOT_FRAME, cx - 0.2, cx + 0.2, cy - 0.2, cy + 0.2, 0.0, 0.15, skip='-z')
    b.col('wood', B.ROOT_FRAME, cx - a, cx + a, cy - a, cy + a, zf - 0.3, zf)
    for k in range(6):
        p, q = pts[k], pts[(k + 1) % 6]
        mid = (p + q) / 2
        if mid.x < cx - 0.4 or (mid.y > cy + 0.4 and abs(mid.x - cx) < 0.2):
            continue
        L = (q - p).length
        Fb = B.Frame(mid, math.atan2(q.y - p.y, q.x - p.x))
        b.col('wood', Fb, -L / 2, L / 2, -0.05, 0.05, zf, zf + 1.05)
    b.col('wood', B.ROOT_FRAME, cx - 0.1, cx + 0.1, cy - 0.1, cy + 0.1, 0.0, zf - 0.3)
    # stair along the wall from the east (rises toward -y), entering the basket from the east side
    n = 11
    rise = zf / n
    going = 0.23
    Fs = B.Frame((xw + 0.72, cy + a + (n - 1) * going, 0), math.pi)   # local +y = -y world; top at the basket's open side
    B.stairs(b, Fs, -0.0, 0.62, 0.0, n, rise, going, 0.0, open_side='-x', tread=WOOD, side=WOOD, rail=WOOD)
    # back board on the wall and the sounding board (hexagonal canopy) with a little spire
    b.box(WOOD, B.ROOT_FRAME, xw, xw + 0.05, cy - 0.45, cy + 0.45, zf + 1.0, zf + 2.4, skip='-x')
    zc = zf + 2.4
    for k in range(6):
        p, q = pts[k], pts[(k + 1) % 6]
        mid = (p + q) / 2
        nrm = Vector((mid.x - cx, mid.y - cy, 0))
        sc = 1.2
        ps = Vector((cx + (p.x - cx) * sc, cy + (p.y - cy) * sc, 0))
        qs = Vector((cx + (q.x - cx) * sc, cy + (q.y - cy) * sc, 0))
        b.poly(WOOD, [Vector((ps.x, ps.y, zc)), Vector((qs.x, qs.y, zc)), Vector((qs.x, qs.y, zc + 0.22)), Vector((ps.x, ps.y, zc + 0.22))], normal=nrm)
        b.poly(CREAM, [Vector((ps.x, ps.y, zc)), Vector((cx, cy, zc)), Vector((qs.x, qs.y, zc))], normal=(0, 0, -1))
    pyramid(b, WOOD, cx, cy, zc + 0.22, zc + 1.2, a * 1.2 * math.cos(math.pi / 6), sides=6, rot=-math.pi / 6)
    cross(b, cx, cy, zc + 1.2, 0.35, 0.2, t=0.035, mat=CREAM)


def retable(b, xc, y, z0, w, h, depth=0.3, yaw=0.0, painting=WOOD, body=CREAM, gilt=OCH):
    """Neo-Gothic retable (altar piece) in the usual white and gold: predella, central pointed panel with a
    (dark) painting in a gilt frame, side wings, gilt pinnacles, crowning gable with a cross."""
    F = B.Frame((xc, y, 0), yaw)
    hw = w / 2
    b.box(body, F, -hw, hw, 0.0, depth, z0, z0 + 0.45)
    b.box(gilt, F, -hw - 0.02, hw + 0.02, -0.02, depth, z0 + 0.4, z0 + 0.45, skip='+y')
    cw = hw * 0.55
    zc = z0 + 0.45
    zs = zc + h * 0.55
    r = cw * 1.25
    b.box(body, F, -cw, cw, 0.03, depth, zc, zs + r * 0.2, skip='-z')
    outline = _outline(-cw, cw, zc, zs, r, 6)
    fpoly2(b, body, F, outline, 0.03, -1)
    frame = _outline(-cw + 0.06, cw - 0.06, zc + 0.05, zs, r - 0.08, 6)
    fpoly2(b, gilt, F, frame, 0.025, -1)
    inner = _outline(-cw + 0.12, cw - 0.12, zc + 0.1, zs, r - 0.16, 6)
    fpoly2(b, painting, F, inner, 0.02, -1)
    for s in (-1, 1):
        x0, x1 = sorted((s * cw, s * hw))
        b.box(body, F, x0, x1, 0.05, depth, zc, zc + h * 0.48)
        wing = _outline(x0 + 0.06, x1 - 0.06, zc + 0.07, zc + h * 0.48 - (x1 - x0) * 0.55, (x1 - x0) * 0.42, 4)
        fpoly2(b, gilt, F, wing, 0.045, -1)
        fpoly2(b, painting, F, _outline(x0 + 0.1, x1 - 0.1, zc + 0.11, zc + h * 0.48 - (x1 - x0) * 0.55, (x1 - x0) * 0.36, 4), 0.04, -1)
        for xp in (s * cw, s * hw):
            pp = F.p(xp, 0.1, 0)
            pinnacle(b, pp.x, pp.y, zc, zc + h * (0.66 if xp == s * cw else 0.5), zc + h * (0.82 if xp == s * cw else 0.62), 0.12, mat=body, cap=gilt,
                     rot=yaw, finial=False)
    # crowning gable with a gilt edge
    zg = zs + r * 0.2
    gp = [(-cw, zg), (cw, zg), (0.0, zg + h * 0.35)]
    fpoly2(b, body, F, gp, 0.03, -1)
    gi = [(-cw + 0.14, zg + 0.05), (cw - 0.14, zg + 0.05), (0.0, zg + h * 0.35 - 0.16)]
    fpoly2(b, gilt, F, gi, 0.025, -1)
    pc = F.p(0, 0.15, 0)
    cross(b, pc.x, pc.y, zg + h * 0.35, 0.5, 0.3, t=0.04, mat=gilt, yaw=yaw)
    b.col('wood', F, -hw, hw, 0.0, depth, z0, zc + h * 0.48)


def altars(b):
    # high altar in the apse on a step: mensa, tabernacle, candlesticks, retable
    zp = CHF + 0.17
    yA0, yA1 = YC + 0.4, YC + 2.9
    b.box(BOARDS, B.ROOT_FRAME, -1.8, 1.8, yA0, yA1, CHF - 0.05, zp, skip='-z')
    b.col('wood', B.ROOT_FRAME, -1.8, 1.8, yA0, yA1, CHF - 0.05, zp)
    ym0, ym1 = YC + 1.35, YC + 2.2
    b.box(PW, B.ROOT_FRAME, -1.35, 1.35, ym0, ym1, zp, zp + 0.95)
    b.box(CREAM, B.ROOT_FRAME, -1.42, 1.42, ym0 - 0.07, ym1, zp + 0.95, zp + 1.02)
    b.col('brick', B.ROOT_FRAME, -1.35, 1.35, ym0, ym1, zp, zp + 1.02)
    zm = zp + 1.02
    b.box(OCH, B.ROOT_FRAME, -0.32, 0.32, ym1 - 0.5, ym1, zm, zm + 0.62)
    pyramid(b, OCH, 0.0, ym1 - 0.25, zm + 0.62, zm + 0.95, 0.3, sides=4)
    for x in (-1.1, -0.75, -0.45, 0.45, 0.75, 1.1):
        b.box(OCH, B.ROOT_FRAME, x - 0.03, x + 0.03, ym1 - 0.2, ym1 - 0.14, zm, zm + 0.45 + (0.1 if abs(x) < 0.6 else 0.0))
    retable(b, 0.0, ym1, zm, 2.9, 3.3)
    # side altars against the nave east wall either side of the chancel arch
    for s in (-1, 1):
        xc = s * 4.25
        b.box(PW, B.ROOT_FRAME, xc - 0.65, xc + 0.65, NIE - 0.85, NIE - 0.1, 0.17, 1.12)
        b.col('brick', B.ROOT_FRAME, xc - 0.65, xc + 0.65, NIE - 0.85, NIE - 0.1, 0.17, 1.12)
        retable(b, xc, NIE - 0.32, 1.12, 1.5, 2.2, depth=0.22, yaw=0.0)


# ================================================================================================
# Previews
# ================================================================================================
def previews(b, out, only=None):
    os.makedirs(out, exist_ok=True)
    cam, sun = B.preview_setup()
    tyc = (TY0 + NIW) / 2

    def S(name, loc, target, **k):
        if only and name not in only:
            return
        B.shot(cam, os.path.join(out, name + '.png'), loc, target, sun=sun, **k)

    S('34_front_left', (-30, -58, 16), (0, -2, 11), lens=30)
    S('34_front_right', (34, -52, 12), (0, -2, 11), lens=30)
    S('34_back_right', (32, 52, 16), (0, 0, 10), lens=30)
    S('34_back_left', (-34, 48, 12), (0, 0, 10), lens=30)
    S('far_300m', (-120, -270, 8), (0, 0, 14), lens=70)
    S('elev_front', (0, -80, 17.5), (0, 0, 17.5), ortho=48)
    S('elev_back', (0, 80, 17.5), (0, 0, 17.5), ortho=48)
    S('elev_south', (80, 0, 17.5), (0, 0, 17.5), ortho=50)
    S('elev_north', (-80, 0, 17.5), (0, 0, 17.5), ortho=50)
    S('close_portal', (-3.5, TY0 - 9, 2.6), (0, TY0, 3.2), lens=28)
    S('close_window', (NX + 5.5, WIN_Y[2] - 2.5, 4.4), (NX, WIN_Y[2], 5.0), lens=30)
    S('close_tower_top', (-9, TY0 - 12, 24), (0, tyc, 23.0), lens=35)
    S('close_belfry', (5, TY0 - 8, 17.5), (0, TY0, 17.5), lens=35)
    S('close_apse', (8, YA + 9, 4.5), (0, YA, 5.5), lens=28)
    S('close_sacristy', (-14, 20, 3.5), (SX0, 15, 3.0), lens=28)
    S('close_eaves', (NX + 4, NE - 6.5, 7.4), (NX, NE - 3, 8.6), lens=28)
    S('close_sygnaturka', (8, NE - 10, 18.5), (0, NIE - 1.9, 17.0), lens=40)
    S('close_side_door', (NX + 7, WIN_Y[0] - 3, 2.5), (NX, WIN_Y[0], 2.4), lens=28)
    # interiors
    S('int_nave_east', (0.0, GAL_Y + 1.0, 1.7), (0.0, YC, 3.0), lens=18)
    S('int_nave_west', (0.6, 8.5, 1.7), (0.0, NIW, 4.5), lens=18)
    S('int_from_gallery', (2.5, GAL_Y - 0.6, GAL_Z + 1.65), (0.0, YC, 2.5), lens=18)
    S('int_gallery', (4.2, GAL_Y - 0.4, GAL_Z + 1.7), (-1.0, NIW + 0.5, GAL_Z + 1.5), lens=16)
    S('int_vestibule', (1.4, TYI + 0.4, 1.7), (-1.0, NW, 2.4), lens=16)
    S('int_vestibule_up', (1.6, TYI + 0.6, 1.7), (-0.5, NW - 0.4, 4.6), lens=16)
    S('int_landing', (1.7, NW - 0.45, GAL_Z + 1.65), (-1.6, TYI, 2.0), lens=16)
    S('int_chancel', (1.5, NIE - 0.6, 2.2), (0.0, YC + 2.0, 3.0), lens=20)
    S('int_pulpit', (2.5, BAYS[3] + 4.5, 1.7), (-NIX, BAYS[3], 2.6), lens=20)
    S('int_sacristy', (-4.4, 13.3, CHF + 1.7), (-7.0, 16.8, CHF + 1.0), lens=16)
    S('int_vault', (0.0, -2.0, 1.7), (0.0, 6.0, 10.0), lens=18)
    if b.id.endswith('_damaged'):
        S('d_tower_holes', (-9.5, TY0 - 12, 10.5), (0, TY0, 10.5), lens=32)
        S('d_south_holes', (NX + 9, 1.0, 4.4), (NX, 1.0, 4.4), lens=30)
        S('d_north_hole', (-NX - 7, NE - 14.4 - 2, 4.2), (-NX, NE - 14.4, 4.8), lens=30)
        S('d_roof', (NX + 10, -2.0, 15.0), (0.0, -2.0, 10.0), lens=30)
        S('d_roof_close', (NX + 3.0, -6.0, 12.5), (2.0, -4.0, 10.5), lens=28)
        S('d_spire_tip', (-11, -25, 3.5), (-5.6, -18.2, 0.6), lens=30)
        S('d_aisle_s', (NIX - 0.4, -9.0, 1.7), (NIX - 0.6, 6.0, 3.5), lens=20)
        S('d_window_in', (-2.0, WIN_Y[2] - 1.0, 2.0), (NIX, WIN_Y[2], 5.0), lens=22)
        S('d_belfry_in', (0.0, TYI + 0.4, 16.6), (0.0, NIW, 17.5), lens=16)
    S('section_long', (-60, 0, 14), (0, 0, 14), ortho=46, clip=60 - 0.2, sun_shadow=False)
    S('plan_0', (0, -0.001, 60), (0, 0, 0), ortho=46, clip=60 - 2.0, sun_shadow=False, res=(1000, 1000))
    S('plan_gal', (0, -14, 60), (0, -14, 0), ortho=16, clip=60 - GAL_Z - 1.9, sun_shadow=False, res=(1000, 1000))
    if not only or 'colliders' in only or 'colliders_back' in only:
        cm = B.collider_meshes(b)
        hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(b.id + '_')]
        for o in hide:
            o.hide_render = True
        S('colliders', (-30, -58, 16), (0, -2, 11), lens=30)
        S('colliders_back', (32, 52, 16), (0, 0, 10), lens=30)
        S('colliders_plan', (0, -0.001, 60), (0, 0, 0), ortho=46, clip=60 - 2.5, sun_shadow=False, res=(1000, 1000))
        for o in hide:
            o.hide_render = False
        for o in cm:
            bpy.data.objects.remove(o)


import bpy  # noqa: E402

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    if damaged:
        _holes = B._damage_wall_holes

        def _count_holes(D, F, L, z0, z1, t, ops, clip, zlo, out, holes):
            r = _holes(D, F, L, z0, z1, t, ops, clip, zlo, out, holes)
            if isinstance(holes, list) and len(r) < len(holes):
                print(f'HOLE NOT PLACED at wall {F.o.x:.2f},{F.o.y:.2f} z {z0:.2f}-{z1:.2f}: {len(r)}/{len(holes)} {holes}')
            return r
        B._damage_wall_holes = _count_holes
    b = build(damaged)
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print(f'TRIS {sum(tris.values())} COLLIDERS {len(b.colliders)} DOORS {len(b.doors)} COVER {len(b.covers)}')
    else:
        B.export(b, budget=40000 if damaged else 25000)
    xs = [c.x + s * (abs(math.cos(yw)) * h.x + abs(math.sin(yw)) * h.y) for (_, c, h, yw) in b.colliders for s in (-1, 1)]
    ys = [c.y + s * (abs(math.sin(yw)) * h.x + abs(math.cos(yw)) * h.y) for (_, c, h, yw) in b.colliders for s in (-1, 1)]
    print(f'COLLIDER BOUNDS x {min(xs):.2f}..{max(xs):.2f} y {min(ys):.2f}..{max(ys):.2f}')
    if '--preview' in argv:
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        previews(b, argv[argv.index('--preview') + 1], only)
