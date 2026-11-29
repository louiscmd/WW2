"""pl_manor - Polish country manor house (dwor) of the classical type, as it stood in September 1939.

The commonest image of the Polish gentry seat between the Partitions and 1939 (Soplicowo in Pan Tadeusz,
Zelazowa Wola, Koszuty, Petrykozy): a long single-storey house of plastered brick on a raised plinth,
cream lime wash with white trim (corner pilasters, window surrounds with hood cornices, crowning cornice),
green panelled shutters, and a high broken "Polish" mansard roof with hipped ends, covered with wooden
shingles (gont), with dormers (lukarny) and plastered chimneys on the ridge. On the axis of the entrance
front a portico of four Tuscan columns carries an entablature and a triangular pediment with an oculus;
wide stone steps lead up to it. On the garden front a stone terrace with steps before the glazed garden
door of the salon, and above it a wide gabled dormer (facjata). A service door with steps in the east end.

Plan (double-bay house, spine wall on the ridge line; enfilade of doors):
  entrance front:  study (gabinet)   | hall (sien)  | dining room (jadalnia)
  garden front:    bedroom (sypialnia) | salon        | kitchen + pantry (kuchnia), service door
Every room has a tiled stove (the kitchen a tiled range) against the spine wall under four chimneys.

    blender -b --factory-startup --python tools/blender/buildings/pl_manor.py -- [--damaged [--seed n]] [--preview <dir>]
          [--only a,b] [--no-export]

--damaged builds and exports pl_manor_damaged (same footprint, front, doors and floor; see damage_spec()).

Frame: origin on the GROUND at the middle of the footprint (front toward -Y). Unlike the kit's lower houses
the ground floor of a manor is raised: the floor is FZ = 0.24 m above the origin (two 0.12 m risers up to
the portico, terrace and service door; the grey plinth band rises 0.66 m above the ground). The game sets the
origin on the highest terrain point under the footprint, so the plinth and steps stand on the ground. The
plinth, platforms and stair blocks reach 1.6 m below the floor, and every outside stair runs on below the
ground with seven more steps that come out on a sloping site, so the lowest step is never more than a stride
above the terrain. The raise is kept this small on purpose: the navigation grid treats any walkable box more
than 0.45 m above the terrain as an obstacle, and a higher floor would close the rooms to AI soldiers.
Everything is modelled with the floor at z = 0 and lifted by FZ at the end (lift()).
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402

ID = 'pl_manor'
W, D, T = 25.0, 12.0, 0.6          # outer footprint, wall thickness (old brick walls, plastered)
FZ = 0.24                          # ground floor above the outside ground (origin): two 0.12 m risers
H = 4.0                            # floor to attic floor (top of the walls, cornice top)
SLAB = 0.35
CEIL = H - SLAB                    # 3.65 m rooms
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
SP_T = 0.4                         # spine wall (load-bearing, under the ridge, y = 0)
PX = 3.2                           # hall / salon side walls at x = +-PX (0.3 m)
PT = 0.3
XD = 7.5                           # spine doors study-bedroom and dining-kitchen at x = +-XD
YDF, YDB = -1.7, 1.7               # side doors of the hall (front bay) and of the salon (back bay)
WALL = 'bld_plaster_cream'
TRIM = 'bld_plaster_white'
STONE = 'bld_stone_plinth'
ROOF = 'bld_roof_shingle'          # wooden shingles (gont)
AX = (5.5, 8.1, 10.7)              # window axes of the wings (both sides of the centre)
AXC = 2.3                          # windows beside the entrance / garden door (under the portico)
YS = 2.8                           # end-wall window / door axes at y = +-YS
# roof: broken (mansard) hipped roof, steep lower slope, flatter upper slope
PITCH, LOW, LOW_A, OVH, RTH = 27.0, 63.0, 1.15, 0.4, 0.12
CORN_P = 0.3                       # crowning cornice projection
# portico
PW = 3.7                           # half width of the entablature (outer face at x = +-PW)
PYF = -8.9                         # front face of the entablature (column axis 0.3 behind)
PCX = (1.2, 3.4)                   # column axes (both sides)
PCOL_H = 3.2                       # columns (base to abacus top) = architrave bottom
PCT = 4.15                         # portico cornice top
PPITCH = 25.0
RISE = FZ / 2                      # 0.12
BASE = -1.6                        # foundations, platforms and stair blocks reach down to here (floor level 0)
# outside stairs: one tread and the platform edge above the ground, seven more steps running on below it - buried on level ground,
# they come out on a slope (the game sets the origin on the highest ground point), so the lowest step is
# always within a stride of the terrain
STEPS_N = 8

UPH = 'bld_wood_paint'              # upholstery: green plush (the library's textile is the white of bed linen)
WIN = dict(kind='window', w=1.1, h=2.1, sill=0.8, storey=0, surround=TRIM, head=TRIM, shutters='bld_wood_paint',
           reveal_mat=TRIM, bars=2, transom=0.27)
DMG = None                          # the Damage while the battle-damaged variant (pl_manor_damaged) is built


def roof_proj():
    """The kit's roof clears a cornice of projection p by p*tan(upper pitch); a mansard's steep lower slope
    needs p*tan(lower pitch) plus the thicker vertical section of the steep slab: pass an equivalent p."""
    t_up, t_lo = math.tan(math.radians(PITCH)), math.tan(math.radians(LOW))
    need = CORN_P * t_lo + RTH / math.cos(math.radians(LOW)) + 0.02
    return (need - RTH / math.cos(math.radians(PITCH))) / t_up


def spec():
    front = [dict(kind='door', c=0.0, w=1.5, h=2.95, storey=0, fan=0.55, leaves=2, panels=(2, [1.0, 1.5, 0.8]), opens=(94, 90),
                  reveal_mat=TRIM)]
    back = [dict(kind='door', c=0.0, w=1.5, h=2.95, storey=0, fan=0.5, leaves=2, glazed=True, panels=(2, [0.7, 2.0]), opens=(90, 96),
                 reveal_mat=TRIM)]
    for sgn in (-1, 1):
        front.append(dict(WIN, c=sgn * AXC, shutters=None))
        back.append(dict(WIN, c=sgn * AXC, shutters=None))
        for a in AX:
            front.append(dict(WIN, c=sgn * a))
            back.append(dict(WIN, c=sgn * a))
    left = [dict(WIN, c=-YS), dict(WIN, c=YS)]
    right = [dict(WIN, c=-YS),
             dict(kind='door', c=YS, w=1.0, h=2.3, storey=0, leaves=1, panels=(1, [1.0, 1.0, 1.0]), open=80, reveal_mat=TRIM)]
    return dict(
        w=W, d=D, t=T, storeys=[H], slab=SLAB,
        wall=WALL, inner='bld_interior_plaster',
        plinth=dict(mat='bld_plaster_grey', top=0.42, proj=0.05),
        cornice=dict(mat=TRIM, proj=CORN_P),
        quoins=TRIM,
        roof=dict(kind='mansard_hip', pitch=PITCH, mansard=(LOW, LOW_A), overhang=OVH, thick=RTH, mat=ROOF,
                  fascia='bld_wood_planks', under='bld_wood_planks', proj=roof_proj(), downpipes=None),
        openings=dict(front=front, back=back, left=left, right=right),
        ground=dict(top='bld_floor_boards', regions=[((-PX + PT / 2, PX - PT / 2, IY0, -SP_T / 2), STONE),
                                                     ((PX + PT / 2, IX1, SP_T / 2, IY1), 'bld_brick_dark')]),
        floors=[],
        chimneys=[],
    )


# ------------------------------------------------------------------------------------------------
# geometry helpers the kit does not have (library materials only)
# ------------------------------------------------------------------------------------------------
def frustum(b, mat, p0, p1, r0, r1, segs=12, cap0=False, cap1=False):
    """Tapered cylinder (column shafts, echinus) from p0 (radius r0) to p1 (radius r1)."""
    p0, p1 = Vector(p0), Vector(p1)
    ax = (p1 - p0).normalized()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.95 else Vector((1, 0, 0))
    e1 = (up - ax * up.dot(ax)).normalized()
    e2 = ax.cross(e1)
    ring = [e1 * math.cos(2 * math.pi * i / segs) + e2 * math.sin(2 * math.pi * i / segs) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        q = [p0 + ring[i] * r0, p0 + ring[j] * r0, p1 + ring[j] * r1, p1 + ring[i] * r1]
        b.poly(mat, q, normal=(ring[i] + ring[j]))
    if cap0:
        b.poly(mat, [p0 + v * r0 for v in ring], normal=-ax)
    if cap1:
        b.poly(mat, [p1 + v * r1 for v in ring], normal=ax)


def beam(b, mat, p0, p1, w, h, up=(0, 0, 1)):
    """Rectangular member between two points (w across, h in the plane containing `up`)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = (p1 - p0)
    x = d.normalized()
    u = Vector(up)
    if abs(u.normalized().dot(x)) > 0.999:
        u = Vector((1, 0, 0)) if abs(x.x) < 0.9 else Vector((0, 1, 0))
    z = (u - x * u.dot(x)).normalized()
    y = z.cross(x)
    rot = Matrix((x, y, z)).transposed()
    b.obox(mat, (p0 + p1) / 2, (d.length, w, h), rot)


def lift(b, dz):
    """Raises everything (geometry, colliders, markers) by dz: the model is built with the floor at 0."""
    up = Vector((0.0, 0.0, dz))
    for plist in b.polys.values():
        for pts, _rot in plist:
            for p in pts:
                p.z += dz
    for plist in b.uvpolys.values():
        for pts, _uvs in plist:
            for p in pts:
                p.z += dz
    b.colliders = [(s, c + up, h, yaw) for (s, c, h, yaw) in b.colliders]
    b.doors = [p + up for p in b.doors]
    b.covers = [p + up for p in b.covers]


class RoofSection:
    """Height of the main roof's front/back slopes as a function of s = distance inward from the wall face
    (the slopes are straight along the facade between the hips), and the inverse."""

    def __init__(self, R):
        self.R = R
        self.prof = R['prof']
        self.z_edge = R['z_edge']

    def z(self, s):
        return self.R['top_at'](s + OVH)

    def s_at(self, z):
        ze = self.z_edge
        for (i0, h0), (i1, h1) in zip(self.prof, self.prof[1:]):
            if z <= ze + h1 + 1e-9:
                return i0 + (i1 - i0) * (z - ze - h0) / max(1e-9, h1 - h0) - OVH
        return self.prof[-1][0] - OVH

    @property
    def s_break(self):
        return self.prof[1][0] - OVH

    @property
    def z_break(self):
        return self.z_edge + self.prof[1][1]


def side_frame(side):
    """Facade frame: x along the facade (front: building x; back: -x), y = s inward, z up."""
    return B.Frame((0.0, Y0, 0.0), 0.0) if side == 'front' else B.Frame((0.0, Y1, 0.0), math.pi)


def roof_valley(rs, xa, za, xb, zb_, extra=0.05):
    """Back edge of a small roof plane that runs into the main slope: for its eave point (xa, za) and ridge
    point (xb, zb_) the points where they meet the main roof, plus the kink at the main roof's break."""
    pts = [(xa, rs.s_at(za) + extra, za)]
    zk = rs.z_break
    if za < zk < zb_:
        f = (zk - za) / (zb_ - za)
        pts.append((xa + (xb - xa) * f, rs.s_break + extra, zk))
    pts.append((xb, rs.s_at(zb_) + extra, zb_))
    return pts


def gable_roof(b, F, rs, xc, half, s_front, z_eave, pitch, thick=0.1, mat=ROOF, verge=TRIM, eave='bld_wood_planks', ridge=True):
    """Small gable roof (dormer, portico) with its ridge perpendicular to the facade (frame F, inward +y),
    from its front edge at s_front back into the main roof. half: horizontal half span to the eave lines.
    Returns the ridge height."""
    tp = math.tan(math.radians(pitch))
    z_r = z_eave + half * tp
    vt = thick / math.cos(math.radians(pitch))
    dn = Vector((0, 0, -vt))
    for sx in (-1, 1):
        xe = xc + sx * half
        back = roof_valley(rs, xe, z_eave, xc, z_r)
        top = [(xe, s_front, z_eave), (xc, s_front, z_r)] + list(reversed(back))
        P = [F.p(*p) for p in top]
        n = B._newell(P)
        b.poly(mat, P, normal=n if n.z > 0 else -n)
        Q = [p + dn for p in P]
        b.poly('bld_wood_planks', Q, normal=-n if n.z > 0 else n)
        # front (verge) edge and eave edge faces
        b.poly(verge, [P[0], P[1], Q[1], Q[0]], normal=F.dir(0, -1, 0))
        b.poly(eave, [P[0], P[-1], Q[-1], Q[0]], normal=F.dir(sx, 0, 0))
    if ridge:
        s_r = rs.s_at(z_r)
        b.cyl(mat, F.p(xc, s_front - 0.02, z_r - 0.02), F.p(xc, s_r, z_r - 0.02), 0.075, segs=4,
              arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))
    return z_r


def dormer(b, rs, side, xc, w, wins, h_front=1.35, pitch=38.0, s_front=0.0, oculus=False, wall_m=WALL):
    """Dormer (lukarna) standing on the steep lower slope of the mansard: plastered front wall with
    pilaster strips, cornice and a pediment-like gable, casement windows (wins: [(x offset, width,
    height, sill above the roof)]), cheeks down to the roof, a gable roof running back into the main roof,
    a curtain behind the glass. The roof is not cut (the attic is not enterable)."""
    F = side_frame(side)
    if DMG is not None and DMG.c:
        # a dormer standing where the roof has come down went with it
        for dx in (-w / 2 - 0.2, 0.0, w / 2 + 0.2):
            for ss in (-0.2, 0.8, 1.8):
                q = F.p(xc + dx, s_front + ss, 0.0)
                if DMG.roof_gone(q.x, q.y):
                    return
    zb = rs.z(s_front)
    ze = zb + h_front
    td = 0.16
    # front wall (its foot buried in the roof) with the window openings
    u0 = xc - w / 2
    ops = []
    for (dx, ww, hh, sill) in wins:
        a = xc + dx - ww / 2 - u0
        ops.append(B.Opening('window', a, a + ww, zb + sill, zb + sill + hh, reveal_mat=TRIM, frame_y=0.03))
    p0, p1 = F.p(xc - w / 2, s_front, 0), F.p(xc + w / 2, s_front, 0)
    Fw = B.wall(b, (p0.x, p0.y), (p1.x, p1.y), td, zb - 0.35, ze, ops, out=wall_m, inn='bld_interior_plaster',
                caps=(False, False), top=False, col=None)
    for o in ops:
        B.window(b, Fw, o.u0, o.u1, o.zb, o.zt, td, style='casement2', fy=0.03, bars=1, col=True, cover_z=None,
                 inner_sill=None, **({'damage': DMG} if DMG is not None else {}))
        # the attic room behind the glass: boarded back wall in shadow and two half-drawn curtains
        yb = td + 0.45
        b.fpoly('bld_wood_planks', Fw, [(o.u0 - 0.1, yb, o.zb - 0.1), (o.u1 + 0.1, yb, o.zb - 0.1),
                                        (o.u1 + 0.1, yb, o.zt + 0.1), (o.u0 - 0.1, yb, o.zt + 0.1)], (0, -1, 0))
        for k in (0, 1):
            a0, a1 = (o.u0 - 0.04, o.u0 + 0.2) if k == 0 else (o.u1 - 0.2, o.u1 + 0.04)
            b.fpoly('bld_textile', Fw, [(a0, td + 0.06, o.zb - 0.02), (a1, td + 0.06, o.zb - 0.02),
                                        (a1, td + 0.06, o.zt + 0.04), (a0, td + 0.06, o.zt + 0.04)], (0, -1, 0))
        for (a, nx) in ((o.u0 - 0.1, 1), (o.u1 + 0.1, -1)):
            b.fpoly('bld_interior_plaster', Fw, [(a, td, o.zb - 0.1), (a, yb, o.zb - 0.1), (a, yb, o.zt + 0.1), (a, td, o.zt + 0.1)], (nx, 0, 0))
        b.fpoly('bld_interior_plaster', Fw, [(o.u0 - 0.1, td, o.zt + 0.1), (o.u1 + 0.1, td, o.zt + 0.1), (o.u1 + 0.1, yb, o.zt + 0.1),
                                             (o.u0 - 0.1, yb, o.zt + 0.1)], (0, 0, -1))
        b.fpoly('bld_floor_boards', Fw, [(o.u0 - 0.1, td, o.zb - 0.1), (o.u0 - 0.1, yb, o.zb - 0.1), (o.u1 + 0.1, yb, o.zb - 0.1),
                                         (o.u1 + 0.1, td, o.zb - 0.1)], (0, 0, 1))
    # pilaster strips and the cornice over the front wall
    for sx in (-1, 1):
        xa = xc + sx * (w / 2) - (0.16 if sx > 0 else 0.0)
        b.box(TRIM, F, xa, xa + 0.16, s_front - 0.03, s_front, zb - 0.1, ze - 0.14, skip='+y-z+z')
    b.box(TRIM, F, xc - w / 2 - 0.05, xc + w / 2 + 0.05, s_front - 0.08, s_front + td, ze - 0.14, ze, skip='+y')
    # roof
    half = w / 2 + 0.14
    tp = math.tan(math.radians(pitch))
    z_eave = ze + 0.1
    s_roof = s_front - 0.14
    z_r = gable_roof(b, F, rs, xc, half, s_roof, z_eave, pitch)
    vt = 0.1 / math.cos(math.radians(pitch))
    # gable (tympanum) up to the roof underside, set back 0.02 behind the cornice
    zu = lambda dx: z_eave - vt + (half - abs(dx)) * tp  # noqa: E731
    g = [(xc - w / 2, ze), (xc + w / 2, ze), (xc + w / 2, zu(w / 2)), (xc, zu(0)), (xc - w / 2, zu(w / 2))]
    if oculus:
        zo = ze + (zu(0) - ze) * 0.42
        holed_face(b, wall_m, F, g, s_front, xc, zo, 0.26)
        ring_window(b, F, xc, s_front, zo, 0.26)
    else:
        b.fpoly(wall_m, F, [(x, s_front, z) for (x, z) in g], (0, -1, 0))
    # cheeks: outer and inner faces down to the roof surface (a chord under the concave mansard profile)
    for sx in (-1, 1):
        for (xx, nx) in ((xc + sx * w / 2, sx), (xc + sx * (w / 2 - td), -sx)):
            zt_c = zu(w / 2) if nx == sx else ze
            s_c = rs.s_at(zt_c) + 0.03
            pts = [(xx, s_front + (0 if nx == sx else td), zb - 0.08), (xx, s_front + (0 if nx == sx else td), zt_c), (xx, s_c, zt_c)]
            b.fpoly(wall_m if nx == sx else 'bld_interior_plaster', F, pts, (nx, 0, 0))
    b.col('brick', F, xc - w / 2, xc + w / 2, s_front, rs.s_at(ze), zb, ze)
    gable_cols(b, F, xc, half, s_front, rs.s_at(z_r), ze, z_r, 'wood', n=3 if w > 2 else 2)


def holed_face(b, mat, F, outline, y, xc, zc, r, segs=16, normal=(0, -1, 0)):
    """A convex facade polygon (outline: [(x, z)] in the plane y of frame F) with a round hole of radius r
    at (xc, zc): quads from the hole's edge out to the outline along rays from the centre, with the
    outline's corners inserted where they fall between two rays."""
    def ray_hit(a):
        dx, dz = math.cos(a), math.sin(a)
        best = None
        n = len(outline)
        for i in range(n):
            (x0, z0), (x1, z1) = outline[i], outline[(i + 1) % n]
            ex, ez = x1 - x0, z1 - z0
            den = dx * ez - dz * ex
            if abs(den) < 1e-9:
                continue
            t = ((x0 - xc) * ez - (z0 - zc) * ex) / den
            u = ((x0 - xc) * dz - (z0 - zc) * dx) / den
            if t > 0 and -1e-9 <= u <= 1 + 1e-9 and (best is None or t < best):
                best = t
        return (xc + dx * best, zc + dz * best)

    ang = lambda p: math.atan2(p[1] - zc, p[0] - xc) % (2 * math.pi)  # noqa: E731
    corners = sorted(outline, key=ang)
    for k in range(segs):
        a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
        h0 = (xc + math.cos(a0) * r, zc + math.sin(a0) * r)
        h1 = (xc + math.cos(a1) * r, zc + math.sin(a1) * r)
        t0, t1 = ray_hit(a0), ray_hit(a1)
        mid = [c for c in corners if a0 + 1e-9 < ang(c) < a1 - 1e-9]
        pts = [h0, h1, t1] + list(reversed(mid)) + [t0]
        b.fpoly(mat, F, [(x, y, z) for (x, z) in pts], normal)


def ring_window(b, F, xc, y, zc, r, segs=16, depth=0.3):
    """Round window (oculus) in an opening of radius r on a facade plane y of frame F (outside -y):
    moulded white ring in front, reveal, a glazed sash with a thin frame and a dark void behind."""
    def pt(rr, k, yy):
        a = 2 * math.pi * k / segs
        return (xc + math.cos(a) * rr, yy, zc + math.sin(a) * rr)
    ro, ri = r + 0.11, r
    for k in range(segs):
        b.fpoly(TRIM, F, [pt(ro, k, y - 0.05), pt(ro, k + 1, y - 0.05), pt(ri - 0.02, k + 1, y - 0.05), pt(ri - 0.02, k, y - 0.05)], (0, -1, 0))
        b.fpoly(TRIM, F, [pt(ro, k, y), pt(ro, k + 1, y), pt(ro, k + 1, y - 0.05), pt(ro, k, y - 0.05)])
        b.fpoly(TRIM, F, [pt(ri - 0.02, k, y - 0.05), pt(ri - 0.02, k + 1, y - 0.05), pt(ri - 0.02, k + 1, y + 0.08), pt(ri - 0.02, k, y + 0.08)])
        b.fpoly('bld_window_frame', F, [pt(ri - 0.02, k, y + 0.08), pt(ri - 0.02, k + 1, y + 0.08), pt(ri - 0.08, k + 1, y + 0.08),
                                        pt(ri - 0.08, k, y + 0.08)], (0, -1, 0))
    if DMG is None:                     # the blast took the glass of the oculi
        b.fpoly(B.GLASS, F, [pt(ri - 0.08, k, y + 0.09) for k in range(segs)], (0, -1, 0))
    b.fpoly('bld_iron', F, [pt(ri, k, y + depth) for k in range(segs)], (0, -1, 0))


# ------------------------------------------------------------------------------------------------
# portico, terrace, steps, chimneys, downpipes
# ------------------------------------------------------------------------------------------------
def column(b, x, y, h):
    """Tuscan column on a square plinth: torus base, shaft with entasis, necking, echinus, abacus."""
    m = TRIM
    b.box(m, b.F, x - 0.3, x + 0.3, y - 0.3, y + 0.3, 0.0, 0.13, skip='-z')
    frustum(b, m, (x, y, 0.13), (x, y, 0.17), 0.285, 0.285, segs=12)
    frustum(b, m, (x, y, 0.17), (x, y, 0.25), 0.285, 0.245, segs=12, cap1=True)
    zs = h - 0.32
    frustum(b, m, (x, y, 0.25), (x, y, 0.25 + (zs - 0.25) * 0.33), 0.225, 0.224, segs=12)
    frustum(b, m, (x, y, 0.25 + (zs - 0.25) * 0.33), (x, y, zs), 0.224, 0.19, segs=12)
    frustum(b, m, (x, y, zs), (x, y, zs + 0.05), 0.215, 0.215, segs=12, cap0=True)
    frustum(b, m, (x, y, zs + 0.05), (x, y, h - 0.13), 0.2, 0.2, segs=12)
    frustum(b, m, (x, y, h - 0.13), (x, y, h - 0.1), 0.2, 0.29, segs=12)
    b.box(m, b.F, x - 0.31, x + 0.31, y - 0.31, y + 0.31, h - 0.1, h, skip='+z')
    b.col('brick', b.F, x - 0.21, x + 0.21, y - 0.21, y + 0.21, 0.0, h)


# the top of the portico cornice rises 1 cm toward the wall: a flat top left the sweep no way to tell up from
# down and came out facing down (a see-through strip from above)
PCORNICE = [(0.0, 0.0), (0.04, 0.005), (0.04, 0.05), (0.1, 0.1), (0.18, 0.18), (0.27, 0.24), (0.3, 0.27), (0.3, 0.35), (0.0, 0.36)]


def portico(b, rs):
    F = b.F
    yc = PYF + 0.3                       # column axis
    # platform: stone slab with a nosing on a plastered base, reaching 1.0 m below the floor
    xp0, xp1, yp0 = -PW - 0.25, PW + 0.25, PYF - 0.25
    b.box('bld_plaster_grey', F, xp0 + 0.04, xp1 - 0.04, yp0 + 0.04, Y0, BASE, -0.14, skip='+y-z+z')
    b.box(STONE, F, xp0, xp1, yp0, Y0, -0.14, 0.0, skip='+y')
    b.col('concrete', F, xp0, xp1, yp0, Y0, BASE, 0.0)
    # wide steps across the front (two treads + the platform edge: three risers of 0.12 above the ground)
    B.steps(b, F, -PW + 0.2, PW - 0.2, yp0, STEPS_N, rise=RISE, going=0.38, z_top=-RISE, mat=STONE, depth=-BASE - RISE)
    # columns
    for sx in (-1, 1):
        for cx in PCX:
            column(b, sx * cx, yc, PCOL_H)
    # pilasters (antae) on the wall behind the outer columns
    for sx in (-1, 1):
        x = sx * PCX[1]
        b.box(TRIM, F, x - 0.26, x + 0.26, Y0 - 0.12, Y0, 0.0, 0.18, skip='+y-z')
        b.box(TRIM, F, x - 0.22, x + 0.22, Y0 - 0.07, Y0, 0.18, PCOL_H - 0.12, skip='+y-z+z')
        b.box(TRIM, F, x - 0.27, x + 0.27, Y0 - 0.12, Y0, PCOL_H - 0.12, PCOL_H, skip='+y')
    # entablature: architrave + frieze (front beam and the side beams back to the wall), cornice
    za, zf = PCOL_H, PCOL_H + 0.62
    b.box(TRIM, F, -PW, PW, PYF, PYF + 0.6, za, zf, skip='+z')
    for sx in (-1, 1):
        x0, x1 = (PW - 0.6, PW) if sx > 0 else (-PW, -PW + 0.6)
        b.box(TRIM, F, x0, x1, PYF + 0.6, Y0, za, zf, skip='-y+y+z')
        b.col('brick', F, x0, x1, PYF, Y0, za, PCT)
    b.col('brick', F, -PW, PW, PYF, PYF + 0.6, za, PCT)
    # fascia line between architrave and frieze
    b.box(TRIM, F, -PW - 0.02, PW + 0.02, PYF - 0.02, PYF + 0.6, za + 0.3, za + 0.34, skip='+y')
    B.sweep(b, TRIM, [(-PW, Y0), (-PW, PYF), (PW, PYF), (PW, Y0)], zf, [(o, dz * (PCT - zf) / 0.35) for (o, dz) in PCORNICE], caps=True)
    # ceiling of the portico (plaster, between the beams) and the closing strip above the side cornices
    b.fpoly(TRIM, F, [(-PW + 0.6, PYF + 0.6, za), (PW - 0.6, PYF + 0.6, za), (PW - 0.6, Y0, za), (-PW + 0.6, Y0, za)], (0, 0, -1))
    # pediment: tympanum, raking cornices, roof running back into the main roof
    tp = math.tan(math.radians(PPITCH))
    half = PW + 0.36
    z_eave = PCT + 0.12
    z_r = gable_roof(b, side_frame('front'), rs, 0.0, half, PYF - 0.36 - Y0, z_eave, PPITCH, thick=0.12, verge=TRIM)
    vt = 0.12 / math.cos(math.radians(PPITCH))
    zu = lambda x: z_eave - vt + (half - abs(x)) * tp  # noqa: E731
    yt = PYF + 0.08                      # tympanum face, set back behind the cornice
    zo = PCT + (zu(0.0) - 0.3 - PCT) * 0.4
    holed_face(b, TRIM, F, [(-PW, PCT), (PW, PCT), (0.0, zu(0.0) - 0.3)], yt, 0.0, zo, 0.3)
    # raking cornice: two mouldings under the roof's front edge
    for sx in (-1, 1):
        a = Vector((sx * (PW + 0.3), 0, PCT))
        c = Vector((0.0, 0, zu(0.0) - 0.02))
        for (y0_, y1_, dz0, dz1) in ((PYF - 0.3, PYF + 0.08, -0.12, 0.0), (PYF - 0.12, PYF + 0.08, -0.3, -0.12)):
            pa = Vector((a.x, (y0_ + y1_) / 2, 0))
            d = (c - a)
            n = Vector((-d.z, 0, d.x)).normalized() if sx < 0 else Vector((d.z, 0, -d.x)).normalized()
            if n.z < 0:
                n = -n
            zmid = (dz0 + dz1) / 2
            p0 = Vector((a.x, pa.y, a.z)) + n * zmid
            p1 = Vector((c.x, pa.y, c.z)) + n * zmid
            beam(b, TRIM, p0, p1, y1_ - y0_, dz1 - dz0, up=n)
    # closing strips under the side eaves (between the side cornices and the roof soffit)
    for sx in (-1, 1):
        x = sx * PW
        b.fpoly(TRIM, F, [(x, PYF, PCT), (x, Y0 - OVH, PCT), (x, Y0 - OVH, zu(PW) + 0.01), (x, PYF, zu(PW) + 0.01)], (sx, 0, 0))
    # wall lanterns beside the entrance door
    for sx in (-1, 1):
        lantern(b, sx * 1.18, Y0, 2.45)
    # oculus in the tympanum
    ring_window(b, F, 0.0, yt, zo, 0.3)
    # pediment / roof collider
    b.col('brick', F, -PW, PW, PYF - 0.3, Y0, PCT, z_eave)
    gable_cols(b, F, 0.0, half, PYF - 0.3, Y0, z_eave, z_r, 'brick', n=4)


def lantern(b, x, y_wall, z):
    """Wrought-iron wall lantern on a scrolled bracket (front wall, outside toward -y)."""
    m = 'bld_iron'
    yo = y_wall - 0.32
    b.box(m, b.F, x - 0.06, x + 0.06, y_wall - 0.02, y_wall, z - 0.15, z + 0.15, skip='+y')
    beam(b, m, (x, y_wall - 0.02, z + 0.08), (x, yo, z + 0.08), 0.025, 0.025)
    beam(b, m, (x, y_wall - 0.02, z - 0.12), (x, yo + 0.12, z + 0.06), 0.02, 0.02)
    # lantern: base, four corner posts, glass, roof
    zb, zt = z - 0.32, z + 0.02
    h = 0.09
    b.box(m, b.F, x - h - 0.02, x + h + 0.02, yo - h - 0.02, yo + h + 0.02, zb - 0.03, zb)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box(m, b.F, x + sx * h - 0.01, x + sx * h + 0.01, yo + sy * h - 0.01, yo + sy * h + 0.01, zb, zt, skip='-z+z')
    for (a, c, n) in (((x - h, yo - h), (x + h, yo - h), (0, -1, 0)), ((x + h, yo - h), (x + h, yo + h), (1, 0, 0)),
                      ((x + h, yo + h), (x - h, yo + h), (0, 1, 0)), ((x - h, yo + h), (x - h, yo - h), (-1, 0, 0))):
        b.poly(B.GLASS, [(a[0], a[1], zb), (c[0], c[1], zb), (c[0], c[1], zt), (a[0], a[1], zt)], normal=n)
    b.cyl('bld_window_frame', (x, yo, zb), (x, yo, zb + 0.12), 0.018, segs=4, caps=(False, True))
    tip = Vector((x, yo, zt + 0.12))
    for (a, c) in (((x - h - 0.03, yo - h - 0.03), (x + h + 0.03, yo - h - 0.03)), ((x + h + 0.03, yo - h - 0.03), (x + h + 0.03, yo + h + 0.03)),
                   ((x + h + 0.03, yo + h + 0.03), (x - h - 0.03, yo + h + 0.03)), ((x - h - 0.03, yo + h + 0.03), (x - h - 0.03, yo - h - 0.03))):
        pa, pc = Vector((a[0], a[1], zt)), Vector((c[0], c[1], zt))
        nn = B._newell([pa, pc, tip])
        b.poly(m, [pa, pc, tip], normal=nn if nn.z > 0 else -nn)


def terrace(b, sh):
    """Stone terrace before the garden door with steps down to the garden and iron railings."""
    Fb = sh['frames']['back']
    u = lambda x: X1 - x  # noqa: E731
    tw, td = 2.7, 2.2
    u0, u1 = u(tw), u(-tw)
    b.box('bld_plaster_grey', Fb, u0 + 0.04, u1 - 0.04, -td + 0.04, -0.05, BASE, -0.14, skip='+y-z+z')
    b.box(STONE, Fb, u0, u1, -td, -0.05, -0.14, 0.0, skip='+y')
    b.col('concrete', Fb, u0, u1, -td, 0.0, BASE, 0.0)
    B.steps(b, Fb, u(1.6), u(-1.6), -td, STEPS_N, rise=RISE, going=0.38, z_top=-RISE, mat=STONE, depth=-BASE - RISE)
    # railings on both sides and the front corners beside the steps
    for (a, c) in (((u0 + 0.06, -0.1), (u0 + 0.06, -td + 0.08)), ((u1 - 0.06, -0.1), (u1 - 0.06, -td + 0.08)),
                   ((u0 + 0.06, -td + 0.08), (u(1.7), -td + 0.08)), ((u(-1.7), -td + 0.08), (u1 - 0.06, -td + 0.08))):
        railing(b, Fb, a, c, 0.0, 0.9)


def railing(b, F, a, c, z, h):
    L = math.hypot(c[0] - a[0], c[1] - a[1])
    S = F.sub(a[0], a[1], 0, math.atan2(c[1] - a[1], c[0] - a[0]))
    b.box('bld_iron', S, 0, L, -0.025, 0.025, z + h - 0.04, z + h)
    b.box('bld_iron', S, 0, L, -0.01, 0.01, z + 0.08, z + 0.11, skip='-x+x')
    k = max(1, int(L / 0.13))
    for i in range(k + 1):
        xx = L * i / k
        b.box('bld_iron', S, xx - 0.01, xx + 0.01, -0.01, 0.01, z, z + h - 0.04, skip='-z+z')
    for xx in (0.0, L):
        b.box('bld_iron', S, xx - 0.03, xx + 0.03, -0.03, 0.03, z, z + h + 0.04)
    b.col('steel', S, 0, L, -0.03, 0.03, z, z + h)


def chimneys(b, rs, sh):
    z_r = sh['roof']['z_ridge']
    for x in (-5.6, -2.6, 2.6, 5.6):
        if DMG is not None and DMG.c and DMG.roof_gone(x, 0.0):
            continue
        B.chimney(b, x, 0.0, 0.62, 0.62, H, z_r + 0.75, mat=TRIM, top_mat='bld_plaster_grey', cap='bld_concrete')


def downpipes(b, sh):
    """Downpipes at the four corners from the hip roof's gutters to the ground (shoe at the plinth foot)."""
    R = sh['roof']
    gr = 0.075
    zg = R['z_edge'] - RTH / math.cos(math.radians(LOW)) * 0.45
    zpt = H - 0.75
    zg0 = -FZ + 0.06
    for sx in (-1, 1):
        for sy in (-1, 1):
            px = sx * (W / 2 - 0.2)
            yw = sy * (D / 2 + 0.1)
            ye = sy * (D / 2 + OVH + gr)
            if DMG is not None and DMG.c and DMG.in_collapse(px, yw, zpt):
                continue
            m = 'bld_roof_tin'
            b.cyl(m, (px, ye, zg - 0.03), (px, ye, zpt + 0.3), 0.05, segs=6, caps=(False, False))
            b.cyl(m, (px, ye, zpt + 0.3), (px, yw, zpt), 0.05, segs=6, caps=(False, False))
            b.cyl(m, (px, yw, zpt), (px, yw + sy * 0.01, zg0 + 0.2), 0.05, segs=6, caps=(False, False))
            b.cyl(m, (px, yw + sy * 0.01, zg0 + 0.2), (px, yw + sy * 0.25, zg0), 0.05, segs=6, caps=(False, True))
            for zz in (0.9, 2.6):
                b.box('bld_iron', b.F, px - 0.06, px + 0.06, min(yw, sy * D / 2), max(yw, sy * D / 2), zz, zz + 0.025, skip='-z')


def plinth_skirt(b):
    """The kit's plinth band starts 0.6 m below the floor; continue it down to BASE (1.24 m under the
    outside ground) so a sloping site never shows a gap."""
    pr = 0.05
    m = 'bld_plaster_grey'
    z0, z1 = BASE, -0.6
    b.box(m, b.F, X0 - pr, X1 + pr, Y0 - pr, Y0, z0, z1, skip='+y-z+z')
    b.box(m, b.F, X0 - pr, X1 + pr, Y1, Y1 + pr, z0, z1, skip='-y-z+z')
    b.box(m, b.F, X0 - pr, X0, Y0, Y1, z0, z1, skip='+x-z+z-y+y')
    b.box(m, b.F, X1, X1 + pr, Y0, Y1, z0, z1, skip='-x-z+z-y+y')
    # base of the walls under the outside ground on a slope: solid for bullets
    for (a0, a1, c0, c1) in ((X0, X1, Y0, Y0 + T), (X0, X1, Y1 - T, Y1), (X0, X0 + T, Y0 + T, Y1 - T), (X1 - T, X1, Y0 + T, Y1 - T)):
        b.col('brick', b.F, a0, a1, c0, c1, z0, -0.6)


def service_steps(b, sh):
    """Stone landing before the service door in the east end and a flight of steps down along the wall
    (keeps the house's footprint), with a small tin canopy on iron brackets over the door."""
    Fr = sh['frames']['right']
    uc = YS - Y0
    xa, xb = X1, X1 + 1.0
    ya, yb = YS - 0.7, YS + 0.6
    b.box(STONE, b.F, xa, xb, ya, yb, -0.14, 0.0, skip='-x')
    b.box('bld_plaster_grey', b.F, xa, xb - 0.04, ya + 0.04, yb, BASE, -0.14, skip='-x-z+z+y')
    b.col('concrete', b.F, xa, xb, ya, yb, BASE, 0.0)
    Fs = B.Frame((0.0, yb, 0.0), math.pi)          # steps run toward +y (the frame's -y)
    B.steps(b, Fs, -(xb - 0.05), -(xa + 0.05), 0.0, STEPS_N, rise=RISE, going=0.28, z_top=-RISE, mat=STONE, depth=-BASE - RISE)
    zc = 2.3 + 0.35
    b.box('bld_roof_tin', Fr, uc - 0.85, uc + 0.85, -0.9, -0.02, zc, zc + 0.05)
    for sx in (-1, 1):
        beam(b, 'bld_iron', Fr.p(uc + sx * 0.75, -0.02, zc - 0.55), Fr.p(uc + sx * 0.75, -0.85, zc), 0.03, 0.03, up=Fr.dir(1, 0, 0))
    b.col('steel', Fr, uc - 0.85, uc + 0.85, -0.9, 0.0, zc, zc + 0.05)


def exterior(b, sh, rs):
    portico(b, rs)
    terrace(b, sh)
    service_steps(b, sh)
    chimneys(b, rs, sh)
    downpipes(b, sh)
    plinth_skirt(b)
    # dormers: two on the entrance front, two and the wide facjata on the garden front
    for sx in (-1, 1):
        dormer(b, rs, 'front', sx * AX[1], 1.35, [(0.0, 0.72, 0.95, 0.22)])
        dormer(b, rs, 'back', sx * AX[1], 1.35, [(0.0, 0.72, 0.95, 0.22)])
    dormer(b, rs, 'back', 0.0, 4.9, [(-1.05, 0.8, 1.05, 0.25), (1.05, 0.8, 1.05, 0.25)], h_front=1.55, pitch=28.0, oculus=True)


# ------------------------------------------------------------------------------------------------
# interior
# ------------------------------------------------------------------------------------------------
def double_door(b, Fw, uc, wd, hd, t, z0=0.0, open_deg=88.0, swing=1):
    """Panelled double interior door (between hall and salon) with casings, both leaves open."""
    u0, u1 = uc - wd / 2, uc + wd / 2
    for yy, sg in ((0.0, -1), (t, 1)):
        y0, y1 = (yy - 0.025, yy) if sg < 0 else (yy, yy + 0.025)
        b.ring('bld_door', Fw, u0 - 0.1, u1 + 0.1, z0, z0 + hd + 0.1, 0.1, y0, y1, wb=1e-4, inner=False, outer=False,
               front=(sg < 0), back=(sg > 0))
        for xx, nx in ((u0 - 0.1, -1), (u1 + 0.1, 1)):
            b.fpoly('bld_door', Fw, [(xx, y0, z0), (xx, y1, z0), (xx, y1, z0 + hd + 0.1), (xx, y0, z0 + hd + 0.1)], (nx, 0, 0))
        b.box('bld_door', Fw, u0 - 0.14, u1 + 0.14, y0 - 0.02 * (1 if sg < 0 else 0), y1 + 0.02 * (1 if sg > 0 else 0),
              z0 + hd + 0.1, z0 + hd + 0.16)
    lw = wd / 2 - 0.006
    yb = t if swing > 0 else 0.0
    for k, (hx, base) in enumerate(((u0 + 0.004, 0.0), (u1 - 0.004, math.pi))):
        ang = math.radians(open_deg)
        LF = Fw.sub(hx, yb, 0, base + (swing * ang if k == 0 else -swing * ang))
        ys = (-0.045, 0.0) if (swing > 0) == (k == 0) else (0.0, 0.045)
        b.panel_grid('bld_door', LF, 0.0, lw, z0 + 0.01, z0 + hd - 0.01, ys[0], ys[1], 1, [1.0, 1.8, 0.9], 0.1, 0.09, inset=0.01)
        b.box('bld_iron', LF, lw - 0.16, lw - 0.06, ys[0] - 0.03, ys[1] + 0.03, z0 + 1.02, z0 + 1.05)


def _roll(b, S, mat, a, c, r, segs=8):
    """Upholstered roll (rounded arm top, seat front, back crest) between frame points a and c."""
    b.cyl(mat, S.p(*a), S.p(*c), r, segs=min(segs, 6), caps=(True, True))


def _turned_leg(b, S, x, y, z0, z1, r=0.028):
    """Turned wooden leg: tapered shaft with a collar."""
    frustum(b, 'bld_door', S.p(x, y, z0), S.p(x, y, z0 + (z1 - z0) * 0.7), r * 0.7, r, segs=5, cap0=True)
    frustum(b, 'bld_door', S.p(x, y, z0 + (z1 - z0) * 0.7), S.p(x, y, z1), r * 1.25, r * 1.1, segs=5)


def sofa(b, F, x, y, yaw=0.0, w=1.9, d=0.8):
    """Biedermeier sofa (kanapa): mahogany frame on turned legs, a buttoned seat with a rolled front edge,
    an upholstered back with a rolled crest, scrolled arms with padded rolls; faces -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    wd, tx = 'bld_door', UPH
    for sx in (-1, 1):
        for sy in (-1, 1):
            _turned_leg(b, S, sx * (w / 2 - 0.07), sy * (d / 2 - 0.07), 0.0, 0.17)
    b.box(wd, S, -w / 2, w / 2, -d / 2, d / 2, 0.16, 0.3)
    b.box(tx, S, -w / 2 + 0.1, w / 2 - 0.1, -d / 2 + 0.07, d / 2 - 0.16, 0.3, 0.44, skip='-z')
    _roll(b, S, tx, (-w / 2 + 0.1, -d / 2 + 0.07, 0.38), (w / 2 - 0.1, -d / 2 + 0.07, 0.38), 0.06)
    b.box(tx, S, -w / 2 + 0.05, w / 2 - 0.05, d / 2 - 0.16, d / 2, 0.3, 0.92, skip='-z+z')
    _roll(b, S, tx, (-w / 2 + 0.05, d / 2 - 0.08, 0.92), (w / 2 - 0.05, d / 2 - 0.08, 0.92), 0.08, segs=10)
    b.box(wd, S, -0.22, 0.22, d / 2 - 0.06, d / 2 + 0.005, 0.95, 1.06, skip='-z')
    for sx in (-1, 1):
        a0, a1 = (sx * w / 2 - 0.11, sx * w / 2) if sx > 0 else (sx * w / 2, sx * w / 2 + 0.11)
        b.box(wd, S, a0, a1, -d / 2, d / 2 - 0.02, 0.3, 0.6, skip='+z')
        # padded arm roll and the scrolled mahogany front of the arm below it
        _roll(b, S, tx, ((a0 + a1) / 2, -d / 2 + 0.02, 0.62), ((a0 + a1) / 2, d / 2 - 0.1, 0.62), 0.07)
        b.cyl(wd, S.p((a0 + a1) / 2, -d / 2 - 0.012, 0.62), S.p((a0 + a1) / 2, -d / 2 + 0.03, 0.62), 0.075, segs=7)
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, 1.0)


def armchair(b, F, x, y, yaw=0.0):
    """Upholstered armchair (fotel) on turned legs with rolled arms, seat edge and crest; faces -y."""
    S = F.sub(x, y, 0, yaw)
    w, d = 0.72, 0.72
    wd, tx = 'bld_door', UPH
    for sx in (-1, 1):
        for sy in (-1, 1):
            _turned_leg(b, S, sx * 0.29, sy * 0.29, 0.0, 0.21, r=0.026)
    b.box(wd, S, -w / 2, w / 2, -d / 2, d / 2, 0.2, 0.3)
    b.box(tx, S, -w / 2 + 0.08, w / 2 - 0.08, -d / 2 + 0.06, d / 2 - 0.14, 0.3, 0.44, skip='-z')
    _roll(b, S, tx, (-w / 2 + 0.08, -d / 2 + 0.06, 0.38), (w / 2 - 0.08, -d / 2 + 0.06, 0.38), 0.06)
    b.box(tx, S, -w / 2 + 0.04, w / 2 - 0.04, d / 2 - 0.14, d / 2, 0.3, 0.92, skip='-z+z')
    _roll(b, S, tx, (-w / 2 + 0.04, d / 2 - 0.07, 0.92), (w / 2 - 0.04, d / 2 - 0.07, 0.92), 0.07, segs=10)
    # carved crest over the back
    b.box(wd, S, -0.15, 0.15, d / 2 - 0.05, d / 2 + 0.005, 0.95, 1.05, skip='-z')
    for sx in (-1, 1):
        a0, a1 = (sx * w / 2 - 0.09, sx * w / 2) if sx > 0 else (sx * w / 2, sx * w / 2 + 0.09)
        b.box(wd, S, a0, a1, -d / 2, d / 2 - 0.02, 0.3, 0.58, skip='+z')
        _roll(b, S, tx, ((a0 + a1) / 2, -d / 2 + 0.02, 0.6), ((a0 + a1) / 2, d / 2 - 0.08, 0.6), 0.06)
        b.cyl(wd, S.p((a0 + a1) / 2, -d / 2 - 0.012, 0.6), S.p((a0 + a1) / 2, -d / 2 + 0.03, 0.6), 0.065, segs=7)
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, 1.0)


def round_table(b, F, x, y, r=0.5, h=0.74):
    p = F.p(x, y, 0)
    b.cyl('bld_door', (p.x, p.y, h - 0.04), (p.x, p.y, h), r, segs=12)
    b.cyl('bld_door', (p.x, p.y, 0.12), (p.x, p.y, h - 0.04), 0.06, segs=6, caps=(False, False))
    for k in range(3):
        a = k * 2 * math.pi / 3
        beam(b, 'bld_door', (p.x, p.y, 0.12), (p.x + math.cos(a) * 0.32, p.y + math.sin(a) * 0.32, 0.02), 0.06, 0.05)
    b.col('wood', F, x - r * 0.8, x + r * 0.8, y - r * 0.8, y + r * 0.8, 0.0, h)


def piano(b, F, x, y, yaw=0.0):
    """Grand piano (fortepian), mahogany: curved case outline, closed lid, three legs, keyboard toward -y
    of its frame, and a bench."""
    S = F.sub(x, y, 0, yaw)
    wd = 'bld_door'
    # outline (x across, y from the keyboard toward the tail)
    out = [(-0.74, 0.0), (0.74, 0.0), (0.74, 0.62), (0.6, 1.0), (0.3, 1.35), (0.12, 1.75), (-0.08, 1.95), (-0.4, 1.95),
           (-0.65, 1.7), (-0.74, 1.2)]
    b.prism(wd, S, out, 0.62, 0.98, top=True, bottom=True)
    # keyboard (keys: white board, black sharps suggested by a dark strip) and the key bed
    b.box(wd, S, -0.74, 0.74, -0.32, 0.0, 0.66, 0.74)
    b.box('bld_window_frame', S, -0.7, 0.7, -0.3, -0.08, 0.74, 0.76, skip='-z')
    b.box('bld_iron', S, -0.7, 0.7, -0.08, -0.02, 0.74, 0.79, skip='-z')
    b.box(wd, S, -0.74, -0.68, -0.32, 0.0, 0.74, 0.84, skip='-z')
    b.box(wd, S, 0.68, 0.74, -0.32, 0.0, 0.74, 0.84, skip='-z')
    # music desk
    b.box(wd, S, -0.35, 0.35, 0.06, 0.09, 0.98, 1.24)
    for (lx, ly) in ((-0.62, -0.18), (0.62, -0.18), (-0.25, 1.75)):
        b.box(wd, S, lx - 0.05, lx + 0.05, ly - 0.05, ly + 0.05, 0.05, 0.62, skip='-z+z')
        b.box('bld_iron', S, lx - 0.04, lx + 0.04, ly - 0.04, ly + 0.04, 0.0, 0.05, skip='-z')
    b.box(wd, S, -0.12, 0.12, 0.25, 0.35, 0.02, 0.62, skip='-z+z')
    b.col('wood', S, -0.74, 0.74, -0.32, 1.95, 0.0, 1.0)
    # bench
    b.box(wd, S, -0.4, 0.4, -0.82, -0.5, 0.44, 0.5)
    b.box(UPH, S, -0.37, 0.37, -0.8, -0.52, 0.5, 0.53, skip='-z')
    for sx in (-1, 1):
        b.box(wd, S, sx * 0.34 - 0.03, sx * 0.34 + 0.03, -0.8, -0.52, 0.0, 0.44, skip='-z+z')
    b.col('wood', S, -0.4, 0.4, -0.82, -0.5, 0.0, 0.5)


def upright_piano(b, F, x, y, yaw=0.0, w=1.45, d=0.6, h=1.32):
    """Upright piano (pianino), polished walnut, against a wall: plinth, case with panelled lower front,
    projecting key bed on two scrolled cheeks, keyboard with sharps, fall board, a music desk with
    candle brackets, a moulded top with a framed photograph and a vase, and a stool. Front toward -y of
    its frame (the back stands at +d/2)."""
    S = F.sub(x, y, 0, yaw)
    wd = 'bld_door'
    yf = -d / 2 + 0.22                       # upper case front (the key bed projects 0.22 m before it)
    # plinth, lower case with two panels (the pedal board in the middle), upper case
    b.box(wd, S, -w / 2 + 0.01, w / 2 - 0.01, yf - 0.02, d / 2, 0.0, 0.07, skip='-z')
    b.box(wd, S, -w / 2 + 0.03, w / 2 - 0.03, yf, d / 2, 0.07, 0.64, skip='-z+z-y')
    b.panel_grid(wd, S, -w / 2 + 0.03, w / 2 - 0.03, 0.09, 0.62, yf - 0.015, yf, 2, 1, 0.07, 0.06, inset=0.008, back=False)
    for (px, pw) in ((-0.07, 0.035), (0.07, 0.035)):
        b.box('bld_iron', S, px - pw / 2, px + pw / 2, yf - 0.1, yf - 0.015, 0.05, 0.075)
    b.box(wd, S, -w / 2 + 0.03, w / 2 - 0.03, yf, d / 2, 0.82, h - 0.06, skip='-z+z-y')
    b.panel_grid(wd, S, -w / 2 + 0.06, w / 2 - 0.06, 0.92, h - 0.08, yf - 0.015, yf, 3, 1, 0.07, 0.07, inset=0.008, back=False)
    # side cheeks: full depth to the key bed, scrolled at the front (key bed supports)
    for sx in (-1, 1):
        a0, a1 = (w / 2 - 0.035, w / 2) if sx > 0 else (-w / 2, -w / 2 + 0.035)
        b.box(wd, S, a0, a1, yf, d / 2, 0.0, h - 0.04, skip='-z')
        b.box(wd, S, a0, a1, -d / 2, yf, 0.62, 0.84)
        frustum(b, wd, S.p((a0 + a1) / 2, -d / 2 + 0.06, 0.07), S.p((a0 + a1) / 2, -d / 2 + 0.06, 0.62), 0.03, 0.04, segs=8, cap0=True)
        b.box(wd, S, a0 - 0.005, a1 + 0.005, -d / 2 + 0.01, -d / 2 + 0.11, 0.0, 0.07)
    # key bed, keys (white board, black sharps in groups of 2 and 3), the cheek blocks and fall board
    kx0, kx1 = -w / 2 + 0.035, w / 2 - 0.035
    b.box(wd, S, kx0, kx1, -d / 2, yf, 0.64, 0.7, skip='-z')
    b.box('bld_window_frame', S, kx0 + 0.05, kx1 - 0.05, -d / 2 + 0.01, yf - 0.03,
          0.7, 0.725, skip='-z')

    span = (kx1 - 0.05) - (kx0 + 0.05)
    nwhite = 36
    for k in range(nwhite - 1):
        if k % 7 in (2, 6):
            continue
        u = kx0 + 0.05 + span * (k + 1) / nwhite
        b.box('bld_iron', S, u - 0.0055, u + 0.0055, -d / 2 + 0.07, yf - 0.03, 0.725, 0.738, skip='-z+y-x+x')
    b.box(wd, S, kx0, kx0 + 0.05, -d / 2, yf, 0.7, 0.76, skip='-z')
    b.box(wd, S, kx1 - 0.05, kx1, -d / 2, yf, 0.7, 0.76, skip='-z')
    b.box(wd, S, kx0, kx1, yf - 0.03, yf, 0.7, 0.84, skip='-z')
    b.box(wd, S, kx0, kx1, yf - 0.1, yf, 0.84, 0.86)
    # music desk leaning on the upper front, two brass candle brackets
    b.box(wd, S, -0.36, 0.36, yf - 0.05, yf - 0.02, 0.88, 1.12)
    b.box(wd, S, -0.36, 0.36, yf - 0.09, yf - 0.02, 0.86, 0.88)
    for sx in (-1, 1):
        p0 = S.p(sx * 0.58, yf, 1.0)
        p1 = S.p(sx * 0.62, yf - 0.16, 1.0)
        beam(b, 'bld_iron', p0, p1, 0.015, 0.015)
        b.cyl('bld_iron', (p1.x, p1.y, 0.99), (p1.x, p1.y, 1.02), 0.03, segs=6, caps=(True, False))
        b.cyl('bld_window_frame', (p1.x, p1.y, 1.02), (p1.x, p1.y, 1.16), 0.011, segs=4, caps=(False, True))
    # moulded top
    b.box(wd, S, -w / 2 - 0.02, w / 2 + 0.02, yf - 0.03, d / 2 + 0.005, h - 0.06, h)
    # a framed photograph (on a little easel back) and a vase on the top
    q = S.sub(-0.35, yf + 0.12, h, 0.15)
    b.box('bld_door', q, -0.1, 0.1, -0.012, 0.0, 0.0, 0.25)
    b.box('bld_window_frame', q, -0.075, 0.075, -0.016, -0.012, 0.035, 0.215, skip='+y')
    b.box('bld_door', q, -0.012, 0.012, 0.0, 0.07, 0.0, 0.2, skip='-z')
    pv = S.p(0.4, yf + 0.16, h)
    frustum(b, 'bld_roof_tin', (pv.x, pv.y, h), (pv.x, pv.y, h + 0.16), 0.055, 0.075, segs=8, cap0=True)
    frustum(b, 'bld_roof_tin', (pv.x, pv.y, h + 0.16), (pv.x, pv.y, h + 0.24), 0.075, 0.035, segs=8)
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)
    # round piano stool on a turned pillar and three splayed feet (no collider)
    p = S.p(0.0, -d / 2 - 0.36, 0.0)
    b.cyl(UPH, (p.x, p.y, 0.47), (p.x, p.y, 0.52), 0.18, segs=12, caps=(False, True))
    b.cyl(wd, (p.x, p.y, 0.44), (p.x, p.y, 0.47), 0.19, segs=12, caps=(True, False))
    frustum(b, wd, (p.x, p.y, 0.1), (p.x, p.y, 0.44), 0.05, 0.035, segs=6)
    for k in range(3):
        a = k * 2 * math.pi / 3 + 0.3
        beam(b, wd, (p.x, p.y, 0.12), (p.x + math.cos(a) * 0.24, p.y + math.sin(a) * 0.24, 0.02), 0.04, 0.04)


def sideboard(b, F, x, y, yaw=0.0, w=1.8, d=0.55, h=1.0):
    """Sideboard (kredens): panelled cupboard with drawers, marble-like top, low gallery; front -y."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -w / 2, w / 2, -d / 2, d / 2, 0.08, h - 0.05, skip='-z-y')
    b.box(m, S, -w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2, 0.0, 0.08, skip='-z')
    b.panel_grid(m, S, -w / 2, w / 2, 0.08, h - 0.25, -d / 2 - 0.02, -d / 2, 3, 1, 0.07, 0.06, inset=0.008, back=False)
    b.panel_grid(m, S, -w / 2, w / 2, h - 0.25, h - 0.05, -d / 2 - 0.02, -d / 2, 3, 1, 0.04, 0.06, inset=0.006, back=False)
    b.box('bld_plaster_white', S, -w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.05, d / 2, h - 0.05, h)
    b.box(m, S, -w / 2, w / 2, d / 2 - 0.04, d / 2, h, h + 0.2, skip='-z')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def desk(b, F, x, y, yaw=0.0, w=1.5, d=0.8):
    """Writing desk with two drawer pedestals; the chair side is +y of its frame."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    h = 0.78
    b.box(m, S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, h - 0.04, h)
    b.box('bld_textile', S, -w / 2 + 0.12, w / 2 - 0.12, -d / 2 + 0.12, d / 2 - 0.12, h, h + 0.004, skip='-z')
    for sx in (-1, 1):
        a0, a1 = (w / 2 - 0.45, w / 2) if sx > 0 else (-w / 2, -w / 2 + 0.45)
        b.box(m, S, a0, a1, -d / 2, d / 2, 0.0, h - 0.04, skip='-z+z')
        b.panel_grid(m, S, a0, a1, 0.04, h - 0.06, d / 2, d / 2 + 0.015, 1, 3, 0.04, 0.04, inset=0.006, back=False)
    b.box(m, S, -w / 2 + 0.45, w / 2 - 0.45, -d / 2, -d / 2 + 0.03, 0.3, h - 0.04, skip='-z+z')
    # papers, a map and an inkstand
    b.box('bld_window_frame', S, -0.45, 0.1, -0.2, 0.18, h + 0.004, h + 0.008, skip='-z')
    b.box('bld_iron', S, 0.35, 0.5, -0.3, -0.18, h, h + 0.07, skip='-z')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def clock(b, F, x, y, yaw=0.0):
    """Long-case clock (zegar stojacy); dial toward -y."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -0.27, 0.27, -0.17, 0.17, 0.0, 0.32)
    b.box(m, S, -0.21, 0.21, -0.13, 0.13, 0.32, 1.55, skip='-z+z')
    b.box(m, S, -0.27, 0.27, -0.18, 0.17, 1.55, 2.1)
    b.box(m, S, -0.3, 0.3, -0.21, 0.19, 2.1, 2.22)
    p = S.p(0.0, -0.185, 1.82)
    b.cyl('bld_window_frame', (p.x, p.y, p.z), (p.x - S.uy.x * 0.01, p.y - S.uy.y * 0.01, p.z), 0.17, segs=10)
    b.box('bld_iron', S, -0.008, 0.008, -0.2, -0.19, 1.82, 1.95)
    b.box('bld_iron', S, -0.008, 0.07, -0.2, -0.19, 1.81, 1.83)
    b.col('wood', S, -0.27, 0.27, -0.17, 0.17, 0.0, 2.22)


def antlers(b, Fw, u, z, y=0.0):
    """Red-deer antlers on a carved plaque (hunting trophies in the hall of every manor). Wall frame, room +y."""
    b.box('bld_door', Fw, u - 0.12, u + 0.12, y, y + 0.03, z - 0.16, z + 0.08, skip='-y')
    base = Fw.p(u, y + 0.08, z)
    for sx in (-1, 1):
        o = Fw.dir(sx, 0, 0)
        up = Vector((0, 0, 1))
        inn = Fw.dir(0, 1, 0)
        p0 = base + o * 0.05
        p1 = p0 + o * 0.28 + up * 0.22 + inn * 0.06
        p2 = p1 + o * 0.12 + up * 0.38 + inn * 0.02
        p3 = p2 - o * 0.05 + up * 0.22
        # antler: weathered grey-brown (the planks' material), not the white of the window paint
        for (a, c, r) in ((p0, p1, 0.022), (p1, p2, 0.018), (p2, p3, 0.014)):
            beam(b, 'bld_wood_planks', a, c, r * 2, r * 2)
        for (s, L) in ((0.2, 0.17), (0.55, 0.15), (0.85, 0.12)):
            q = p0 + (p1 - p0) * s if s < 0.5 else p1 + (p2 - p1) * (s - 0.5) * 2
            beam(b, 'bld_wood_planks', q, q + inn * L * 0.8 + up * L * 0.5 - o * 0.03, 0.022, 0.022)


def picture(b, Fw, u, z, w=0.6, h=0.75, y=0.0, kind='portrait'):
    """Framed oil painting on a wall (wall frame, room at +y): 'portrait' (an ancestor in a dark coat on a
    brown ground: oval face, shoulders) or 'landscape' (fields under a pale sky)."""
    b.box('bld_door', Fw, u - w / 2, u + w / 2, y, y + 0.045, z - h / 2, z + h / 2, skip='-y+y')
    b.ring('bld_door', Fw, u - w / 2, u + w / 2, z - h / 2, z + h / 2, 0.075, y, y + 0.045, front=False, inner=False)
    b.ring('bld_window_frame', Fw, u - w / 2 + 0.075, u + w / 2 - 0.075, z - h / 2 + 0.075, z + h / 2 - 0.075, 0.012, y, y + 0.032,
           front=False, inner=False)
    x0, x1, z0, z1 = u - w / 2 + 0.087, u + w / 2 - 0.087, z - h / 2 + 0.087, z + h / 2 - 0.087
    yc = y + 0.03
    q = lambda a0, a1, c0, c1, yy: [(a0, yy, c0), (a1, yy, c0), (a1, yy, c1), (a0, yy, c1)]  # noqa: E731
    if kind == 'portrait':
        b.fpoly('bld_door', Fw, q(x0, x1, z0, z1, yc), (0, 1, 0))
        cx, cz = (x0 + x1) / 2, z0 + (z1 - z0) * 0.62
        rw, rh = (x1 - x0) * 0.17, (z1 - z0) * 0.14
        b.fpoly('bld_plaster_cream', Fw, [(cx + math.cos(a) * rw, yc + 0.002, cz + math.sin(a) * rh)
                                          for a in [2 * math.pi * k / 10 for k in range(10)]], (0, 1, 0))
        sw = (x1 - x0) * 0.42
        b.fpoly('bld_iron', Fw, [(cx - sw, yc + 0.002, z0), (cx + sw, yc + 0.002, z0), (cx + sw * 0.75, yc + 0.002, cz - rh * 1.6),
                                 (cx + rw * 0.6, yc + 0.002, cz - rh * 1.05), (cx - rw * 0.6, yc + 0.002, cz - rh * 1.05),
                                 (cx - sw * 0.75, yc + 0.002, cz - rh * 1.6)], (0, 1, 0))
        b.fpoly('bld_window_frame', Fw, [(cx - rw * 0.45, yc + 0.003, cz - rh * 1.05), (cx + rw * 0.45, yc + 0.003, cz - rh * 1.05),
                                         (cx, yc + 0.003, cz - rh * 1.9)], (0, 1, 0))
    else:
        zh = z0 + (z1 - z0) * 0.45
        b.fpoly('bld_window_frame', Fw, q(x0, x1, zh, z1, yc), (0, 1, 0))
        b.fpoly('bld_wood_paint', Fw, [(x0, yc, z0), (x1, yc, z0), (x1, yc, zh + (z1 - z0) * 0.06), (x0 + (x1 - x0) * 0.55, yc, zh),
                                       (x0, yc, zh + (z1 - z0) * 0.1)], (0, 1, 0))
        b.fpoly('bld_wood_planks', Fw, [(x0, yc + 0.002, z0), (x1, yc + 0.002, z0), (x1, yc + 0.002, z0 + (z1 - z0) * 0.18),
                                        (x0, yc + 0.002, z0 + (z1 - z0) * 0.3)], (0, 1, 0))


def drape(b, Fw, a_wall, a_win, z0, z_tie, z1, y0, folds=2, depth=0.09, mat=UPH):
    """A heavy curtain (portiera) hanging in rounded folds beside a window, tied back: a closed solid (folded
    front toward the room, flat back against the wall, edges and hem), so it reads from both sides and
    never has coincident double faces. a_wall: the outer edge (fixed), a_win: the edge at the window at the
    top; at the tie (z_tie) the cloth is gathered toward the wall, below it it flares out again to the hem.
    Wall frame, room toward +y, the back of the cloth at y0."""
    seg = folds * 3
    span = a_win - a_wall
    levels = [(z0, 0.74), (z_tie, 0.42), (z1, 1.0)]

    def row(z, f):
        out = []
        for i in range(seg + 1):
            s = i / seg
            dep = depth * (0.55 + 0.45 * (1.0 - f) / 0.58) * (0.5 - 0.5 * math.cos(2 * math.pi * s * folds))
            out.append((a_wall + span * f * s, y0 + 0.012 + dep, z))
        return out
    rows = [row(z, f) for (z, f) in levels]
    nrm_room = (0, 1, 0)
    for ra, rb in zip(rows, rows[1:]):
        for i in range(seg):
            q = [ra[i], ra[i + 1], rb[i + 1], rb[i]]
            P = [Fw.p(*p) for p in q]
            n = B._newell(P)
            if n.dot(Fw.dir(0, 1, 0)) < 0:
                q.reverse()
            b.fpoly(mat, Fw, q)
        # flat back against the wall and the two edges
        b.fpoly(mat, Fw, [(ra[0][0], y0, ra[0][2]), (ra[-1][0], y0, ra[-1][2]), (rb[-1][0], y0, rb[-1][2]), (rb[0][0], y0, rb[0][2])], (0, -1, 0))
        for k, sg in ((0, -1), (-1, 1)):
            b.fpoly(mat, Fw, [(ra[k][0], y0, ra[k][2]), ra[k], rb[k], (rb[k][0], y0, rb[k][2])],
                    (sg * (1 if span > 0 else -1), 0, 0))
    # hem
    r0 = rows[0]
    b.fpoly(mat, Fw, [(r0[0][0], y0, z0), (r0[-1][0], y0, z0)] + list(reversed(r0)), (0, 0, -1))
    # tie-back cord round the gathered waist
    rt = rows[1]
    b.box('bld_textile', Fw, min(rt[0][0], rt[-1][0]) - 0.005, max(rt[0][0], rt[-1][0]) + 0.005, y0, y0 + depth + 0.03,
          z_tie - 0.025, z_tie + 0.025, skip='-y')


def curtains(b, Fw, uc, w, zb, zt, t, keep_damaged=False):
    """Heavy drapes on both sides of a window on the inner wall face (wall frame: inner face at y = t),
    covering the edge of the opening at the top and tied back a little above the sill, hung from a moulded
    pelmet board. In the damaged variant only the salon's (keep_damaged) still hang: the rest were torn
    down and carried off with the other textiles (and the triangles go to the damage)."""
    if DMG is not None and not keep_damaged:
        return
    yi = t
    for sx in (-1, 1):
        a_wall = uc + sx * (w / 2 + 0.36)
        a_win = uc + sx * (w / 2 - 0.12)
        drape(b, Fw, a_wall, a_win, 0.03, zb + 0.35, zt + 0.25, yi + 0.02)
    b.box('bld_door', Fw, uc - w / 2 - 0.42, uc + w / 2 + 0.42, yi, yi + 0.16, zt + 0.25, zt + 0.4, skip='-y')
    b.box('bld_door', Fw, uc - w / 2 - 0.45, uc + w / 2 + 0.45, yi, yi + 0.19, zt + 0.4, zt + 0.44, skip='-y')


def room_cornice(b, x0, x1, y0, y1, z_ceil, mat=TRIM):
    """Coved plaster cornice round a room under the ceiling (path walked clockwise: the room on the right)."""
    prof = [(0.0, 0.0), (0.03, 0.012), (0.03, 0.05), (0.07, 0.085), (0.12, 0.15), (0.155, 0.21), (0.17, 0.25)]
    path = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
    if DMG is not None and DMG.c:
        for sub in DMG.trim_path(path, z_ceil - 0.25, closed=True):
            B.sweep(b, mat, sub, z_ceil - 0.25, prof)
        return
    B.sweep(b, mat, path, z_ceil - 0.25, prof, closed=True)


def chandelier(b, x, y, z_ceil, arms=6, r=0.38):
    """Brass/iron candle chandelier hanging from the ceiling: rod, hub, curved arms, candle cups, candles.
    The damaged variant has none (brought down by the shelling and carried off; also keeps it in budget)."""
    if DMG is not None:
        return
    m = 'bld_iron'
    zh = z_ceil - 0.85
    b.cyl(m, (x, y, z_ceil), (x, y, zh + 0.1), 0.012, segs=4, caps=(False, False))
    b.cyl(m, (x, y, z_ceil - 0.02), (x, y, z_ceil), 0.08, segs=8, caps=(True, False))
    frustum(b, m, (x, y, zh - 0.12), (x, y, zh), 0.02, 0.09, segs=8, cap1=True)
    frustum(b, m, (x, y, zh), (x, y, zh + 0.1), 0.09, 0.03, segs=8)
    for k in range(arms):
        a = 2 * math.pi * k / arms
        c, s = math.cos(a), math.sin(a)
        p0 = Vector((x + c * 0.07, y + s * 0.07, zh - 0.02))
        p1 = Vector((x + c * r * 0.7, y + s * r * 0.7, zh - 0.06))
        p2 = Vector((x + c * r, y + s * r, zh + 0.05))
        beam(b, m, p0, p1, 0.022, 0.022)
        beam(b, m, p1, p2, 0.022, 0.022)
        b.cyl(m, (p2.x, p2.y, zh + 0.05), (p2.x, p2.y, zh + 0.09), 0.035, segs=6, caps=(True, False))
        b.cyl('bld_window_frame', (p2.x, p2.y, zh + 0.09), (p2.x, p2.y, zh + 0.22), 0.012, segs=4, caps=(False, True))


def coat_rack(b, Fw, u0, u1, z, y=0.0, coats=2):
    """Wall coat rack in the hall: a board with pegs, a hat shelf, and coats hanging on it (room at +y)."""
    b.box('bld_door', Fw, u0, u1, y, y + 0.025, z - 0.07, z + 0.07, skip='-y')
    b.box('bld_door', Fw, u0, u1, y, y + 0.28, z + 0.25, z + 0.28, skip='-y')
    n = int((u1 - u0) / 0.22)
    for i in range(n):
        u = u0 + 0.11 + i * 0.22
        b.box('bld_iron', Fw, u - 0.012, u + 0.012, y + 0.025, y + 0.1, z - 0.012, z + 0.012, skip='-y')
    for k in range(coats):
        u = u0 + 0.35 + k * 0.5
        b.box('bld_iron' if k % 2 else 'bld_wood_paint', Fw, u - 0.2, u + 0.2, y + 0.03, y + 0.2, z - 1.05, z - 0.04)
        b.box('bld_iron' if k % 2 else 'bld_wood_paint', Fw, u - 0.12, u + 0.12, y + 0.03, y + 0.15, z - 0.04, z + 0.02)


def vitrine(b, F, x, y, yaw=0.0, w=1.1, d=0.45, h=2.0):
    """Glazed china cabinet (witryna): panelled base, glazed doors and sides, plates on shelves; front -y."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -w / 2, w / 2, -d / 2, d / 2, 0.0, 0.7, skip='-z-y')
    b.panel_grid(m, S, -w / 2, w / 2, 0.05, 0.7, -d / 2 - 0.02, -d / 2, 2, 1, 0.06, 0.06, inset=0.008, back=False)
    b.box(m, S, -w / 2, w / 2, d / 2 - 0.03, d / 2, 0.7, h - 0.08, skip='-z+z')
    for sx in (-1, 1):
        a0, a1 = (w / 2 - 0.04, w / 2) if sx > 0 else (-w / 2, -w / 2 + 0.04)
        b.box(m, S, a0, a1, -d / 2, d / 2 - 0.03, 0.7, h - 0.08, skip='-z+z')
    b.panel_grid(m, S, -w / 2, w / 2, 0.7, h - 0.08, -d / 2 - 0.02, -d / 2, 2, 1, 0.05, 0.05, fills=[['glass', 'glass']], back=False)
    for zz in (1.05, 1.45):
        b.box(m, S, -w / 2 + 0.04, w / 2 - 0.04, -d / 2, d / 2 - 0.03, zz, zz + 0.02, skip='-x+x+y')
        for k in range(4 if DMG is None else 0):        # the china was smashed or carried off
            px = -w / 2 + 0.2 + k * (w - 0.4) / 3
            p = S.p(px, d / 2 - 0.1, zz + 0.02)
            b.cyl('bld_window_frame', (p.x, p.y, p.z + 0.11), (p.x - S.uy.x * 0.012, p.y - S.uy.y * 0.012, p.z + 0.11), 0.11, segs=8)
    b.box(m, S, -w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.05, d / 2, h - 0.08, h)
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def bookcase(b, F, x, y, yaw=0.0, w=1.6, d=0.4, h=2.3, n=5, seed=1):
    """Glazed bookcase (biblioteka): plinth, carcass, shelves of books (runs of spines of varying height in
    leather colours), two glazed doors, cornice; front toward -y of its frame."""
    import random
    rnd = random.Random(seed)
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -w / 2, w / 2, -d / 2, d / 2, 0.12, h - 0.1, skip='-z+z-y')
    b.box(m, S, -w / 2 + 0.02, w / 2 - 0.02, -d / 2 + 0.01, d / 2, 0.0, 0.12, skip='-z')
    b.box(m, S, -w / 2 - 0.04, w / 2 + 0.04, -d / 2 - 0.05, d / 2, h - 0.1, h)
    cols = ('bld_door', 'bld_wood_paint', 'bld_roof_tin', 'bld_iron', 'bld_door', 'bld_roof_tin')
    ys0, ys1 = -d / 2 + 0.06, d / 2 - 0.05
    for k in range(n):
        z = 0.12 + (h - 0.25) * k / n
        b.box(m, S, -w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2, z, z + 0.025, skip='-x+x+y')
        zt = 0.12 + (h - 0.25) * (k + 1) / n
        xx = -w / 2 + 0.05
        while xx < w / 2 - 0.12:
            run = min(w / 2 - 0.05 - xx, 0.08 + rnd.random() * 0.3)
            mat = cols[int(rnd.random() * len(cols))]
            # two or three books of different height in the run
            parts = 1 + int(rnd.random() * 2.4)
            for j in range(parts):
                a0 = xx + run * j / parts
                a1 = xx + run * (j + 1) / parts - 0.004
                hb = (zt - z - 0.06) * (0.7 + 0.28 * rnd.random())
                b.box(mat, S, a0, a1, ys0, ys1, z + 0.025, z + 0.025 + hb, skip='-z+y-x+x' if j else '-z+y+x')
            xx += run + (0.01 if rnd.random() < 0.7 else 0.12)
    b.panel_grid(m, S, -w / 2, w / 2, 0.14, h - 0.12, -d / 2 - 0.02, -d / 2, 2, 1, 0.06, 0.05, fills=[['glass', 'glass']], back=False)
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def nightstand(b, F, x, y, yaw=0.0):
    S = F.sub(x, y, 0, yaw)
    b.box('bld_door', S, -0.22, 0.22, -0.2, 0.2, 0.0, 0.72)
    b.panel_grid('bld_door', S, -0.2, 0.2, 0.08, 0.68, -0.215, -0.2, 1, 1, 0.05, 0.05, inset=0.006, back=False)
    p = S.p(0.05, 0.0, 0.72)
    b.cyl('bld_window_frame', (p.x, p.y, 0.72), (p.x, p.y, 0.95), 0.025, segs=6, caps=(True, True))
    b.col('wood', S, -0.22, 0.22, -0.2, 0.2, 0.0, 0.72)


def crucifix(b, Fw, u, z, y=0.0):
    """Wooden crucifix on a wall (wall frame, the room is +y)."""
    b.box('bld_door', Fw, u - 0.025, u + 0.025, y, y + 0.03, z - 0.35, z + 0.15, skip='-y')
    b.box('bld_door', Fw, u - 0.14, u + 0.14, y, y + 0.03, z - 0.025, z + 0.025, skip='-y')
    b.box('bld_plaster_cream', Fw, u - 0.012, u + 0.012, y + 0.03, y + 0.045, z - 0.28, z + 0.0, skip='-y')


def barrel(b, F, x, y, r=0.3, h=0.8):
    p = F.p(x, y, 0)
    b.cyl('bld_wood_planks', (p.x, p.y, 0.0), (p.x, p.y, h), r, segs=10, caps=(False, True))
    for zz in (0.12, h - 0.14):
        b.cyl('bld_iron', (p.x, p.y, zz), (p.x, p.y, zz + 0.04), r + 0.008, segs=10, caps=(False, False))
    b.col('wood', F, x - r, x + r, y - r, y + r, 0.0, h)


def bucket_bench(b, F, x, y, yaw=0.0):
    """Low bench with two water buckets and a ladle."""
    S = F.sub(x, y, 0, yaw)
    b.box('bld_door', S, -0.45, 0.45, -0.2, 0.2, 0.5, 0.54)
    for sx in (-1, 1):
        b.box('bld_door', S, sx * 0.38 - 0.03, sx * 0.38 + 0.03, -0.17, 0.17, 0.0, 0.5, skip='-z+z')
        c = S.p(sx * 0.2, 0.0, 0.54)
        b.cyl('bld_iron', (c.x, c.y, 0.54), (c.x, c.y, 0.82), 0.14, segs=8, caps=(True, False))
    b.col('wood', S, -0.45, 0.45, -0.2, 0.2, 0.0, 0.82)


def washstand(b, F, x, y, yaw=0.0):
    S = F.sub(x, y, 0, yaw)
    b.box('bld_door', S, -0.45, 0.45, -0.25, 0.25, 0.0, 0.8, skip='-z')
    b.box('bld_plaster_white', S, -0.47, 0.47, -0.27, 0.25, 0.8, 0.83)
    p = S.p(0, -0.02, 0.83)
    b.cyl('bld_window_frame', (p.x, p.y, 0.83), (p.x, p.y, 0.93), 0.2, segs=10, caps=(False, False))
    b.cyl('bld_window_frame', (p.x, p.y, 0.835), (p.x, p.y, 0.835), 0.19, segs=10)
    b.box('bld_door', S, -0.45, 0.45, 0.21, 0.25, 0.83, 1.15, skip='-z')
    b.col('wood', S, -0.45, 0.45, -0.25, 0.25, 0.0, 0.93)


def chest(b, F, x, y, yaw=0.0, w=1.0, d=0.5, h=0.55):
    S = F.sub(x, y, 0, yaw)
    b.box('bld_door', S, -w / 2, w / 2, -d / 2, d / 2, 0.06, h - 0.06, skip='-z+z')
    b.box('bld_door', S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, h - 0.06, h)
    b.box('bld_door', S, -w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2 - 0.03, 0.0, 0.06, skip='-z')
    for sx in (-1, 1):
        b.box('bld_iron', S, sx * 0.3 - 0.025, sx * 0.3 + 0.025, -d / 2 - 0.022, -d / 2, 0.08, h, skip='+y-z')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def dresser(b, F, x, y, yaw=0.0, w=1.3):
    """Kitchen dresser: panelled base cupboard, glazed upper cabinet with plates; front toward -y."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    d0, d1 = 0.52, 0.36
    b.box(m, S, -w / 2, w / 2, -d0 / 2, d0 / 2, 0.0, 0.86, skip='-z-y')
    b.panel_grid(m, S, -w / 2, w / 2, 0.06, 0.86, -d0 / 2 - 0.02, -d0 / 2, 2, 1, 0.07, 0.06, inset=0.008, back=False)
    b.box(m, S, -w / 2 - 0.02, w / 2 + 0.02, -d0 / 2 - 0.04, d0 / 2, 0.86, 0.9)
    yb = d0 / 2 - d1
    # upper part: sides and back board from the worktop up (open shelf), glazed cabinet above
    for sx in (-1, 1):
        a0, a1 = (w / 2 - 0.05, w / 2 - 0.02) if sx > 0 else (-w / 2 + 0.02, -w / 2 + 0.05)
        b.box(m, S, a0, a1, yb, d0 / 2, 0.9, 1.25, skip='-z+z')
    b.box(m, S, -w / 2 + 0.05, w / 2 - 0.05, d0 / 2 - 0.02, d0 / 2, 0.9, 1.25, skip='-z+z+y')
    b.box(m, S, -w / 2 + 0.03, w / 2 - 0.03, yb, d0 / 2, 1.25, 2.1, skip='-y')
    b.panel_grid(m, S, -w / 2 + 0.03, w / 2 - 0.03, 1.25, 2.1, yb - 0.02, yb, 2, 1, 0.06, 0.05, fills=[['glass', 'glass']], back=False)
    b.box(m, S, -w / 2 - 0.01, w / 2 + 0.01, yb - 0.05, d0 / 2, 2.1, 2.18)
    b.box('bld_window_frame', S, -w / 2 + 0.1, w / 2 - 0.1, d0 / 2 - 0.05, d0 / 2 - 0.03, 1.32, 2.0, skip='+y')
    for k in range(3):
        p = S.p(-w / 2 + 0.28 + k * (w - 0.56) / 2, 0.0, 0.9)
        b.cyl('bld_iron', (p.x, p.y, 0.9), (p.x, p.y, 1.05), 0.07, segs=8, caps=(False, True))
    b.col('wood', S, -w / 2, w / 2, -d0 / 2, d0 / 2, 0.0, 2.18)


def interior(b, sh):
    """Rooms furnished as a manor of September 1939. The game's navigation grid is 2 m square and needs
    about 2.2 m of floor clear of anything taller than a footstool across a room for one row of walkable
    cells, and each window's firing position (COVER_, 1.0 m inside the window) needs about 1 m clear round
    it: the tall furniture stands against the walls (spine wall, partitions, end-wall corners), the middle
    of every room and the window bays stay free. Chairs and curtains have no colliders. The interior
    doorways get DOOR_ markers too, so the grid is kept open through them."""
    F = b.F
    Ff, Fb, Fl, Fr = (sh['frames'][k] for k in ('front', 'back', 'left', 'right'))
    # --- walls and doors --------------------------------------------------------------------------------
    sp = B.partition(b, IX0, 0.0, IX1, 0.0, 0.0, CEIL, t=SP_T, doors=[(-XD - IX0, 0.95, 2.35), (0.0 - IX0, 1.6, 2.75), (XD - IX0, 0.95, 2.35)])
    double_door(b, sp, -IX0, 1.6, 2.75, SP_T, open_deg=86, swing=1)
    B.interior_door(b, sp, -XD - IX0, wd=0.95, hd=2.35, t=SP_T, open_deg=88, swing=1, hinge='left')
    B.interior_door(b, sp, XD - IX0, wd=0.95, hd=2.35, t=SP_T, open_deg=88, swing=1, hinge='right')
    # DOOR_ markers in the double door and in the doorways between the hall / salon and the wings: the game
    # keeps its grid open along the axis pointing away from the footprint's middle, here across the walls
    # (the double door's marker sits 5 cm off the centre line so that axis is defined)
    b.door_marker(F, 0.0, 0.05)
    for sx in (-1, 1):
        x = sx * PX
        # front bay (hall | study / dining) and back bay (salon | bedroom / kitchen); u from the first point;
        # the leaves open into the wings
        pf = B.partition(b, x, IY0, x, -SP_T / 2, 0.0, CEIL, t=PT, doors=[(YDF - IY0, 1.0, 2.45)])
        pb = B.partition(b, x, SP_T / 2, x, IY1, 0.0, CEIL, t=PT, doors=[(YDB - SP_T / 2, 1.0, 2.45)])
        B.interior_door(b, pf, YDF - IY0, wd=1.0, hd=2.45, t=PT, open_deg=85, swing=(1 if sx < 0 else -1), hinge='left' if sx < 0 else 'right')
        B.interior_door(b, pb, YDB - SP_T / 2, wd=1.0, hd=2.45, t=PT, open_deg=85, swing=(1 if sx < 0 else -1), hinge='right' if sx < 0 else 'left')
        b.door_marker(F, x, YDF)
        b.door_marker(F, x, YDB)
    # wall faces as frames with the room at +y (u along the face)
    s_h = B.Frame((0.0, -SP_T / 2, 0.0), math.pi)          # spine, front-bay side (u = -x)
    s_s = B.Frame((0.0, SP_T / 2, 0.0), 0.0)               # spine, back-bay side (u = x)
    pl_c = B.Frame((-PX + PT / 2, 0.0, 0.0), -math.pi / 2)  # west partition, centre side (u = -y)
    pl_w = B.Frame((-PX - PT / 2, 0.0, 0.0), math.pi / 2)   # west partition, wing side (u = y)
    pr_c = B.Frame((PX - PT / 2, 0.0, 0.0), math.pi / 2)    # east partition, centre side (u = y)
    pr_w = B.Frame((PX + PT / 2, 0.0, 0.0), -math.pi / 2)   # east partition, wing side (u = -y)
    e_l = B.Frame((IX0, 0.0, 0.0), -math.pi / 2)            # west end wall (u = -y)
    e_r = B.Frame((IX1, 0.0, 0.0), math.pi / 2)             # east end wall (u = y)
    CX = PX - PT / 2                                        # inner faces of the hall / salon side walls
    WX = PX + PT / 2                                        # wing faces of the partitions

    # --- hall (sien): stone floor, stove, long-case clock, bench under a coat rack, antlers, console ------
    B.tiled_stove(b, F, 2.4, -SP_T / 2 - 0.32, yaw=0.0, w=0.7, d=0.6, h=2.6)
    clock(b, F, -2.65, -SP_T / 2 - 0.2, yaw=0.0)
    B.bench(b, F, -CX + 0.19, -3.9, w=1.5, yaw=math.pi / 2)
    b.col('wood', F, -CX + 0.02, -CX + 0.36, -4.65, -3.15, 0.0, 0.46)
    if DMG is None:                                         # looted from the damaged house
        coat_rack(b, pl_c, 3.25, 4.55, 1.75, coats=2)
        antlers(b, pl_c, 3.9, 2.45)
    B.table(b, F, CX - 0.24, -2.85, w=1.1, d=0.45, h=0.82, yaw=math.pi / 2)
    picture(b, pr_c, -2.85, 1.95, w=0.6, h=0.78)
    picture(b, s_h, 1.55, 2.0, w=0.55, h=0.7, kind='landscape')
    picture(b, s_h, -1.55, 2.0, w=0.55, h=0.7)
    chandelier(b, 0.0, -2.8, CEIL, arms=4, r=0.3)
    room_cornice(b, -CX, CX, IY0, -SP_T / 2, CEIL)
    # --- salon: upright piano, settee with a tea table and armchairs, stove, china cabinet, paintings -------
    upright_piano(b, F, 1.8, SP_T / 2 + 0.31, yaw=math.pi)
    sofa(b, F, CX - 0.37, 3.1, yaw=-math.pi / 2, w=1.5, d=0.7)
    round_table(b, F, 1.8, 3.25, r=0.4)
    armchair(b, F, 1.6, 2.45, yaw=math.pi - 0.25)
    armchair(b, F, 0.95, 3.55, yaw=math.pi / 2 + 0.35)
    B.tiled_stove(b, F, -2.45, SP_T / 2 + 0.32, yaw=math.pi, w=0.7, d=0.6, h=2.6)
    vitrine(b, F, -CX + 0.24, 2.9, yaw=math.pi / 2)
    picture(b, s_s, 1.8, 2.15, w=0.8, h=0.55, kind='landscape')
    picture(b, s_s, -1.35, 2.05, w=0.55, h=0.72)
    picture(b, pr_c, 3.1, 2.0, w=0.6, h=0.78, kind='landscape')
    picture(b, pl_c, -4.3, 2.0, w=0.8, h=0.6, kind='landscape')
    chandelier(b, 0.0, 2.9, CEIL)
    room_cornice(b, -CX, CX, SP_T / 2, IY1, CEIL)
    # --- study (gabinet), front west: bookcases, desk by the hall wall, armchairs at the stove, day bed --
    B.tiled_stove(b, F, -5.6, -SP_T / 2 - 0.32, yaw=0.0)
    bookcase(b, F, -10.2, -SP_T / 2 - 0.21, w=1.6, yaw=0.0, seed=11)
    bookcase(b, F, -8.6, -SP_T / 2 - 0.21, w=1.2, yaw=0.0, seed=12)
    bookcase(b, F, IX0 + 0.21, -4.5, w=1.6, yaw=math.pi / 2, seed=13)
    desk(b, F, -WX - 0.42, -3.9, yaw=math.pi / 2)
    B.chair(b, F, -WX - 1.15, -3.9, yaw=-math.pi / 2)
    if DMG is None:                                         # the damaged house: carried off (and triangles for the damage)
        armchair(b, F, -6.65, -SP_T / 2 - 0.48, yaw=0.3)
        armchair(b, F, -4.55, -SP_T / 2 - 0.48, yaw=-0.3)
    sofa(b, F, IX0 + 0.375, -1.2, yaw=math.pi / 2, w=1.4, d=0.75)
    picture(b, e_l, 1.2, 2.0, w=0.6, h=0.8)
    picture(b, s_h, 9.4, 2.75, w=0.7, h=0.5, kind='landscape')
    chandelier(b, -7.6, -2.8, CEIL, arms=4, r=0.3)
    room_cornice(b, IX0, -WX, IY0, -SP_T / 2, CEIL)
    # --- bedroom (sypialnia), back west: bed against the hall wall, wardrobes and a chest on the spine ----
    B.tiled_stove(b, F, -5.6, SP_T / 2 + 0.32, yaw=math.pi)
    B.bed(b, F, -WX - 1.0, 3.3, yaw=math.pi / 2, w=1.4)
    nightstand(b, F, -WX - 0.22, 4.27, yaw=-math.pi / 2)
    crucifix(b, pl_w, 3.3, 1.75)
    B.wardrobe(b, F, -11.2, SP_T / 2 + 0.3, yaw=math.pi, w=1.1)
    B.wardrobe(b, F, -9.6, SP_T / 2 + 0.3, yaw=math.pi, w=1.1)
    chest(b, F, -6.48, SP_T / 2 + 0.27, yaw=math.pi, w=0.9)
    washstand(b, F, IX0 + 0.26, 1.4, yaw=math.pi / 2)
    B.chair(b, F, IX0 + 0.85, 1.75, yaw=math.pi / 2 + 0.4)
    picture(b, e_l, -1.4, 2.1, w=0.5, h=0.65)
    picture(b, s_s, -6.48, 1.75, w=0.7, h=0.5, kind='landscape')
    room_cornice(b, IX0, -WX, SP_T / 2, IY1, CEIL)
    # --- dining room (jadalnia), front east: table pushed to the spine wall, sideboard, china cabinet ----
    B.tiled_stove(b, F, 5.6, -SP_T / 2 - 0.32, yaw=0.0)
    B.table(b, F, 9.5, -SP_T / 2 - 0.47, w=2.4, d=0.9)
    for cx in (8.8, 9.5, 10.2):
        B.chair(b, F, cx, -SP_T / 2 - 1.3, yaw=0.0)
    for cx in (6.8, 9.4):
        B.chair(b, F, cx, IY0 + 0.28, yaw=0.0)
    sideboard(b, F, IX1 - 0.28, -1.2, yaw=-math.pi / 2, w=1.5)
    vitrine(b, F, WX + 0.24, -3.9, yaw=math.pi / 2)
    picture(b, s_h, -9.5, 2.05, w=0.95, h=0.7, kind='landscape')
    if DMG is None:                                         # the east shell hole is here in the damaged variant
        picture(b, e_r, -1.2, 2.0, w=0.6, h=0.8)
    picture(b, pr_w, 3.9, 2.55, w=0.5, h=0.6, kind='landscape')
    chandelier(b, 7.6, -2.8, CEIL)
    room_cornice(b, WX, IX1, IY0, -SP_T / 2, CEIL)
    # --- kitchen, back east: tiled range with pots, dresser, shelves, table by the hall wall, barrels ------
    B.kitchen_range(b, F, 5.6, SP_T / 2 + 0.33, yaw=math.pi)
    for (px, r, ht) in ((5.3, 0.13, 0.2), (5.85, 0.1, 0.12)):
        b.cyl('bld_iron', (px, SP_T / 2 + 0.38, 0.84), (px, SP_T / 2 + 0.38, 0.84 + ht), r, segs=8, caps=(False, True))
    dresser(b, F, 9.9, SP_T / 2 + 0.27, yaw=math.pi)
    B.table(b, F, WX + 0.38, 3.5, w=1.2, d=0.75, yaw=math.pi / 2)
    B.chair(b, F, WX + 1.1, 3.1, yaw=math.pi / 2)
    B.chair(b, F, WX + 1.1, 3.9, yaw=math.pi / 2)
    B.shelves(b, F, IX1 - 0.2, 1.15, w=1.5, d=0.36, h=2.2, n=4, yaw=-math.pi / 2, seed=21)
    bucket_bench(b, F, IX1 - 0.22, 3.85, yaw=math.pi / 2)
    barrel(b, F, WX + 0.37, 4.98, r=0.3, h=0.8)
    barrel(b, F, WX + 1.0, 5.08, r=0.26, h=0.7)
    # --- curtains at the windows of the living rooms (not the hall and kitchen) -------------------------
    for sgn in (-1, 1):
        for a in AX:
            curtains(b, Ff, sgn * a - X0, 1.1, 0.8, 2.9, T)
            if sgn < 0:
                curtains(b, Fb, X1 - sgn * a, 1.1, 0.8, 2.9, T)
        curtains(b, Fb, X1 - sgn * AXC, 1.1, 0.8, 2.9, T, keep_damaged=True)
    for c in (-YS, YS):
        curtains(b, Fl, Y1 - c, 1.1, 0.8, 2.9, T)
    curtains(b, Fr, -YS - Y0, 1.1, 0.8, 2.9, T)


def place_covers(b, inset=1.0):
    """The kit puts a window's firing position 0.55 m inside the wall; move it to `inset` m from the inner
    face: still in the window bay (the window is 1.1 m wide, the sill 0.8 m high), but more often in a
    walkable cell of the game's 2 m navigation grid, and clear of the furniture along the walls."""
    out = []
    for p in b.covers:
        q = p.copy()
        if abs(p.y) > IY1 - 1.0:
            q.y = math.copysign(IY1 - inset, p.y)
        elif abs(p.x) > IX1 - 1.0:
            q.x = math.copysign(IX1 - inset, p.x)
        out.append(q)
    b.covers = out


def roof_colliders(b, rs):
    """Replaces the kit's roof colliders (0.35 m 'brick' terraces that stood up to 0.5 m proud of the steep
    slope and left the eaves bare) with wooden ones (shingles on boarding) that follow the mansard: thin
    bands on the steep lower slope, thinner ones on the flat upper slope, each sized to the roof surface at
    its mid height (within about 0.12 m of the visible roof), the lowest band reaching out over the eaves."""
    keep = [c for c in b.colliders if not (c[0] == 'brick' and c[1].z - c[2].z > H - 0.02)]
    zr = rs.R['z_ridge']
    bands = []
    for (za, zb_, n) in ((H, rs.z_break, 13), (rs.z_break, zr - 0.04, 20)):
        for k in range(n):
            bands.append((za + (zb_ - za) * k / n, za + (zb_ - za) * (k + 1) / n))
    for (z0, z1) in bands:
        s = rs.s_at(0.5 * (z0 + z1))
        hx, hy = W / 2 - s, D / 2 - s
        if hx > 0.2 and hy > 0.1:
            rects = [(-hx, hx, -hy, hy)]
            if DMG is not None and DMG.c:
                # the roof over the collapsed corner is gone: cut a stepped quarter disc (three rectangles
                # from the corner, a little inside the ragged edge of the visible hole) out of every band
                c = DMG.c
                sx, sy = (1 if c['x'] > 0 else -1), (1 if c['y'] > 0 else -1)
                for a in (math.radians(18), math.radians(45), math.radians(72)):
                    ex, ey = c['r'] * 0.92 * math.cos(a), c['r'] * 0.92 * math.sin(a)
                    xa, xb = sorted((c['x'] - sx * 1.0, c['x'] + sx * ex))
                    ya, yb = sorted((c['y'] - sy * 1.0, c['y'] + sy * ey))
                    rects = [q for r_ in rects for q in B._box_minus(r_, (xa, xb, ya, yb))]
            for (a0, a1, c0, c1) in rects:
                keep.append(('wood', Vector(((a0 + a1) / 2, (c0 + c1) / 2, 0.5 * (z0 + z1))),
                             Vector(((a1 - a0) / 2, (c1 - c0) / 2, 0.5 * (z1 - z0))), 0.0))
    b.colliders = keep


def gable_cols(b, F, xc, half, s0, s1, z_eave, z_r, surf, n=3):
    """Stepped colliders for a small gable (pediment, dormer) between its eave line and its ridge: n bands,
    each as wide as the gable at the band's mid height."""
    for k in range(n):
        z0 = z_eave + (z_r - z_eave) * k / n
        z1 = z_eave + (z_r - z_eave) * (k + 1) / n
        hw = half * (1.0 - (k + 0.5) / n)
        b.col(surf, F, xc - hw, xc + hw, s0, s1, z0, z1)


def mansard_break(b, rs):
    """The kick board at the break of the broken roof: a dark boarded ledge round the house where the steep
    lower slope meets the flat upper one, so the "Polish" mansard reads from eye level (the facjata's roof
    covers it on the garden axis)."""
    s = rs.s_break + 0.02
    zb = rs.z_break
    hx, hy = W / 2 - s, D / 2 - s
    path = [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)]
    prof = [(0.0, 0.0), (0.07, 0.03), (0.07, 0.14), (0.0, 0.16)]
    if DMG is not None and DMG.c:
        for sub in DMG.trim_path(path, zb + 0.3, closed=True):
            B.sweep(b, 'bld_wood_planks', sub, zb - 0.13, prof)
        return
    B.sweep(b, 'bld_wood_planks', path, zb - 0.13, prof, closed=True)


def shingle_uvs(b, narrow=2.0):
    """Maps the shingle texture with the shingles `narrow` times narrower across the slope than the
    library's square-looking default: long, narrow courses of split gont (4-8 cm wide, 20 cm to the
    weather)."""
    m = 'bld_roof_shingle'
    per = B.period(m)
    ou, ov = b.uv_off
    for pts, rot in b.polys.pop(m, []):
        U, V = B._uv_axes(B._newell(pts))
        uvs = []
        for p in pts:
            u, v = p.dot(U) / per * narrow + ou, p.dot(V) / per + ov
            uvs.append((v, -u) if rot else (u, v))
        b.uvpolys.setdefault(m, []).append((pts, uvs))


def tile_floor_colliders(b, size=3.0):
    """Splits the ground-floor slab collider into tiles of about `size` metres. The game's navigation grid
    tests each collider against the terrain height at its centre: on a gentle slope the tiles on the high
    side stay walkable for AI instead of the whole floor counting as one obstacle."""
    out = []
    for (surf, c, h, yaw) in b.colliders:
        if surf == 'concrete' and h.x > 4 and h.y > 4 and abs(c.z + h.z) < 1e-6 and abs(h.z - 0.3) < 1e-6:
            nx, ny = max(1, round(2 * h.x / size)), max(1, round(2 * h.y / size))
            for i in range(nx):
                for j in range(ny):
                    x0 = c.x - h.x + 2 * h.x * i / nx
                    y0 = c.y - h.y + 2 * h.y * j / ny
                    out.append((surf, Vector((x0 + h.x / nx, y0 + h.y / ny, c.z)), Vector((h.x / nx, h.y / ny, h.z)), yaw))
        else:
            out.append((surf, c, h, yaw))
    b.colliders = out


# ------------------------------------------------------------------------------------------------
# battle-damaged variant (pl_manor_damaged)
# ------------------------------------------------------------------------------------------------
DAMAGE_SEED = 55                    # checked by roof_clear(): no roof hole under a dormer or the portico roof


def damage_spec(seed=DAMAGE_SEED):
    """September 1939 on the Bzura: the manor was fought over and shelled. Shell holes in the walls, the
    shingle roof torn open (boarding and rafters showing, shingles and laths on the ground under the
    eaves), most of the glass gone, soot over the broken windows, plaster shot off, rubble along the walls,
    and the front left corner (the study) brought down by a hit. The portico, hall, salon, dining room,
    kitchen, bedroom and the garden and service doors stay as they were and enterable."""
    D = B.Damage('medium', seed=seed, collapse=False, holes=0.4, roof=0.35, roof_size=1.25, glass=0.85, scorch=0.4,
                 pocks=0.35, spalls=0.25, gutters=0.15, rubble=0, detail=0.3, inside=False)
    # the collapsed corner is set here (not by shell()) so its rubble is piled by collapse_heaps(): the kit's
    # heap carries red clay roof tiles, this roof was of wooden shingles
    D.set_collapse(X0, Y0, 1.25, H + 0.4, 4.3, floor=0.0, inner=(IX0, IX1, IY0, IY1), out=(-0.7071, -0.7071), wall=WALL,
                   heap=False)
    return D


def collapse_heaps(b, D):
    """Rubble of the collapsed front left corner (the study): a big heap of brick, plaster and charred
    roof timber spilling out over the corner, a lower one against the broken end wall, and the heap that
    fell in on the study floor. Built with the outside ground at the floor level (finish_damage lowers it)."""
    rng = B._rng(D.seed * 31 + 7)
    # spilled forward over the front: the footprint (from the intact colliders) reaches 13.5 m to the sides but
    # 12.2 m to the front, so the heap stays inside it and the variants swap on the same spot
    B.heap(b, X0 + 1.9, Y0 - 1.5, 2.6, 1.8, 1.2, rng, yaw=0.0, wall=WALL, chunks=26, timber=6, tiles=0)
    B.heap(b, X0, Y0 + 3.9, 1.5, 0.7, 0.55, rng, yaw=math.pi / 2, half=True, wall=WALL, chunks=10, timber=2, tiles=0)
    B.heap(b, IX0 + 1.25, IY0 + 1.2, 1.25, 1.05, 0.55, rng, yaw=0.4, z0=0.005, skirt=-0.01, wall='bld_interior_plaster',
           chunks=14, timber=4, tiles=0, inside=True)
    # plaster and brick knocked in by the hand-placed shell holes (SHELL_HOLES), clear of the furniture:
    # study (front, beside the desk) and bedroom (back, past the nightstand)
    for (x, y, yaw) in ((-4.5, IY0 + 0.32, 0.0), (-4.25, IY1 - 0.32, math.pi)):
        B.heap(b, x, y, 0.45, 0.3, 0.16, rng, yaw=yaw, half=True, z0=0.005, skirt=-0.01, wall='bld_interior_plaster',
               chunks=5, timber=0, tiles=0, col=None)


# Shell holes placed by hand (the kit's random ones found no room between the close-set windows and their
# shutters and ended up as slivers under the cornice): (u along the wall from its first corner, centre z,
# w, h). Front: the study wall just outside the portico; back: the bedroom wall beside the terrace;
# east end: the dining room between the window and the spine wall. The kit's inside spills are off
# (they would land in the furniture); collapse_heaps() piles the fallen plaster where the floor is free.
SHELL_HOLES = {
    'front': [(-3.78 - X0, 2.1, 0.6, 0.8)],
    'back': [(X1 + 3.75, 2.0, 0.66, 0.78)],
    'right': [(-0.8 - Y0, 2.3, 0.8, 0.8)],
}
# one hole forced into the front upper slope (seen from the drive); the other slopes keep the kit's count
ROOF_FORCE = {'front_upper': 1}
_WALL_LIB = B.wall
_SLOPE_LIB = B._damaged_slope


def _wall_holes(b, p0, p1, t, z0, z1, *a, **k):
    """building_lib.wall with the hand-placed shell holes of SHELL_HOLES on the outer walls (damaged only)."""
    if k.get('damage') is not None and k.get('holes') is None and abs(t - T) < 1e-6 and z0 < -0.5:
        key = (round(p0[0], 3), round(p0[1], 3), round(p1[0], 3), round(p1[1], 3))
        side = {(X0, Y0, X1, Y0): 'front', (X1, Y0, X1, Y1): 'right', (X1, Y1, X0, Y1): 'back'}.get(key)
        if side:
            k['holes'] = list(SHELL_HOLES[side])
    return _WALL_LIB(b, p0, p1, t, z0, z1, *a, **k)


def _slope_forced(b, pts, vthick, flags, damage, mat, under, fascia):
    """building_lib._damaged_slope with the number of roof holes of ROOF_FORCE on the named main slopes."""
    D = B.Damage.of(damage)
    n = B._newell(pts)
    area = n.length / 2 if n.length > 0 else 0.0
    key = None
    if mat == ROOF and area > 30 and n.length > 1e-9:
        nn = n.normalized()
        if nn.z < 0:
            nn = -nn
        key = ('front' if nn.y < -0.3 else 'back' if nn.y > 0.3 else 'end') + ('_upper' if nn.z > 0.7 else '_lower')
    if key in ROOF_FORCE:
        keep = D.p['roof']
        D.p['roof'] = ROOF_FORCE[key] * 40.0 / area * (1.0 + 1e-7)
        try:
            return _SLOPE_LIB(b, pts, vthick, flags, damage, mat, under, fascia)
        finally:
            D.p['roof'] = keep
    return _SLOPE_LIB(b, pts, vthick, flags, damage, mat, under, fascia)


_GUTTER_LIB = B._gutter_damaged      # the library's damaged gutter (replaced by a merged one while the damaged variant is built)


def _gutter_damaged_merged(b, D, gutters, pa, pc, gr):
    """Same as building_lib._gutter_damaged (same random draws, same pieces missing or hanging), but each
    unbroken stretch of gutter is drawn as one half-pipe instead of one per 1.6 m piece: on the manor's 77 m
    of eaves that saves about 900 triangles of the damaged variant's budget (after pl_barracks)."""
    rng = D.rng
    runs = []
    if D.c:
        L = (pc - pa).length
        k = max(2, int(L / 0.2))
        cur = None
        for i in range(k + 1):
            q = pa.lerp(pc, i / k)
            ok = D.z_break(q.x, q.y) > q.z + 0.3 and not D.roof_gone(q.x, q.y)
            if ok and cur is None:
                cur = q
            if (not ok or i == k) and cur is not None:
                end = q if ok else pa.lerp(pc, (i - 1) / k)
                if (end - cur).length > 0.3:
                    runs.append((cur, end))
                cur = None
    else:
        runs = [(pa, pc)]
    arc_ = (math.pi / 2, math.pi * 1.5)

    def pipe(p0, p1):
        b.cyl(gutters, p0, p1, gr, segs=6, arc=arc_, caps=(False, False))
        b.cyl(gutters, p0, p1, gr - 0.006, segs=6, arc=arc_, caps=(False, False), inside=True)
    for (ra, rc) in runs:
        L = (rc - ra).length
        d = (rc - ra) / L
        k = max(1, int(L / 1.6))
        start = None
        for s_ in range(k):
            a = ra + d * (L * s_ / k)
            c = ra + d * (L * (s_ + 1) / k)
            r = rng.random()
            if r < D.p['gutters'] * 0.3:
                if start is not None:
                    pipe(start, a)
                    start = None
                if r < D.p['gutters'] * 0.15:
                    D.add_spill('piece', what='gutter', x=(a.x + c.x) / 2, y=(a.y + c.y) / 2, dx=d.x, dy=d.y, L=(c - a).length, gr=gr,
                                mat=gutters)
                    continue
                ang = math.radians(10 + 30 * rng.random())
                piv, dirv = (a, d) if rng.random() < 0.5 else (c, -d)
                hang = (dirv * math.cos(ang) - Vector((0, 0, 1)) * math.sin(ang)).normalized()
                pipe(piv, piv + hang * (c - a).length)
                continue
            if start is None:
                start = a
        if start is not None:
            pipe(start, rc)


def _snapshot(b):
    return ({m: len(v) for m, v in b.polys.items()}, {m: len(v) for m, v in b.uvpolys.items()},
            len(b.colliders), len(b.doors), len(b.covers))


def _new_points(b, snap):
    pl, ul = snap[0], snap[1]
    for m, v in b.polys.items():
        for pts, _r in v[pl.get(m, 0):]:
            yield from pts
    for m, v in b.uvpolys.items():
        for pts, _u in v[ul.get(m, 0):]:
            yield from pts


def _rollback(b, snap):
    pl, ul, nc, nd, nv = snap
    for m in list(b.polys):
        del b.polys[m][pl.get(m, 0):]
    for m in list(b.uvpolys):
        del b.uvpolys[m][ul.get(m, 0):]
    del b.colliders[nc:]
    del b.doors[nd:]
    del b.covers[nv:]


def guarded(fn):
    """A furniture / fitting builder that leaves the piece out when any part of it would stand in the
    collapsed corner of the damaged variant (where the walls and the ceiling are gone)."""
    def g(b, *a, **k):
        if DMG is None or not DMG.c:
            return fn(b, *a, **k)
        snap = _snapshot(b)
        r = fn(b, *a, **k)
        hit = any(DMG.in_collapse(p.x, p.y, p.z) for p in _new_points(b, snap))
        hit = hit or any(DMG.in_collapse(c.x, c.y, c.z + h.z) for (_s, c, h, _y) in b.colliders[snap[2]:])
        if hit:
            _rollback(b, snap)
        return r
    g.__name__ = fn.__name__
    return g


for _n in ('sofa', 'armchair', 'round_table', 'piano', 'upright_piano', 'sideboard', 'desk', 'clock', 'antlers', 'picture',
           'curtains', 'chandelier', 'coat_rack', 'vitrine', 'bookcase', 'nightstand', 'crucifix', 'barrel', 'bucket_bench',
           'washstand', 'chest', 'dresser'):
    globals()[_n] = guarded(globals()[_n])
LIB_FURNITURE = ('tiled_stove', 'kitchen_range', 'bench', 'table', 'chair', 'bed', 'wardrobe', 'shelves')


def _sink(x, y):
    """Drop from the floor level (0) to the outside ground (-FZ) with the distance outside the walls."""
    d = max(abs(x) - W / 2, abs(y) - D / 2, 0.0)
    return -FZ * min(1.0, d / 0.35)


def finish_damage(b, Dm):
    """Places the damage's ground debris (the kit's finish(), held back until the whole house stands so the
    heaps keep clear of every doorway, the portico, the terrace and the service steps), then lowers what
    lies outside the walls to the outside ground (the model is built with the floor at 0, the ground is FZ
    lower); on the wall line itself the rubble stays banked up against the plinth."""
    snap = _snapshot(b)
    keep_off = [(x, y) for x in (-3.4, 0.0, 3.4) for y in (-7.0, -8.6)] + \
               [(x, Y1 + y) for x in (-2.2, 0.0, 2.2) for y in (0.8, 2.0)] + [(X1 + 0.5, YS - 0.4), (X1 + 0.5, YS + 1.2)]
    nd = len(b.doors)
    b.doors += [Vector((x, y, 0.0)) for (x, y) in keep_off]
    Dm.finished = False
    Dm.finish(b)
    collapse_heaps(b, Dm)
    # the kit's rubble heaps carry broken red clay tiles; this roof was of wooden shingles (gont)
    for store in (b.polys, b.uvpolys):
        if 'bld_roof_tiles' in store:
            store.setdefault(ROOF, []).extend(store.pop('bld_roof_tiles'))
    del b.doors[nd:nd + len(keep_off)]
    seen = set()
    for p in _new_points(b, snap):
        if id(p) not in seen:
            seen.add(id(p))
            p.z += _sink(p.x, p.y)
    nc = snap[2]
    b.colliders[nc:] = [(sf, c + Vector((0.0, 0.0, _sink(c.x, c.y))), h, yaw) for (sf, c, h, yaw) in b.colliders[nc:]]


def collider_bounds(b):
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        x0, x1, y0, y1 = min(x0, c.x - ex), max(x1, c.x + ex), min(y0, c.y - ey), max(y1, c.y + ey)
    return x0, x1, y0, y1


def clip_colliders(b, bounds):
    """Keeps every collider inside the plan bounds of the intact house (the game takes the footprint from
    the colliders), so the damaged variant can be swapped in on the same spot."""
    x0, x1, y0, y1 = bounds
    out = []
    for (surf, c, h, yaw) in b.colliders:
        if abs(yaw) > 1e-6:
            ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
            ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
            if not (x0 < c.x < x1 and y0 < c.y < y1):
                continue
            k = min(1.0, min(c.x - x0, x1 - c.x) / max(ex, 1e-6), min(c.y - y0, y1 - c.y) / max(ey, 1e-6))
            if k > 0.2:
                out.append((surf, c, Vector((h.x * k, h.y * k, h.z)), yaw))
            continue
        a0, a1 = max(x0, c.x - h.x), min(x1, c.x + h.x)
        b0, b1 = max(y0, c.y - h.y), min(y1, c.y + h.y)
        if a1 - a0 > 0.05 and b1 - b0 > 0.05:
            out.append((surf, Vector(((a0 + a1) / 2, (b0 + b1) / 2, c.z)), Vector(((a1 - a0) / 2, (b1 - b0) / 2, h.z)), yaw))
    b.colliders[:] = out


def roof_clear(b):
    """True when every dormer, the facjata and the portico roof stand on intact roof (a shell hole under
    one would leave it hanging over the open attic). Tested in plan against the shingle polygons."""
    polys = []
    for pts, _r in b.polys.get(ROOF, []):
        n = B._newell(pts)
        if n.length < 1e-9 or abs(n.normalized().y) < 0.3:
            continue
        xs, ys = [p.x for p in pts], [p.y for p in pts]
        polys.append((math.copysign(1.0, n.y), min(xs), max(xs), min(ys), max(ys), [(p.x, p.y) for p in pts]))

    def covered(x, y, sgn):
        for (sg, x0, x1, y0, y1, P) in polys:
            if sg == sgn and x0 - 1e-6 <= x <= x1 + 1e-6 and y0 - 1e-6 <= y <= y1 + 1e-6 and B._pip((x, y), P):
                return True
        return False
    spots = [('front', sx * AX[1], 1.35, 1.6) for sx in (-1, 1)] + [('back', sx * AX[1], 1.35, 1.6) for sx in (-1, 1)] + \
            [('back', 0.0, 4.9, 2.2), ('front', 0.0, 2 * PW + 0.8, 1.4)]
    bad = []
    for (side, xc, w, depth) in spots:
        F = side_frame(side)
        sgn = -1.0 if side == 'front' else 1.0
        miss = 0
        for i in range(7):
            for s in (0.1, 0.55, 1.0, 1.32, 1.75, 2.2):
                if s > depth + 0.01:
                    continue
                q = F.p(xc - w / 2 - 0.2 + (w + 0.4) * i / 6, s, 0.0)
                if DMG is not None and DMG.c and DMG.roof_gone(q.x, q.y):
                    continue
                if not covered(q.x, q.y, sgn):
                    miss += 1
        if miss:
            bad.append((side, xc, miss))
    return bad


def build(damaged=False, seed=DAMAGE_SEED):
    """The manor, or (damaged=True) its battle-damaged variant pl_manor_damaged: the same footprint,
    front, doors and floor height, so a map can swap one for the other."""
    global DMG
    bounds = None
    if damaged:
        b0, _sh, _rs = build(False)
        bx0, bx1, by0, by1 = collider_bounds(b0)
        hx, hy = max(-bx0, bx1), max(-by0, by1)
        bounds = (-hx, hx, -hy, hy)
    DMG = None
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=31)
    # The library's plaster textures carry one spall (brick showing) per 4 m tile. With the seed's offset the
    # cream one fell 2.15 m up and repeated every 4 m along all four facades like a row of studs; this v
    # offset puts it 0.2 m (+ 4 m) above the ground: behind the plinth band, the cornice and above the dormers.
    b.uv_off = (b.uv_off[0], 0.8349)
    sp = spec()
    B._gutter_damaged = _gutter_damaged_merged if damaged else _GUTTER_LIB
    B.wall = _wall_holes if damaged else _WALL_LIB
    B._damaged_slope = _slope_forced if damaged else _SLOPE_LIB
    if damaged:
        Dm = damage_spec(seed)
        Dm.finished = True                 # shell() must not place the debris yet (see finish_damage)
        sp['damage'] = Dm
    sh = B.shell(b, sp)
    DMG = sh.get('damage')
    tile_floor_colliders(b)
    rs = RoofSection(sh['roof'])
    roof_colliders(b, rs)
    b.roof_bad = roof_clear(b) if damaged else []
    lib = {n: getattr(B, n) for n in LIB_FURNITURE}
    try:
        for n, fn in lib.items():
            setattr(B, n, guarded(fn))
        interior(b, sh)
    finally:
        for n, fn in lib.items():
            setattr(B, n, fn)
    exterior(b, sh, rs)
    mansard_break(b, rs)
    if DMG is not None:
        finish_damage(b, DMG)
        clip_colliders(b, bounds)
        if DMG.c:
            b.covers = [p for p in b.covers if not DMG.in_collapse(p.x, p.y, 1.0)]
    place_covers(b)
    lift(b, FZ)
    shingle_uvs(b)
    DMG = None
    B._gutter_damaged = _GUTTER_LIB
    B.wall = _WALL_LIB
    B._damaged_slope = _SLOPE_LIB
    return b, sh, rs


# ------------------------------------------------------------------------------------------------
# previews
# ------------------------------------------------------------------------------------------------
def previews(b, sh, outdir, only=None):
    import bpy
    os.makedirs(outdir, exist_ok=True)
    cam, sun = B.preview_setup()
    h = sh['roof']['z_ridge'] + FZ
    w, d = W, D

    def S(name, *a, **k):
        if only and name not in only:
            return
        B.shot(cam, os.path.join(outdir, name + '.png'), *a, sun=sun, **k)

    zc = h * 0.42
    S('34_front_left', (-w * 0.95, -d * 2.2 - 6, h * 0.45 + 1.5), (0, -1, zc), lens=30)
    S('34_front_right', (w * 0.95, -d * 2.0 - 6, h * 0.4 + 1.0), (0, -1, zc), lens=30)
    S('34_back_right', (w * 1.0, d * 2.1 + 6, h * 0.55 + 1.5), (0, 0, zc), lens=30)
    S('34_back_left', (-w * 1.0, d * 2.0 + 6, h * 0.45 + 1), (0, 0, zc), lens=30)
    fit = lambda a: max(a * 1.12, h * 1.12 * 4 / 3)  # noqa: E731
    S('elev_front', (0, -60, h / 2), (0, 0, h / 2), ortho=fit(w + 1.0))
    S('elev_back', (0, 60, h / 2), (0, 0, h / 2), ortho=fit(w + 1.0))
    S('elev_left', (-60, -1, h / 2), (0, -1, h / 2), ortho=fit(d + 4))
    S('elev_right', (60, -1, h / 2), (0, -1, h / 2), ortho=fit(d + 4))
    S('eye_front', (-9.0, Y0 - 16.0, 1.7), (0.0, Y0, 3.2), lens=26)
    S('closeup_portico', (3.5, Y0 - 9.0, 2.0), (0.0, Y0 - 1.5, 3.4), lens=30)
    S('closeup_pediment', (2.0, Y0 - 7.5, 4.0), (0.0, Y0 - 2.5, 5.2), lens=32)
    S('closeup_window', (-8.1, Y0 - 3.6, 2.2), (-8.1, Y0, 2.3), lens=35)
    S('closeup_dormer', (-6.0, Y0 - 5.5, 6.5), (-8.1, Y0 + 0.5, 6.2), lens=32)
    S('closeup_eaves', (11.0, Y0 - 3.0, 3.5), (12.3, Y0, 4.4), lens=28)
    S('closeup_roof', (-4.0, Y0 - 9.0, 12.0), (0, 0, 8.0), lens=30)
    S('closeup_terrace', (-3.5, Y1 + 7.0, 2.2), (0.0, Y1, 2.6), lens=30)
    S('closeup_facjata', (3.0, Y1 + 7.0, 7.0), (0.0, Y1, 6.4), lens=32)
    S('closeup_service', (X1 + 5.0, 0.0, 1.8), (X1, YS, 1.6), lens=30)
    S('closeup_portico_side', (7.5, Y0 - 6.5, 5.5), (3.6, Y0 - 1.2, 4.6), lens=30)
    S('closeup_corner_low', (X1 + 2.5, Y0 - 2.5, 0.9), (X1 - 0.5, Y0 + 0.5, 0.4), lens=28)
    S('closeup_collapse', (X0 - 5.5, Y0 - 7.0, 3.2), (X0 + 2.5, Y0 + 1.5, 2.2), lens=28)
    S('closeup_collapse_top', (X0 - 3.0, Y0 - 5.0, 9.0), (X0 + 3.0, Y0 + 2.5, 3.0), lens=28)
    S('closeup_hole_front', (-1.6, Y0 - 4.2, 1.9), (-3.75, Y0, 2.2), lens=30)
    S('closeup_hole_back', (-5.6, Y1 + 4.0, 1.9), (-3.75, Y1, 2.1), lens=30)
    S('closeup_hole_east', (X1 + 4.2, -2.2, 1.9), (X1, -0.8, 2.3), lens=30)
    S('closeup_terrace_top', (2.5, Y1 + 3.5, 3.2), (0.0, Y1 + 0.8, 0.8), lens=26)
    S('section_front', (0, -60, h / 2), (0, 0, h / 2), ortho=fit(w + 1.0), clip=60 - 1.6, sun_shadow=False)
    S('section_side', (-60, 0, h / 2), (0, 0, h / 2), ortho=fit(d + 4), clip=60 - 1.0, sun_shadow=False)
    S('plan_0', (0, -0.001, 40), (0, 0, 0), ortho=max(w, d) * 1.08, clip=40 - FZ - 1.9, sun_shadow=False, res=(1400, 800))
    z = FZ
    for (name, loc, target) in (
        ('hall', (1.5, Y0 + 0.9, z + 1.65), (-0.8, 0.0, z + 1.4)),
        ('hall_b', (-0.5, -0.8, z + 1.7), (0.5, Y0, z + 1.2)),
        ('salon', (2.6, 0.8, z + 1.65), (-1.5, 4.5, z + 0.9)),
        ('salon_b', (-2.4, 4.9, z + 1.65), (2.0, 0.8, z + 1.0)),
        ('study', (-3.9, -0.8, z + 1.7), (-10.0, -3.5, z + 0.9)),
        ('study_b', (-11.4, -4.9, z + 1.7), (-4.5, -0.8, z + 1.0)),
        ('bedroom', (-3.9, 4.9, z + 1.7), (-10.5, 1.0, z + 0.8)),
        ('dining', (3.9, -4.9, z + 1.7), (10.5, -1.5, z + 0.8)),
        ('dining_b', (11.4, -0.7, z + 1.7), (5.0, -4.0, z + 1.0)),
        ('kitchen', (11.3, 4.9, z + 1.7), (5.0, 0.8, z + 0.9)),
        ('portico_in', (2.2, Y0 - 2.6, z + 1.65), (-0.5, Y0, z + 2.0)),
        ('piano', (0.5, 2.9, z + 1.55), (1.8, 0.4, z + 0.9)),
        ('bedroom_b', (-11.3, 5.0, z + 1.7), (-6.0, 0.8, z + 0.9)),
        ('kitchen_b', (4.0, 1.0, z + 1.7), (10.0, 4.0, z + 0.9)),
        ('study_ruin', (-4.0, -2.2, z + 1.7), (-11.0, -5.0, z + 1.2)),
    ):
        S('int_' + name, loc, target, lens=16)
    if not only or 'colliders' in only or 'colliders_back' in only or 'colliders_plan' in only:
        cm = B.collider_meshes(b)
        hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(b.id + '_')]
        for o in hide:
            o.hide_render = True
        S('colliders', (-w * 0.95, -d * 2.2 - 6, h * 0.45 + 1.5), (0, -1, zc), lens=30)
        S('colliders_back', (w * 1.0, d * 2.1 + 6, h * 0.55 + 1.5), (0, 0, zc), lens=30)
        S('colliders_plan', (0, -0.001, 40), (0, 0, 0), ortho=max(w, d) * 1.08, clip=40 - FZ - 1.9, sun_shadow=False, res=(1400, 800))
        for o in hide:
            o.hide_render = False
        for o in cm:
            bpy.data.objects.remove(o)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    b, sh, rs = build(damaged=damaged, seed=int(argv[argv.index('--seed') + 1]) if '--seed' in argv else DAMAGE_SEED)
    if damaged:
        print('ROOF_BAD', b.roof_bad)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print(f'TRIS {sum(tris.values())}', {k: v for k, v in sorted(tris.items(), key=lambda kv: -kv[1])})
        print(f'COLLIDERS {len(b.colliders)} DOORS {len(b.doors)} COVER {len(b.covers)}')
    else:
        B.export(b, path=out_path, budget=25000)
    print('ROOF', {k: round(v, 3) for k, v in (('z_wall', H), ('z_edge', sh['roof']['z_edge']), ('z_ridge', sh['roof']['z_ridge']),
                                                ('z_break', rs.z_break), ('s_break', rs.s_break), ('wall_top', sh['roof']['wall_top']))})
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        previews(b, sh, out, only=only)
