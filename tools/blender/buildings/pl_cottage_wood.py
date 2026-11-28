"""pl_cottage_wood - Mazovian village cottage (chalupa mazowiecka), 1939.

Single-storey log house of a smallholder in the villages along the Bzura and around Warsaw:
horizontal hewn pine logs (bale, 20 cm) left natural, corners joined with dovetails (wegiel na jaskolczy
ogon: the log ends of the two walls alternate flush at the corner), on a fieldstone plinth. Steep (45 deg)
gable roof of rye-straw thatch (strzecha) 35 cm thick with rounded eaves and a heavy straw ridge roll held
by crossed riders (kozly), wind boards crossing at the apexes, boarded gables with a drip board at their
foot and a small attic window, a red brick chimney at the ridge. Small two-casement windows (three panes per casement) in white-painted board
surrounds with a head board; green panelled shutters on the street side. The hall partitions are
dovetailed through the front and back walls, so their log ends show on the facades.

Plan (sien na przestrzal): a through hall in the middle with a ledged board door at each end, a ladder to
the attic hatch, a bench, a water barrel and sacks of grain; the living room (izba) on the left with the
whitewashed bread oven and cooking range (pots on the hot plate, flue breast to the ceiling), a bed with
its pile of pillows, the dowry chest, a plate rack, a spinning wheel by the front window, a straw pajak
(the Lowicz ceiling ornament with tissue-paper balls) and the holy corner (table with a linen cloth and a
paraffin lamp over it, benches under the windows and along the gable wall, holy pictures tilted from the
wall, the main one under an embroidered towel, a crucifix); the second room (alkierz) on the right with a
bed, wardrobe, chest, table and chair, bench, pictures and barrels. Pails on the hall bench, a besom. Interiors are lime-washed
with a dark main beam (sosrab) under each ceiling; the hall shows the bare logs. Small gabled porch (ganek)
with benches and board railings in front of the door; its shingle roof runs into the thatch (the thatch is
cut along the valleys). One floor plus an unused attic.

Game data: DOOR_ at both outside doors and at the two inside doors (centred at y = 0 so the game's
navigation lanes run straight through the hall into both rooms); COVER_ at the two back and two gable
windows, none at the street windows (see outer_walls: the navigation grid cannot route AI to them).

    blender -b --factory-startup --python tools/blender/buildings/pl_cottage_wood.py -- [--preview <dir>] [--only a,b] [--no-export]

Frame: origin at the ground-floor floor level in the middle of the footprint (log walls), street front
toward -Y. The porch adds 1.75 m in front.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

ID = 'pl_cottage_wood'
W, D, T = 12.0, 6.6, 0.2                 # outer log faces, log wall thickness
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
PX, PT = 1.25, 0.18                      # hall partitions (log walls) centred at x = +-PX
HX0, HX1 = -PX + PT / 2, PX - PT / 2     # hall clear width (2.32 m)
LOG = 0.2                                # log height (texture: 5 logs per metre)
PITCH, OVER, VERGE, THICK, PROJ = 45.0, 0.6, 0.45, 0.35, 0.12
SLAB = 0.25                              # attic floor (ceiling) thickness
DOOR_W, DOOR_H = 0.95, 1.95              # outside doors (clear)
IDOOR_W, IDOOR_H = 0.9, 1.9              # inside doors (clear), centred at y = 0 (navigation lanes)
WIN = dict(w=0.85, h=1.05, sill=0.8)     # room windows
# porch (ganek)
PW = 0.95                                # post centres at x = +-PW
PD = 1.45                                # front posts this far in front of the wall face
PHW = 1.3                                # porch roof half width at the eaves
PPITCH = 40.0
PTH = 0.1                                # shingle roof thickness
P_FLOOR = -0.02
COVER_IN = 1.55                          # COVER_ points this far in from the outer wall face (1.35 m from the inner)
FRAME = 'bld_window_frame'               # white paint
LOGS = 'bld_wood_logs'
PLANKS = 'bld_wood_planks'
DARK = 'bld_door'                        # dark smoke-stained / oiled wood (doors, beams, furniture)
PLINTH = 'bld_stone_plinth'
LIME = 'bld_interior_plaster'
WHITE = 'bld_plaster_white'


# ------------------------------------------------------------------------------------------------
# small helpers
# ------------------------------------------------------------------------------------------------
def rot_x_to(d, up=Vector((0, 0, 1))):
    """Rotation matrix whose local X runs along d and local Z is as close to `up` as possible."""
    d = Vector(d).normalized()
    z = (Vector(up) - d * Vector(up).dot(d))
    if z.length < 1e-6:
        z = Vector((0, 1, 0))
    z.normalize()
    y = z.cross(d)
    return Matrix((d, y, z)).transposed()


def stick(b, mat, p0, p1, w, h, up=(0, 0, 1)):
    """Square timber (oriented box) from p0 to p1, w wide, h high (h measured toward `up`)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    b.obox(mat, (p0 + p1) / 2, (d.length, w, h), rot_x_to(d, up))


def clip3(poly, a, bb, c):
    """Sutherland-Hodgman on a 3D polygon against the vertical half-space a*x + bb*y <= c."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        fp = a * p.x + bb * p.y - c
        fq = a * q.x + bb * q.y - c
        if fp <= 1e-9:
            out.append(p)
        if (fp < -1e-9 and fq > 1e-9) or (fp > 1e-9 and fq < -1e-9):
            out.append(p.lerp(q, fp / (fp - fq)))
    return out


def minus_convex(poly, planes):
    """poly minus the convex prism {all a*x + bb*y <= c}: list of pieces."""
    pieces, cur = [], poly
    for (a, bb, c) in planes:
        o = clip3(cur, -a, -bb, -c)
        if len(o) >= 3:
            pieces.append(o)
        cur = clip3(cur, a, bb, c)
        if len(cur) < 3:
            break
    return pieces


def ccw_planes(pts):
    """Half-planes (a, bb, c) of a counter-clockwise convex polygon in plan (inside: a*x + bb*y <= c)."""
    out = []
    for i, p in enumerate(pts):
        q = pts[(i + 1) % len(pts)]
        a, bb = (q[1] - p[1]), -(q[0] - p[0])
        out.append((a, bb, a * p[0] + bb * p[1]))
    return out


def log_bounds(b):
    """Heights of the log joints of the wall texture (world-space UVs: v = z / 1 m + offset)."""
    f = (5.0 * b.uv_off[1]) % 1.0
    return lambda m: (m - f) / 5.0


# ------------------------------------------------------------------------------------------------
# doors (board doors with battens, standing open)
# ------------------------------------------------------------------------------------------------
def board_door(b, F, u0, u1, zb, zt, t, open_deg=92.0, hinge='left', leaf=PLANKS, batten=None, straps=True, col=True):
    """Ledged board door (drzwi deskowe na listwach) in an opening of wall frame F (u0..u1 clear, zb..zt),
    opening into the building (+y), standing open by open_deg. Battens (two ledges and a brace) on the
    inner face, strap hinges and a latch on the outer face."""
    th = 0.045
    lw = u1 - u0 - 0.02
    ang = math.radians(open_deg)
    if hinge == 'left':
        LF = F.sub(u0 + 0.01, t, 0, ang)
        ys = (-th, 0.0)
        bat = (0.0, 0.028)
        out_y = -th
    else:
        LF = F.sub(u1 - 0.01, t, 0, math.pi - ang)
        ys = (0.0, th)
        bat = (-0.028, 0.0)
        out_y = th
    z0, z1 = zb + 0.012, zt - 0.01
    b.box(leaf, LF, 0.0, lw, ys[0], ys[1], z0, z1)
    bm = batten or leaf
    for zc in (z0 + 0.28, z1 - 0.28):
        b.box(bm, LF, 0.05, lw - 0.05, bat[0], bat[1], zc - 0.06, zc + 0.06, skip='-y' if bat[0] >= 0 else '+y')
    # diagonal brace between the ledges, rising from the hinge side
    pa = LF.p(0.12, (bat[0] + bat[1]) / 2, z0 + 0.34)
    pb = LF.p(lw - 0.12, (bat[0] + bat[1]) / 2, z1 - 0.34)
    b.obox(bm, (pa + pb) / 2, ((pb - pa).length, 0.1, 0.026), rot_x_to(pb - pa, LF.dir(0, 1, 0)))
    if straps:
        sy0, sy1 = (out_y - 0.006, out_y) if out_y < 0 else (out_y, out_y + 0.006)
        for zc in (z0 + 0.3, z1 - 0.3):
            b.box('bld_iron', LF, -0.02, lw * 0.6, sy0, sy1, zc - 0.025, zc + 0.025, skip='-x')
        b.box('bld_iron', LF, lw - 0.16, lw - 0.06, sy0, sy1, zb + 1.0, zb + 1.04)
    if col:
        b.col('wood', LF, 0.0, lw, ys[0], ys[1], zb, zt)
    return LF


# ------------------------------------------------------------------------------------------------
# walls
# ------------------------------------------------------------------------------------------------
def win_op(u, kind='window', **kw):
    return dict(u=u, kind=kind, **kw)


def outer_walls(b, z_pl, z_wall, wall_top, R):
    """Log walls with openings, gables of vertical boards, plinth bands, window and door fittings."""
    frames = {}
    wkw = dict(frame_y=0.04, reveal_mat=FRAME, sill_mat=FRAME)
    dkw = dict(frame_y=0.1, reveal_mat=DARK, reveal_mat_in=DARK, sill_mat=DARK)

    def ops_from(lst, u_off=0.0):
        out = []
        for o in lst:
            if o['kind'] == 'window':
                u0, u1 = o['u'] - o['w'] / 2 - u_off, o['u'] + o['w'] / 2 - u_off
                op = B.Opening('window', u0, u1, o['sill'], o['sill'] + o['h'], **wkw)
            else:
                u0, u1 = o['u'] - DOOR_W / 2 - u_off, o['u'] + DOOR_W / 2 - u_off
                op = B.Opening('door', u0, u1, 0.0, DOOR_H, **dkw)
            op.spec = o
            out.append(op)
        return out

    def fit(F, ops, inner):
        for op in ops:
            o = op.spec
            if op.kind == 'window':
                B.window(b, F, op.u0, op.u1, op.zb, op.zt, T, style=o.get('style', 'casement2'), fy=0.04, fd=0.075, frame=FRAME,
                         surround=FRAME, head=FRAME if o.get('head', True) else None, shutters=o.get('shutters'), sill=FRAME,
                         inner_sill=FRAME, cover_z=None, bars=o.get('bars', 2))
                if o.get('cover', True):
                    # firing position back from the sill (1.35 m from the inner face): the game's 2 m
                    # navigation grid reaches it more often there (cells beside a wall are blocked)
                    b.cover(F, (op.u0 + op.u1) / 2, COVER_IN, 0.0)
            else:
                # white board surround (opaska), head board, threshold
                b.ring(FRAME, F, op.u0 - 0.13, op.u1 + 0.13, op.zb, op.zt + 0.13, 0.13, -0.025, 0.0, outer=True, back=False, wb=1e-4, inner=True)
                hz = op.zt + 0.13
                b.box(FRAME, F, op.u0 - 0.2, op.u1 + 0.2, -0.05, 0.0, hz, hz + 0.04, skip='+y')
                b.box(FRAME, F, op.u0 - 0.24, op.u1 + 0.24, -0.09, 0.0, hz + 0.04, hz + 0.11, skip='+y')
                board_door(b, F, op.u0, op.u1, op.zb, op.zt, T, open_deg=o.get('open', 94), hinge=o.get('hinge', 'left'), batten=PLANKS)
                if o.get('stoop'):
                    # fieldstone steps outside the door (the lower one only shows on sloping ground)
                    B.steps(b, F, op.u0 - 0.2, op.u1 + 0.2, -0.05, 2, rise=0.17, going=0.32, z_top=-0.17)
                b.door_marker(F, (op.u0 + op.u1) / 2, T / 2, 0.0)

    # --- front (-y): izba | hall (door, porch) | alkierz -----------------------------------------
    # no COVER_ at the street windows: the game's 2 m navigation grid lets the front door's lane step
    # straight through the hall partitions, so AI sent to these windows ends up against the front wall
    # outside (checked in the game; only about a quarter of placements route properly). The back and
    # gable windows are reached through the inside doors.
    win_f = [win_op(c - X0, shutters='bld_wood_paint', cover=False, **WIN) for c in (-4.6, -2.3, 2.3, 4.6)]
    door_f = [win_op(0.0 - X0, kind='door', hinge='left', open=94)]
    segs = [(X0, -PX, LIME, [o for o in win_f if o['u'] < -PX - X0], z_pl),
            (-PX, PX, LOGS, door_f, P_FLOOR),
            (PX, X1, LIME, [o for o in win_f if o['u'] > PX - X0], z_pl)]
    for (a, c, inner, lst, ofrom) in segs:
        ops = ops_from(lst, a - X0)
        F = B.wall(b, (a, Y0), (c, Y0), T, -0.6, wall_top, ops, out=LOGS, inn=inner, caps=(False, False), top=False,
                   out_from=ofrom, in_from=0.0, col='wood')
        fit(F, ops, inner)
        frames.setdefault('front', []).append(F)
    # --- back (+y): walks from x1 to x0 ---------------------------------------------------------
    win_b = [win_op(X1 - c, **dict(WIN)) for c in (-3.5, 3.5)]
    door_b = [win_op(X1 - 0.0, kind='door', hinge='left', open=92, stoop=True)]
    segs = [(X1, PX, LIME, [o for o in win_b if o['u'] < X1 - PX]),
            (PX, -PX, LOGS, door_b),
            (-PX, X0, LIME, [o for o in win_b if o['u'] > X1 + PX])]
    for (a, c, inner, lst) in segs:
        ops = ops_from(lst, X1 - a)
        F = B.wall(b, (a, Y1), (c, Y1), T, -0.6, wall_top, ops, out=LOGS, inn=inner, caps=(False, False), top=False,
                   out_from=z_pl, in_from=0.0, col='wood')
        fit(F, ops, inner)
        frames.setdefault('back', []).append(F)
    # --- gable walls: logs to the attic floor, then vertical boards on battens (3 cm proud) -------
    for side in ('left', 'right'):
        if side == 'right':
            p0, p1 = (X1, Y0), (X1, Y1)
            g0, g1 = (X1 + 0.03, Y0), (X1 + 0.03, Y1)
            uc = lambda y: y - Y0  # noqa: E731
        else:
            p0, p1 = (X0, Y1), (X0, Y0)
            g0, g1 = (X0 - 0.03, Y1), (X0 - 0.03, Y0)
            uc = lambda y: Y1 - y  # noqa: E731
        lst = [win_op(uc(-1.0), **WIN)]
        ops = ops_from(lst)
        F = B.wall(b, p0, p1, T, -0.6, z_wall, ops, out=LOGS, inn=LIME, caps=(False, False), top=False,
                   out_from=z_pl, in_from=0.0, col='wood')
        fit(F, ops, LIME)
        frames[side] = F
        # attic window in the gable (small, two casements, two panes each)
        L = D
        za = z_wall + 1.05
        gops = [B.Opening('window', L / 2 - 0.3, L / 2 + 0.3, za, za + 0.62, frame_y=0.03, reveal_mat=PLANKS, sill_mat=FRAME)]
        Fg = B.wall(b, g0, g1, 0.05, z_wall, R['z_ridge'], gops, out=PLANKS, inn=PLANKS, caps=(False, False),
                    clip=R['clip'][side], col=None)
        B.window(b, Fg, L / 2 - 0.3, L / 2 + 0.3, za, za + 0.62, 0.05, style='casement2', fy=0.0, fd=0.045, frame=FRAME,
                 surround=FRAME, sill=FRAME, inner_sill=None, bars=1, col=False)
        # drip board (okapnik) at the foot of the gable boarding, sloping outward
        sx = 1 if side == 'right' else -1
        xw = X1 if side == 'right' else X0
        xo = xw + sx * 0.2
        ya, yb = Y0 - 0.06, Y1 + 0.06
        b.poly(PLANKS, [(xw + sx * 0.03, ya, z_wall + 0.05), (xw + sx * 0.03, yb, z_wall + 0.05), (xo, yb, z_wall - 0.01), (xo, ya, z_wall - 0.01)],
               normal=(sx * 0.3, 0, 1))
        b.poly(PLANKS, [(xo, ya, z_wall - 0.01), (xo, yb, z_wall - 0.01), (xo, yb, z_wall - 0.045), (xo, ya, z_wall - 0.045)], normal=(sx, 0, 0))
        b.poly(PLANKS, [(xw, ya, z_wall - 0.045), (xw, yb, z_wall - 0.045), (xo, yb, z_wall - 0.045), (xo, ya, z_wall - 0.045)], normal=(0, 0, -1))
        for yy, sy in ((ya, -1), (yb, 1)):
            b.poly(PLANKS, [(xw, yy, z_wall - 0.045), (xo, yy, z_wall - 0.045), (xo, yy, z_wall - 0.01), (xw + sx * 0.03, yy, z_wall + 0.05), (xw, yy, z_wall + 0.05)],
                   normal=(0, sy, 0))
    # --- plinth bands (fieldstone), cut at the doors, not under the porch deck -------------------
    pr = 0.05
    bands = [((X0 - pr, Y0 - pr), (-PX, Y0 - pr), True), ((PX, Y0 - pr), (X1 + pr, Y0 - pr), True),
             ((X1 + pr, Y0), (X1 + pr, Y1), False), ((X1 + pr, Y1 + pr), (X0 - pr, Y1 + pr), True),
             ((X0 - pr, Y1), (X0 - pr, Y0), False)]
    for (q0, q1, cap) in bands:
        pops = []
        if q0[1] > 0 and q1[1] > 0:     # back band: notch at the back door
            u = X1 + pr - 0.0
            pops.append(B.Opening('door', u - DOOR_W / 2, u + DOOR_W / 2, 0.0, DOOR_H, reveal_mat=PLINTH, sill_mat=PLINTH))
        B.wall(b, q0, q1, pr, -0.6, z_pl, pops, out=PLINTH, inn=None, caps=(cap, cap), col=None, inner=False)
    return frames


def dovetails(b, joints, corners=True):
    """Dovetailed corners (wegiel na jaskolczy ogon): at every corner the logs of the two walls alternate;
    each log end is cut flush and shows its end grain, slightly proud (2.5 cm) of the other wall's face.
    joints: [(za, zb)] log courses."""
    e = 0.025
    END = PLANKS
    for (cx, sx) in ((X0, -1), (X1, 1)):
        for (cy, sy) in ((Y0, -1), (Y1, 1)):
            for k, (za, zb) in enumerate(joints):
                z0, z1 = za + 0.01, zb - 0.01
                if k % 2 == 0:
                    # side-wall log: its end shows on the front/back face
                    xa, xb = sorted((cx, cx - sx * T))
                    ya, yb = sorted((cy, cy + sy * e))
                    yo = cy + sy * e
                    b.fpoly(END, b.F, [(xa, yo, z0), (xb, yo, z0), (xb, yo, z1), (xa, yo, z1)], (0, sy, 0))
                    b.fpoly(LOGS, b.F, [(cx, ya, z0), (cx, yb, z0), (cx, yb, z1), (cx, ya, z1)], (sx, 0, 0))
                    xi = cx - sx * T
                    b.fpoly(END, b.F, [(xi, ya, z0), (xi, yb, z0), (xi, yb, z1), (xi, ya, z1)], (-sx, 0, 0))
                    for zz, nz in ((z0, -1), (z1, 1)):
                        b.fpoly(END, b.F, [(xa, ya, zz), (xb, ya, zz), (xb, yb, zz), (xa, yb, zz)], (0, 0, nz))
                else:
                    # front/back-wall log: its end shows on the gable face
                    ya, yb = sorted((cy, cy - sy * T))
                    xa, xb = sorted((cx, cx + sx * e))
                    xo = cx + sx * e
                    b.fpoly(END, b.F, [(xo, ya, z0), (xo, yb, z0), (xo, yb, z1), (xo, ya, z1)], (sx, 0, 0))
                    b.fpoly(LOGS, b.F, [(xa, cy, z0), (xb, cy, z0), (xb, cy, z1), (xa, cy, z1)], (0, sy, 0))
                    yi = cy - sy * T
                    b.fpoly(END, b.F, [(xa, yi, z0), (xb, yi, z0), (xb, yi, z1), (xa, yi, z1)], (0, -sy, 0))
                    for zz, nz in ((z0, -1), (z1, 1)):
                        b.fpoly(END, b.F, [(xa, ya, zz), (xb, ya, zz), (xb, yb, zz), (xa, yb, zz)], (0, 0, nz))


def partition_ends(b, joints):
    """The hall partitions are dovetailed through the front and back walls: their log ends show on the
    facades in every other course (end grain, slightly proud)."""
    e = 0.025
    for xc in (-PX, PX):
        xa, xb = xc - PT / 2, xc + PT / 2
        for (cy, sy) in ((Y0, -1), (Y1, 1)):
            for k, (za, zb) in enumerate(joints):
                if k % 2 == 0:
                    continue
                z0, z1 = za + 0.01, zb - 0.01
                yo = cy + sy * e
                ya, yb = sorted((cy, yo))
                b.fpoly(PLANKS, b.F, [(xa, yo, z0), (xb, yo, z0), (xb, yo, z1), (xa, yo, z1)], (0, sy, 0))
                for xx, nx in ((xa, -1), (xb, 1)):
                    b.fpoly(PLANKS, b.F, [(xx, ya, z0), (xx, yb, z0), (xx, yb, z1), (xx, ya, z1)], (nx, 0, 0))
                for zz, nz in ((z0, -1), (z1, 1)):
                    b.fpoly(PLANKS, b.F, [(xa, ya, zz), (xb, ya, zz), (xb, yb, zz), (xa, yb, zz)], (0, 0, nz))


# ------------------------------------------------------------------------------------------------
# roof: thatch with a notch for the porch roof, wind boards, ridge riders, chimney
# ------------------------------------------------------------------------------------------------
def thatch_roof(b, z_wall):
    n0 = {m: len(v) for m, v in b.polys.items()}
    R = B.roof(b, X0, X1, Y0, Y1, z_wall, kind='gable', pitch=PITCH, overhang=OVER, verge=VERGE, thick=THICK,
               mat='bld_thatch', under='bld_thatch', fascia='bld_thatch', proj=PROJ, gutters=None, col='wood', band=0.3)
    tm = math.tan(math.radians(PITCH))
    vt = THICK / math.cos(math.radians(PITCH))
    z_edge = R['z_edge']
    ey0 = Y0 - OVER
    ey1 = Y1 + OVER
    zr = R['z_ridge']
    # drop the kit's thin ridge roll and its flat (vertical) eave faces: the straw ridge and the rounded
    # eaves are built below (ridge_roll, eave rolls)
    lst = b.polys['bld_thatch']
    keep = lst[:n0.get('bld_thatch', 0)]
    for (pts, rot) in lst[n0.get('bld_thatch', 0):]:
        if all(abs(p.y) < 0.14 and p.z > zr - 0.2 for p in pts):
            continue
        if all(abs(p.y - ey0) < 1e-4 for p in pts) or all(abs(p.y - ey1) < 1e-4 for p in pts):
            continue
        keep.append((pts, rot))
    b.polys['bld_thatch'] = keep
    # the porch roof eaves sit at the thatch eave height and its ridge meets the thatch slope at y_r
    p_tp = math.tan(math.radians(PPITCH))
    z_pr = z_edge + PHW * p_tp
    y_r = ey0 + (z_pr - z_edge) / tm
    # notch = triangle between the valleys (extended 5 cm past the eave so the fascia is cut cleanly)
    xa = PHW * (1 + 0.05 / (y_r - ey0))
    tri = [(-xa, ey0 - 0.05), (xa, ey0 - 0.05), (0.0, y_r)]
    planes = ccw_planes(tri)
    for m in list(b.polys):
        lst = b.polys[m]
        start = n0.get(m, 0)
        new = []
        for i, (pts, rot) in enumerate(lst):
            if i < start or not all(p.y < 1e-4 for p in pts):
                new.append((pts, rot))
                continue
            xs = [p.x for p in pts]
            ys = [p.y for p in pts]
            if max(xs) < -xa or min(xs) > xa or min(ys) > y_r:
                new.append((pts, rot))
                continue
            for piece in minus_convex(pts, planes):
                new.append((piece, rot))
        b.polys[m] = new
    # cut faces of the thatch along the valleys (inside the porch roof space)
    for (p, q) in (((PHW, ey0), (0.0, y_r)), ((0.0, y_r), (-PHW, ey0))):
        ptop = Vector((p[0], p[1], z_edge + (p[1] - ey0) * tm))
        qtop = Vector((q[0], q[1], z_edge + (q[1] - ey0) * tm))
        nrm = Vector((-(q[1] - p[1]), q[0] - p[0], 0))
        b.poly('bld_thatch', [ptop, qtop, qtop - Vector((0, 0, vt)), ptop - Vector((0, 0, vt))], normal=nrm)
    R['porch'] = dict(z_pe=z_edge, z_pr=z_pr, y_r=y_r, ey0=ey0)
    R['vt'] = vt
    # rounded thatch eaves: the cut straw ends form a thick bulging edge (half round, the slab's full
    # vertical thickness), front in two pieces either side of the porch roof
    gx0, gx1 = X0 - VERGE, X1 + VERGE
    r = vt / 2
    zc = z_edge - r
    for (xa_, xb_, ye, arc) in ((gx0, -PHW, ey0, (0.0, math.pi)), (PHW, gx1, ey0, (0.0, math.pi)),
                                (gx0, gx1, ey1, (-math.pi, 0.0))):
        straw_roll(b, (xa_, ye, zc), (xb_, ye, zc), r, arc, segs=6)
    return R


def straw_roll(b, p0, p1, r, arc, segs=8, caps=(True, True)):
    """Partial cylinder of thatch along x (arc measured from up, +pi/2 = -y) with flat end caps."""
    b.cyl('bld_thatch', p0, p1, r, segs=segs, arc=arc, caps=(False, False))
    a0, a1 = arc
    for (p, sx, on) in ((Vector(p0), -1, caps[0]), (Vector(p1), 1, caps[1])):
        if not on:
            continue
        # circular segment (convex): the chord between the arc ends closes it
        ring = [p + Vector((0.0, -math.sin(a0 + (a1 - a0) * i / segs) * r, math.cos(a0 + (a1 - a0) * i / segs) * r)) for i in range(segs + 1)]
        b.poly('bld_thatch', ring, normal=(sx, 0, 0))


def ridge_roll(b, R, gaps=()):
    """Heavy straw ridge (kalenica): a roll of straw about 50 cm across laid over the apex and pinned by
    the riders; its lower edges are buried in the slopes. gaps: (x0, x1) left open (chimney)."""
    zr = R['z_ridge']
    r = 0.25
    zc = zr - 0.06
    arc = (-2.25, 2.25)
    xs = [X0 - VERGE]
    for (g0, g1) in sorted(gaps):
        xs += [g0, g1]
    xs.append(X1 + VERGE)
    for k in range(0, len(xs), 2):
        straw_roll(b, (xs[k], 0.0, zc), (xs[k + 1], 0.0, zc), r, arc, segs=8,
                   caps=(k == 0, k + 2 == len(xs)))
    R['ridge_top'] = zc + r


def wind_boards(b, R):
    """Wind boards (wiatrownice) along the thatch verges, crossing above the apex of each gable."""
    z_edge, zr = R['z_edge'], R['z_ridge']
    ey0, ey1 = Y0 - OVER, Y1 + OVER
    hgt, th = 0.24, 0.035
    for sx in (-1, 1):
        gx = (X1 + VERGE) if sx > 0 else (X0 - VERGE)
        for k, (ya, yb) in enumerate(((ey0, 0.0), (ey1, 0.0))):
            sy = 1 if yb > ya else -1           # direction up the slope
            run = abs(yb - ya) + 0.3
            d = Vector((0, sy, 1)).normalized()
            top0 = Vector((gx, ya, z_edge + 0.04))
            nrm = Vector((0, -sy, 1)).normalized()
            L = run * math.sqrt(2)
            cen = top0 + d * (L / 2) - nrm * (hgt / 2)
            xoff = sx * (th / 2 + (0.0 if k == 0 else th))
            cen.x += xoff
            rot = Matrix((d, Vector((1, 0, 0)), nrm)).transposed()
            b.obox(PLANKS, cen, (L, th, hgt), rot)


def ridge_riders(b, R, skip=()):
    """Crossed riders (kozly) pinning the straw ridge: pairs of poles crossing above the ridge roll, their
    feet pressed into the slopes."""
    zr = R['z_ridge']
    a = 0.62
    zc = R.get('ridge_top', zr) + 0.17
    s = (zc - (zr - a + 0.01)) / a
    for k in range(10):
        x = -5.4 + 1.2 * k
        if any(abs(x - c) < r for (c, r) in skip):
            continue
        for sg in (-1, 1):
            p0 = (x + sg * 0.035, -sg * a, zc - a * s)
            p1 = (x + sg * 0.035, sg * 0.3, zc + 0.3 * s)
            stick(b, PLANKS, p0, p1, 0.05, 0.05, up=(0, -sg, 1))


def chimney(b, R, x, y, w=0.52):
    """Plain red brick stack at the ridge with a corbelled course and a sooty top, open flue."""
    zr = R['z_ridge']
    zb = zr - 1.2
    ztop = zr + 1.0
    h = w / 2
    b.box('bld_brick_red', b.F, x - h, x + h, y - h, y + h, zb, ztop - 0.32, skip='-z+z')
    b.box('bld_brick_red', b.F, x - h - 0.05, x + h + 0.05, y - h - 0.05, y + h + 0.05, ztop - 0.32, ztop - 0.22)
    b.box('bld_brick_dark', b.F, x - h, x + h, y - h, y + h, ztop - 0.22, ztop, skip='-z+z')
    fl = 0.13
    for (a0, a1, c0, c1) in ((x - h, x + h, y - h, y - fl), (x - h, x + h, y + fl, y + h), (x - h, x - fl, y - fl, y + fl), (x + fl, x + h, y - fl, y + fl)):
        b.fpoly('bld_brick_dark', b.F, [(a0, c0, ztop), (a1, c0, ztop), (a1, c1, ztop), (a0, c1, ztop)], (0, 0, 1))
    for (a0, a1, c0, c1, nx, ny) in ((x - fl, x + fl, y - fl, y - fl, 0, 1), (x - fl, x + fl, y + fl, y + fl, 0, -1),
                                     (x - fl, x - fl, y - fl, y + fl, 1, 0), (x + fl, x + fl, y - fl, y + fl, -1, 0)):
        b.fpoly('bld_brick_dark', b.F, [(a0, c0, ztop - 0.25), (a1, c1, ztop - 0.25), (a1, c1, ztop), (a0, c0, ztop)], (nx, ny, 0))
    b.fpoly('bld_iron', b.F, [(x - fl, y - fl, ztop - 0.25), (x + fl, y - fl, ztop - 0.25), (x + fl, y + fl, ztop - 0.25), (x - fl, y + fl, ztop - 0.25)], (0, 0, 1))
    b.col('brick', b.F, x - h, x + h, y - h, y + h, zb, ztop)


# ------------------------------------------------------------------------------------------------
# porch (ganek)
# ------------------------------------------------------------------------------------------------
def porch(b, R):
    P = R['porch']
    z_pe, z_pr, y_r, ey0 = P['z_pe'], P['z_pr'], P['y_r'], P['ey0']
    p_tp = math.tan(math.radians(PPITCH))
    vt = PTH / math.cos(math.radians(PPITCH))
    yfp = Y0 - PD                       # front post centres
    yfr = yfp - 0.32                    # front edge of the porch roof (gable overhang)
    ps = 0.07                           # post half size
    zbeam0, zbeam1 = 2.3, 2.46
    # deck on a fieldstone base, one stone step
    dx = PX
    b.box(PLINTH, b.F, -dx, dx, yfp - 0.18, Y0, -0.6, P_FLOOR - 0.05, skip='-z+y')
    b.box(PLANKS, b.F, -dx, dx, yfp - 0.2, Y0, P_FLOOR - 0.05, P_FLOOR, skip='+y')
    b.col('wood', b.F, -dx, dx, yfp - 0.2, Y0, -0.6, P_FLOOR)
    # two stone steps (the lower one is buried on flat ground and carries the walk on a slope, where the
    # floor can sit up to 0.55 m above the ground)
    ys = yfp - 0.2
    for k, (w2, zt) in enumerate(((0.65, P_FLOOR - 0.17), (0.78, P_FLOOR - 0.34))):
        b.box(PLINTH, b.F, -w2, w2, ys - 0.32, ys, -0.6, zt, skip='-z' + ('+y' if k == 0 else ''))
        b.col('concrete', b.F, -w2, w2, ys - 0.32, ys, -0.6, zt)
        ys -= 0.32
    # posts (front free-standing, back against the wall), beams (oczepy), braces (miecze)
    for sx in (-1, 1):
        x = sx * PW
        b.box(DARK, b.F, x - ps, x + ps, yfp - ps, yfp + ps, P_FLOOR, zbeam0, skip='-z+z')
        b.box(DARK, b.F, x - 0.1, x + 0.1, yfp - 0.1, yfp + 0.1, P_FLOOR, P_FLOOR + 0.06, skip='-z')   # base block
        b.box(DARK, b.F, x - ps, x + ps, Y0 - 0.1, Y0, P_FLOOR, zbeam0, skip='-z+z+y')
        b.col('wood', b.F, x - ps, x + ps, yfp - ps, yfp + ps, P_FLOOR, zbeam0)
        b.col('wood', b.F, x - ps, x + ps, Y0 - 0.1, Y0, P_FLOOR, zbeam0)
        # side beam from the wall to past the front post
        b.box(DARK, b.F, x - ps, x + ps, yfp - 0.12, Y0, zbeam0, zbeam1, skip='+y')
        # braces under the beams
        stick(b, DARK, (x, yfp + 0.03, zbeam0 - 0.5), (x, yfp + 0.53, zbeam0 + 0.02), 0.08, 0.07, up=(0, -1, 1))
        stick(b, DARK, (x - sx * 0.03, yfp, zbeam0 - 0.5), (x - sx * 0.53, yfp, zbeam0 + 0.02), 0.08, 0.07, up=(sx, 0, 1))
        stick(b, DARK, (x, Y0 - 0.1, zbeam0 - 0.45), (x, Y0 - 0.55, zbeam0 + 0.02), 0.08, 0.07, up=(0, 1, 1))
        # side railing: top rail on short posts, boarded panel, bench inside
        b.box(DARK, b.F, x - 0.045, x + 0.045, yfp + ps, Y0 - 0.1, 0.82, 0.88)
        b.box(PLANKS, b.F, x - 0.015, x + 0.015, yfp + ps, Y0 - 0.1, P_FLOOR + 0.12, 0.82, skip='-y+y')
        b.box(DARK, b.F, x - 0.035, x + 0.035, yfp + ps, Y0 - 0.1, P_FLOOR + 0.06, P_FLOOR + 0.12, skip='-y+y')
        b.col('wood', b.F, x - 0.05, x + 0.05, yfp + ps, Y0 - 0.1, P_FLOOR, 0.88)
        bench(b, b.F, x - sx * 0.22, (yfp + Y0) / 2 + 0.05, w=1.05, yaw=math.pi / 2)
        # boards closing the porch roof space above the side beam
        zu = z_pr - vt - (PW + ps) * p_tp
        b.fpoly(PLANKS, b.F, [(x + sx * ps, yfp - 0.12, zbeam1), (x + sx * ps, Y0, zbeam1), (x + sx * ps, Y0, zu), (x + sx * ps, yfp - 0.12, zu)], (sx, 0, 0))
    # front beam carrying the gable, ceiling boards
    b.box(DARK, b.F, -PHW + 0.02, PHW - 0.02, yfp - 0.12, yfp + ps, zbeam0, zbeam1)
    b.fpoly(PLANKS, b.F, [(-PW - ps, yfp + ps, zbeam1), (PW + ps, yfp + ps, zbeam1), (PW + ps, Y0, zbeam1), (-PW - ps, Y0, zbeam1)], (0, 0, -1))
    # gable triangle of vertical boards with a small sun-ray cut (just the boards) and a drip board
    xg = (z_pr - vt - zbeam1) / p_tp
    yg = yfp - 0.12
    b.fpoly(PLANKS, b.F, [(-xg, yg, zbeam1), (xg, yg, zbeam1), (0.0, yg, z_pr - vt)], (0, -1, 0))
    b.box(PLANKS, b.F, -PHW + 0.02, PHW - 0.02, yg - 0.1, yg, zbeam1 - 0.02, zbeam1 + 0.02, skip='+y')
    # roof: two shingle slopes from the gable overhang back to the valleys on the thatch
    sh = 'bld_roof_shingle'
    for sx in (-1, 1):
        A = Vector((0.0, yfr, z_pr))
        Bp = Vector((sx * PHW, yfr, z_pe))
        C = Vector((sx * PHW, ey0, z_pe))
        Dp = Vector((0.0, y_r, z_pr))
        top = [A, Bp, C, Dp]
        nt = B._newell(top)
        b.poly(sh, top, normal=nt if nt.z > 0 else -nt)
        bot = [p - Vector((0, 0, vt)) for p in top]
        b.poly(PLANKS, bot, normal=-nt if nt.z > 0 else nt)
        v = Vector((0, 0, vt))
        b.poly(PLANKS, [Bp, C, C - v, Bp - v], normal=(sx, 0, 0))         # eave fascia
        b.poly(PLANKS, [A, Bp, Bp - v, A - v], normal=(0, -1, 0))         # verge
        # wind board along the front verge, crossing its partner above the apex
        d = (A - Bp).normalized()
        L = (A - Bp).length + 0.3
        nrm = Vector((sx * math.sin(math.radians(PPITCH)), 0, math.cos(math.radians(PPITCH))))
        cen = Bp + d * (L / 2) - nrm * 0.08 + Vector((0, -0.02 - (0.025 if sx > 0 else 0.0), 0))
        rot = Matrix((d, Vector((0, 1, 0)), nrm)).transposed()
        b.obox(PLANKS, cen, (L, 0.025, 0.2), rot)
    # ridge cap
    b.cyl(sh, (0.0, yfr - 0.03, z_pr - 0.015), (0.0, y_r, z_pr - 0.015), 0.06, segs=4,
          arc=(-math.pi / 2 - 0.85, -math.pi / 2 + 0.85 + math.pi), caps=(False, False))
    b.col('wood', b.F, -PHW, PHW, yfr, Y0, zbeam0, z_pe)
    b.col('wood', b.F, -PHW * 0.5, PHW * 0.5, yfr, Y0, z_pe, z_pr - 0.3)


# ------------------------------------------------------------------------------------------------
# interior
# ------------------------------------------------------------------------------------------------
def chest(b, F, x, y, yaw=0.0, w=1.05, d=0.55, h=0.6):
    """Painted dowry chest (skrzynia wianna) on a plinth, iron lock plate; front toward -y."""
    S = F.sub(x, y, 0, yaw)
    pm = 'bld_wood_paint'
    b.box(DARK, S, -w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2 - 0.03, 0.0, 0.08, skip='-z')
    b.box(pm, S, -w / 2, w / 2, -d / 2, d / 2, 0.08, h - 0.06, skip='-z+z')
    b.box(pm, S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.01, h - 0.06, h)
    b.box(DARK, S, -w / 2 + 0.08, w / 2 - 0.08, -d / 2 - 0.006, -d / 2, 0.16, h - 0.14, skip='+y')
    b.box('bld_iron', S, -0.05, 0.05, -d / 2 - 0.012, -d / 2 - 0.006, h - 0.2, h - 0.07, skip='+y')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def barrel(b, x, y, r=0.3, h=0.85):
    b.cyl(PLANKS, (x, y, 0.0), (x, y, h), r, segs=8, caps=(False, True))
    for z0 in (0.12, h - 0.18):
        b.cyl('bld_iron', (x, y, z0), (x, y, z0 + 0.04), r + 0.008, segs=8, caps=(False, False))
    b.col('wood', b.F, x - r, x + r, y - r, y + r, 0.0, h)


def sack(b, x, y, yaw, h=0.6, r=0.21):
    """Linen sack of grain: bulging octagonal body, gathered and tied at the top."""
    n = 8
    rings = [(0.0, r * 0.92), (0.12, r * 1.05), (h * 0.75, r * 0.95), (h, r * 0.45), (h + 0.06, 0.06), (h + 0.14, 0.09)]
    pts = []
    for (z, rr) in rings:
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            lx, ly = math.cos(a) * rr, math.sin(a) * rr * 0.75
            ring.append(Vector((x + lx * math.cos(yaw) - ly * math.sin(yaw), y + lx * math.sin(yaw) + ly * math.cos(yaw), z)))
        pts.append(ring)
    for k in range(len(pts) - 1):
        for i in range(n):
            j = (i + 1) % n
            q = [pts[k][i], pts[k][j], pts[k + 1][j], pts[k + 1][i]]
            mid = (pts[k][i] + pts[k][j]) / 2
            b.poly('bld_textile', q, normal=(mid.x - x, mid.y - y, 0.15))
    b.poly('bld_textile', pts[-1], normal=(0, 0, 1))


def pillows(b, x_head, y, w, n=3):
    """Pile of linen pillows at the head of a bed (the pride of a peasant bed), x_head at the headboard,
    w: bed width (sign: direction from the headboard into the bed)."""
    sg = 1 if w > 0 else -1
    w = abs(w)
    z = 0.74
    for k in range(n):
        L, wd, hh = 0.5 - 0.06 * k, w - 0.16 - 0.14 * k, 0.17 - 0.02 * k
        x0 = x_head + sg * (0.06 + 0.02 * k)
        xa, xb = sorted((x0, x0 + sg * L))
        b.box('bld_textile', b.F, xa, xb, y - wd / 2, y + wd / 2, z - 0.03, z + hh, skip='-z')
        z += hh - 0.03


def plate_rack(b, x_wall, ya, yb):
    """Hanging plate rack (polka na talerze) on the room face of a wall at x_wall (room toward -x):
    a shelf on two brackets with a rail, painted plates standing on it."""
    z = 1.5
    b.box(DARK, b.F, x_wall - 0.2, x_wall, ya, yb, z - 0.025, z, skip='+x')
    b.box(DARK, b.F, x_wall - 0.2, x_wall - 0.18, ya, yb, z, z + 0.06, skip='+x-z')
    b.box(DARK, b.F, x_wall - 0.03, x_wall, ya, yb, z + 0.3, z + 0.34, skip='+x')
    for yy in (ya + 0.04, yb - 0.04):
        b.box(DARK, b.F, x_wall - 0.2, x_wall, yy - 0.015, yy + 0.015, z - 0.18, z - 0.025, skip='+x+z')
    n = int((yb - ya - 0.1) / 0.24)
    for k in range(n):
        yc = ya + 0.08 + 0.12 + k * 0.24
        c = Vector((x_wall - 0.08, yc, z + 0.112))
        ax = Vector((math.cos(math.radians(14)), 0, math.sin(math.radians(14)))) * 0.006
        b.cyl(FRAME, c - ax, c + ax, 0.105, segs=8)


def picture(b, F, u, z, y=0.0, w=0.34, h=0.44):
    """Holy picture in a dark frame hung tilted forward from a wall (frame F: x along, +y into the room)."""
    tilt = math.radians(12)
    c = F.p(u, y + 0.03 + math.sin(tilt) * h / 2, z)
    ex = F.dir(1, 0, 0)
    ez = Vector((0, 0, 1)) * math.cos(tilt) + F.dir(0, 1, 0) * math.sin(tilt)
    ey = ez.cross(ex)
    rot = Matrix((ex, ey, ez)).transposed()
    b.obox(DARK, c, (w, 0.025, h), rot)
    b.obox('bld_plaster_ochre', c + ey * 0.014, (w - 0.07, 0.004, h - 0.07), rot)


def octa(b, mat, c, r, h):
    """Octahedron (a tissue-paper ball or a straw rhomb of a pajak): radius r, half height h."""
    c = Vector(c)
    ring = [c + Vector((math.cos(a) * r, math.sin(a) * r, 0.0)) for a in (0.3, 0.3 + math.pi / 2, 0.3 + math.pi, 0.3 + 1.5 * math.pi)]
    for tip in (c + Vector((0, 0, h)), c - Vector((0, 0, h))):
        for i in range(4):
            q = [ring[i], ring[(i + 1) % 4], tip]
            m = (ring[i] + ring[(i + 1) % 4] + tip) / 3
            b.poly(mat, q, normal=m - c)


def rod(b, mat, p0, p1, r=0.006):
    """Thin round member (cord, straw tube, chain) as a three-sided prism."""
    b.cyl(mat, p0, p1, r, segs=3, caps=(False, False))


def cone(b, mat, c, z0, z1, r0, r1, segs=8, both=True):
    """Truncated cone (lamp shade) about the vertical through c, from z0 (radius r0) to z1 (radius r1)."""
    for i in range(segs):
        a, a2 = 2 * math.pi * i / segs, 2 * math.pi * (i + 1) / segs
        p = [Vector((c[0] + math.cos(t) * r, c[1] + math.sin(t) * r, z)) for (t, r, z) in ((a, r0, z0), (a2, r0, z0), (a2, r1, z1), (a, r1, z1))]
        out = Vector((math.cos((a + a2) / 2), math.sin((a + a2) / 2), (r0 - r1) / max(1e-6, z1 - z0)))
        b.poly(mat, p, normal=out)
        if both:
            b.poly(mat, list(reversed(p)), normal=-out)


def pajak(b, x, y, zt):
    """Straw 'spider' (pajak), the Lowicz-Mazovian ceiling ornament of rye-straw tubes and tissue-paper
    balls: a straw rhomb on a cord, a hoop on eight straw legs with hanging chains and coloured balls."""
    st = 'bld_thatch'
    paper = ('bld_roof_tin', 'bld_wood_paint', 'bld_plaster_ochre', 'bld_roof_tin')
    rod(b, st, (x, y, zt), (x, y, zt - 0.47), 0.007)
    octa(b, st, (x, y, zt - 0.27), 0.11, 0.15)
    octa(b, 'bld_roof_tin', (x, y, zt - 0.48), 0.045, 0.05)
    zh, rh = zt - 0.2, 0.3
    pts = [Vector((x + math.cos(2 * math.pi * k / 8) * rh, y + math.sin(2 * math.pi * k / 8) * rh, zh)) for k in range(8)]
    for k in range(8):
        rod(b, st, pts[k], pts[(k + 1) % 8], 0.006)
        rod(b, st, (x, y, zt - 0.03), pts[k], 0.005)
        lo = pts[k] - Vector((0, 0, 0.16 if k % 2 else 0.24))
        rod(b, st, pts[k], lo, 0.004)
        octa(b, paper[k % 4], lo - Vector((0, 0, 0.03)), 0.032, 0.035)


def hanging_lamp(b, x, y, zt, zl):
    """Paraffin lamp hung over the table: rod from the ceiling, white enamel shade, glass chimney, brass
    (dark) oil font. zl: bottom of the font."""
    rod(b, 'bld_iron', (x, y, zt), (x, y, zl + 0.33), 0.006)
    cone(b, FRAME, (x, y), zl + 0.33, zl + 0.2, 0.05, 0.21, segs=8)
    b.cyl(B.GLASS, (x, y, zl + 0.08), (x, y, zl + 0.3), 0.028, segs=6, caps=(False, False))
    b.cyl('bld_iron', (x, y, zl), (x, y, zl + 0.08), 0.06, segs=8)
    for k in range(3):                       # three-armed frame from the font to the shade rim
        a = 2 * math.pi * k / 3 + 0.4
        ca, sa = math.cos(a), math.sin(a)
        rod(b, 'bld_iron', (x + ca * 0.055, y + sa * 0.055, zl + 0.06), (x + ca * 0.195, y + sa * 0.195, zl + 0.205), 0.004)


def crucifix(b, F, u, z, y=0.0):
    """Dark wooden cross with a white corpus, hung on a wall (frame F: x along, +y into the room)."""
    S = F.sub(u, y, 0.0)
    b.box(DARK, S, -0.025, 0.025, 0.0, 0.03, z - 0.25, z + 0.25, skip='-y')
    b.box(DARK, S, -0.15, 0.15, 0.0, 0.03, z + 0.08, z + 0.13, skip='-y')
    b.box(FRAME, S, -0.012, 0.012, 0.03, 0.045, z - 0.14, z + 0.09, skip='-y')
    b.box(FRAME, S, -0.11, 0.11, 0.03, 0.045, z + 0.092, z + 0.118, skip='-y')


def towel(b, F, uc, zt, half=0.2, out=0.14, drop=0.5, w=0.15):
    """Embroidered linen towel (recznik) draped over a holy picture (frame F: x along the wall, +y into
    the room): across the picture's tilted top edge (zt), both ends hanging down with a red band."""
    b.box('bld_textile', F, uc - half, uc + half, out - 0.012, out + 0.012, zt, zt + 0.03)
    for s in (-1, 1):
        ua, ub = sorted((uc + s * half, uc + s * (half - w)))
        b.box('bld_textile', F, ua, ub, out, out + 0.008, zt - drop, zt, skip='+z')
        b.box('bld_roof_tin', F, ua + 0.01, ub - 0.01, out + 0.008, out + 0.011, zt - drop + 0.05, zt - drop + 0.11, skip='-y')


def spinning_wheel(b, x, y, yaw=0.0):
    """Treadle spinning wheel (kolowrotek): sloping stock on three splayed legs, wheel on two uprights,
    spindle (flyer) at the low end, distaff with a hank of flax. Spinner sits at -y."""
    S = b.F.sub(x, y, 0.0, yaw)
    m = DARK
    P = lambda a, bb, c: S.p(a, bb, c)  # noqa: E731
    b.obox(m, P(0.0, 0.0, 0.44), (0.72, 0.16, 0.06), Matrix.Rotation(S.yaw, 3, 'Z') @ Matrix.Rotation(math.radians(-6), 3, 'Y'))
    for (lx, ly) in ((0.3, -0.06), (0.3, 0.06), (-0.3, 0.0)):
        stick(b, m, P(lx * 0.9, ly * 0.8, 0.42), P(lx * 1.15, ly * 2.2, 0.0), 0.035, 0.035)
    wc = P(0.12, 0.0, 0.76)
    for sy in (-1, 1):
        stick(b, m, P(0.12, sy * 0.045, 0.46), P(0.12, sy * 0.045, 0.82), 0.035, 0.03)
    ax = S.dir(0, 1, 0)
    e1, e2 = Vector((0, 0, 1)), S.dir(1, 0, 0)
    n, ro, ri, hw = 12, 0.27, 0.24, 0.016
    ring_o = [wc + (e1 * math.cos(2 * math.pi * i / n) + e2 * math.sin(2 * math.pi * i / n)) * ro for i in range(n)]
    ring_i = [wc + (e1 * math.cos(2 * math.pi * i / n) + e2 * math.sin(2 * math.pi * i / n)) * ri for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        rad = (ring_o[i] + ring_o[j]) / 2 - wc
        b.poly(m, [ring_o[i] - ax * hw, ring_o[j] - ax * hw, ring_o[j] + ax * hw, ring_o[i] + ax * hw], normal=rad)
        b.poly(m, [ring_i[i] - ax * hw, ring_i[j] - ax * hw, ring_i[j] + ax * hw, ring_i[i] + ax * hw], normal=-rad)
        for s in (-1, 1):
            b.poly(m, [ring_o[i] + ax * hw * s, ring_o[j] + ax * hw * s, ring_i[j] + ax * hw * s, ring_i[i] + ax * hw * s], normal=ax * s)
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.26
        rod(b, m, wc, wc + (e1 * math.cos(a) + e2 * math.sin(a)) * ri, 0.008)
    b.cyl(m, wc - ax * 0.06, wc + ax * 0.06, 0.03, segs=6)
    # flyer post and spindle at the low end, distaff with flax
    stick(b, m, P(-0.28, 0.0, 0.46), P(-0.28, 0.0, 0.66), 0.04, 0.04)
    rod(b, m, P(-0.36, 0.0, 0.66), P(-0.14, 0.0, 0.66), 0.012)
    rod(b, 'bld_iron', wc, P(-0.2, 0.0, 0.66), 0.002)
    stick(b, m, P(-0.33, 0.04, 0.46), P(-0.4, 0.12, 1.02), 0.025, 0.025)
    octa(b, 'bld_textile', P(-0.4, 0.12, 1.05), 0.07, 0.13)
    # treadle
    b.obox(m, P(0.05, -0.12, 0.06), (0.4, 0.1, 0.025), Matrix.Rotation(S.yaw, 3, 'Z'))
    b.col('wood', S, -0.42, 0.42, -0.18, 0.18, 0.0, 1.05)


def bench(b, F, x, y, w=1.4, yaw=0.0):
    """Kit bench plus its collider. The seat is at 0.46 m but the box stops at 0.39 m: the game's
    navigation grid ignores boxes ending less than 0.45 m above the ground, so with the floor up to 6 cm
    above the ground (the kit row) benches do not close nav cells; standing on one sinks 7 cm."""
    B.bench(b, F, x, y, w=w, yaw=yaw)
    b.col('wood', F.sub(x, y, 0, yaw), -w / 2, w / 2, -0.17, 0.17, 0.0, 0.39)


def chair(b, F, x, y, yaw=0.0):
    """Kit chair plus a collider for its seat (low, like the bench's: the back is not collided)."""
    B.chair(b, F, x, y, yaw=yaw)
    b.col('wood', F.sub(x, y, 0, yaw), -0.21, 0.21, -0.21, 0.21, 0.0, 0.39)


def pail(b, x, y, z=0.0, r=0.14, h=0.28):
    """Wooden pail (wiadro klepkowe) with two iron hoops and an iron handle."""
    b.cyl(PLANKS, (x, y, z), (x, y, z + h), r, segs=8, caps=(True, False))
    b.cyl(PLANKS, (x, y, z + 0.02), (x, y, z + h - 0.01), r - 0.015, segs=8, caps=(True, False), inside=True)
    for zz in (z + 0.04, z + h - 0.07):
        b.cyl('bld_iron', (x, y, zz), (x, y, zz + 0.025), r + 0.004, segs=8, caps=(False, False))
    b.cyl('bld_iron', (x - r, y, z + h + 0.12), (x + r, y, z + h + 0.12), 0.006, segs=3, caps=(False, False))
    for sx in (-1, 1):
        rod(b, 'bld_iron', (x + sx * r, y, z + h - 0.05), (x + sx * r, y, z + h + 0.12), 0.006)


def broom(b, p_floor, p_top):
    """Birch-twig besom (miotla) leaning against a wall: handle and a tapering bundle of twigs."""
    p0, p1 = Vector(p_floor), Vector(p_top)
    d = (p1 - p0).normalized()
    stick(b, DARK, p0 + d * 0.3, p1, 0.03, 0.03, up=(0, 0, 1) if abs(d.z) < 0.99 else (1, 0, 0))
    c = p0 + d * 0.2
    b.obox('bld_thatch', c, (0.42, 0.18, 0.08), rot_x_to(d, (1, 0, 0)))
    b.obox('bld_iron', p0 + d * 0.38, (0.05, 0.09, 0.05), rot_x_to(d, (1, 0, 0)))


def stove(b, x0, x1, y0, y1):
    """Whitewashed bread oven (piec chlebowy) in the back corner with the cooking range (kuchnia) in front
    of it: iron hot plate with two ring lids, fire and ash doors, oven mouth, flue breast to the ceiling."""
    zo = 1.25
    b.box(WHITE, b.F, x0, x1, y0, y1, 0.0, zo - 0.08, skip='-z+y+x')
    b.box(WHITE, b.F, x0 - 0.03, x1, y0 - 0.03, y1, zo - 0.08, zo, skip='+y+x')
    # oven mouth (czelusc) with an iron door above the range
    xm = (x0 + x1) / 2 - 0.1
    b.box('bld_iron', b.F, xm - 0.24, xm + 0.24, y0 - 0.015, y0, 0.92, 1.1, skip='+y')
    b.col('brick', b.F, x0, x1, y0, y1, 0.0, zo)
    # range in front of the oven
    ry0 = y0 - 0.62
    b.box(WHITE, b.F, x0 + 0.1, x1, ry0, y0, 0.0, 0.78, skip='-z+z+x')
    b.box('bld_iron', b.F, x0 + 0.08, x1, ry0 - 0.02, y0, 0.78, 0.82, skip='+x')
    for xc in (x0 + 0.42, x0 + 0.82):
        b.cyl('bld_iron', (xc, ry0 + 0.3, 0.82), (xc, ry0 + 0.3, 0.835), 0.11, segs=8, caps=(False, True))
    b.box('bld_iron', b.F, x0 + 0.3, x0 + 0.62, ry0 - 0.012, ry0, 0.42, 0.66, skip='+y')
    b.box('bld_iron', b.F, x0 + 0.32, x0 + 0.58, ry0 - 0.012, ry0, 0.12, 0.28, skip='+y')
    b.box('bld_iron', b.F, x1 - 0.5, x1 - 0.12, ry0 - 0.012, ry0, 0.3, 0.62, skip='+y')
    b.cyl('bld_iron', (x0 + 0.15, ry0 - 0.07, 0.7), (x1 - 0.1, ry0 - 0.07, 0.7), 0.009, segs=4, caps=(False, False))
    b.col('brick', b.F, x0 + 0.1, x1, ry0, y0, 0.0, 0.82)
    return xm


def ladder(b, x, ya, yb, z_top, w=0.46):
    """Attic ladder leaning from the floor at ya to the hatch edge at yb (z_top)."""
    for sx in (-1, 1):
        stick(b, DARK, (x + sx * w / 2, ya, 0.0), (x + sx * w / 2, yb, z_top), 0.06, 0.08, up=(0, 1, 0))
    n = 7
    for k in range(1, n + 1):
        t = k / (n + 1)
        yy, zz = ya + (yb - ya) * t, z_top * t
        b.cyl(DARK, (x - w / 2, yy, zz), (x + w / 2, yy, zz), 0.02, segs=4, caps=(False, False))
    b.col('wood', b.F, x - w / 2 - 0.04, x + w / 2 + 0.04, min(ya, yb) - 0.04, max(ya, yb) + 0.04, 0.0, z_top)


def interior(b, z_wall):
    zc = z_wall - SLAB                   # ceiling
    # --- floors: boards in the rooms, rough planks in the hall ----------------------------------
    B.slab(b, IX0, IX1, IY0, IY1, 0.0, 0.6, top='bld_floor_boards', regions=[((-PX, PX, IY0, IY1), PLANKS)], bottom=None, col='wood')
    # attic floor = ceilings: lime-washed in the rooms, bare boards in the hall
    for (a, c, under) in ((IX0, -PX, LIME), (-PX, PX, PLANKS), (PX, IX1, LIME)):
        B.slab(b, a, c, IY0, IY1, z_wall, SLAB, top=PLANKS, bottom=under, col='wood', edge=PLANKS)
    # --- partitions (log walls): bare logs toward the hall, lime-wash in the rooms ----------------
    du = (-IDOOR_W / 2 - IY0, IDOOR_W / 2 - IY0)
    for sx in (-1, 1):
        xh = sx * (PX - PT / 2)          # hall face
        if sx < 0:
            p0, p1 = (xh, IY0), (xh, IY1)    # walking +y, outside (+x) = hall
        else:
            p0, p1 = (xh, IY1), (xh, IY0)    # walking -y, outside (-x) = hall
        u0, u1 = du                      # same on both walls (u runs from opposite ends): door at y = 0
        op = B.Opening('door', u0, u1, 0.0, IDOOR_H, reveal_mat=DARK, reveal_mat_in=DARK, sill_mat=DARK, frame_y=PT / 2)
        F = B.wall(b, p0, p1, PT, 0.0, zc, [op], out=LOGS, inn=LIME, caps=(False, False), top=False, col='wood')
        board_door(b, F, u0, u1, 0.0, IDOOR_H, PT, open_deg=90, hinge='left' if sx < 0 else 'right', leaf=DARK, straps=False)
        b.door_marker(F, (u0 + u1) / 2, PT / 2, 0.0)
    # main beams (sosreby) across each room and the hall, along x at y = 0
    for (a, c) in ((IX0, -PX - PT / 2), (-PX + PT / 2, PX - PT / 2), (PX + PT / 2, IX1)):
        b.box(DARK, b.F, a, c, -0.11, 0.11, zc - 0.22, zc, skip='-x+x+z')
        b.col('wood', b.F, a, c, -0.11, 0.11, zc - 0.22, zc)
    # --- izba (left) ----------------------------------------------------------------------------
    xr = -PX - PT / 2                    # room face of the left partition
    stove(b, xr - 1.55, xr, IY1 - 1.3, IY1)
    for (px, py, pr, ph) in ((xr - 1.03, IY1 - 1.6, 0.11, 0.17), (xr - 0.62, IY1 - 1.62, 0.13, 0.22)):
        b.cyl('bld_iron', (px, py, 0.835), (px, py, 0.835 + ph), pr, segs=8, caps=(False, True))
    # flue breast from the oven up through the ceiling (the chimney comes out at the ridge)
    b.box(WHITE, b.F, xr - 0.6, xr, IY1 - 0.62, IY1, 1.25, zc, skip='-z+z+x+y')
    b.col('brick', b.F, xr - 0.6, xr, IY1 - 0.62, IY1, 1.25, zc)
    bx, by = IX0 + 1.02, IY1 - 0.64
    B.bed(b, b.F, bx, by, yaw=-math.pi / 2, w=1.2, L=2.0)
    pillows(b, IX0 + 0.06, by, 1.2)
    chest(b, b.F, IX0 + 0.3, 0.55, yaw=math.pi / 2)
    # holy corner: table with a linen cloth, benches under the windows and along the gable wall, pictures
    tx, ty, tw, td = IX0 + 1.05, IY0 + 0.82, 1.25, 0.82
    B.table(b, b.F, tx, ty, w=tw, d=td)
    b.box('bld_textile', b.F, tx - tw / 2 - 0.04, tx + tw / 2 + 0.04, ty - td / 2 - 0.04, ty + td / 2 + 0.04, 0.58, 0.765, skip='-z')
    plate_rack(b, xr, IY0 + 0.45, IY0 + 1.65)
    # spinning wheel in the light of the front window by the partition (no window position there)
    spinning_wheel(b, xr - 0.72, IY0 + 0.62, yaw=math.radians(-12))
    bench(b, b.F, IX0 + 1.15, IY0 + 0.19, w=1.9)
    bench(b, b.F, IX0 + 0.19, IY0 + 1.45, w=1.5, yaw=math.pi / 2)
    chair(b, b.F, IX0 + 2.0, IY0 + 0.85, yaw=math.pi / 2)
    Fl = B.Frame((IX0, IY1, 0), -math.pi / 2)    # left wall seen from the room: x along -y, +y = +x
    for (yy, zz) in ((IY0 + 0.32, 1.72), (IY0 + 0.86, 1.8), (IY0 + 1.4, 1.72)):
        picture(b, Fl, IY1 - yy, zz)
    # the middle (main) picture carries an embroidered towel over its top edge
    towel(b, Fl, IY1 - (IY0 + 0.86), 1.8 + math.cos(math.radians(12)) * 0.22, half=0.2, w=0.13)
    Ffr = B.Frame((IX0, IY0, 0), 0.0)          # front wall seen from the room
    crucifix(b, Ffr, 0.4, 1.72)
    # paraffin lamp over the table, straw pajak in the middle of the room
    hanging_lamp(b, tx, ty, zc, 1.5)
    pajak(b, -3.55, -1.25, zc)
    # --- hall -----------------------------------------------------------------------------------
    b.box(DARK, b.F, 0.25, 1.05, IY0 + 0.25, IY0 + 1.05, zc - 0.03, zc, skip='+z')   # attic hatch
    ladder(b, 0.65, IY0 + 1.75, IY0 + 1.1, zc - 0.03)
    barrel(b, HX0 + 0.33, IY1 - 0.4, r=0.28, h=0.8)
    bench(b, b.F, HX0 + 0.19, IY0 + 1.6, w=1.3, yaw=math.pi / 2)
    pail(b, HX0 + 0.19, IY0 + 1.3, 0.46)
    pail(b, HX0 + 0.19, IY0 + 1.75, 0.46, r=0.13, h=0.26)
    broom(b, (HX1 - 0.34, IY1 - 0.7, 0.0), (HX1 - 0.035, IY1 - 0.62, 1.36))
    # --- alkierz (right) ------------------------------------------------------------------------
    B.bed(b, b.F, IX1 - 1.02, IY1 - 0.64, yaw=math.pi / 2, w=1.2, L=2.0)
    pillows(b, IX1 - 0.06, IY1 - 0.64, -1.2)
    Fbk = B.Frame((IX1, IY1, 0), math.pi)       # back wall seen from the room
    for (xx, zz) in ((5.25, 1.6), (4.6, 1.62)):
        picture(b, Fbk, IX1 - xx, zz, w=0.36, h=0.46)
    B.wardrobe(b, b.F, PX + PT / 2 + 0.3, IY1 - 0.95, yaw=math.pi / 2, w=1.1, d=0.56, h=1.95)
    chest(b, b.F, IX1 - 0.3, 0.35, yaw=-math.pi / 2, w=0.95)
    bench(b, b.F, PX + 1.6, IY0 + 0.19, w=1.5)
    # small table against the partition with a chair (furniture taller than 0.45 m blocks cells of the
    # game's 2 m navigation grid: kept away from the window positions and the lanes to them)
    B.table(b, b.F, PX + PT / 2 + 0.51, IY0 + 0.95, w=1.0, d=0.7, yaw=math.pi / 2)
    chair(b, b.F, PX + PT / 2 + 1.11, IY0 + 1.1, yaw=math.pi / 2)
    barrel(b, IX1 - 0.35, IY0 + 0.38)
    barrel(b, IX1 - 0.35, IY0 + 1.0, r=0.26, h=0.7)
    # sacks of grain in the front corner of the hall
    for (sx_, sy_, yaw) in ((HX0 + 0.28, IY0 + 0.25, 0.3), (HX0 + 0.62, IY0 + 0.3, -0.25)):
        sack(b, sx_, sy_, yaw)
    b.col('wood', b.F, HX0, HX0 + 0.85, IY0, IY0 + 0.5, 0.0, 0.62)


# ------------------------------------------------------------------------------------------------
def build():
    b = B.Building(ID, seed=31)
    jb = log_bounds(b)
    m0 = next(m for m in range(0, 10) if jb(m) >= 0.17)
    z_pl = jb(m0)                         # plinth top = first log joint above 17 cm
    mw = min(range(10, 20), key=lambda m: abs(jb(m) - 2.62))
    z_wall = jb(mw)                       # top of the log walls (attic floor level)
    joints = [(jb(m), jb(m + 1)) for m in range(m0, mw)]
    R = thatch_roof(b, z_wall)
    wall_top = R['wall_top']
    frames = outer_walls(b, z_pl, z_wall, wall_top, R)
    dovetails(b, joints)
    partition_ends(b, joints)
    porch(b, R)
    CX = -PX - PT / 2 - 0.3
    ridge_roll(b, R, gaps=[(CX - 0.26, CX + 0.26)])
    chimney(b, R, CX, 0.0)
    wind_boards(b, R)
    ridge_riders(b, R, skip=[(CX, 0.6)])
    interior(b, z_wall)
    info = dict(z_pl=z_pl, z_wall=z_wall, roof=R, frames=frames)
    print(f'COTTAGE z_pl={z_pl:.3f} z_wall={z_wall:.3f} wall_top={wall_top:.3f} ridge={R["z_ridge"]:.3f} eave={R["z_edge"]:.3f}')
    return b, info


EXTRA = [
    # name, camera, target, lens
    ('corner_front_right', (7.6, -5.2, 1.7), (6.0, -3.3, 1.3), 30),
    ('porch', (1.6, -7.8, 1.7), (0.0, -3.6, 1.7), 30),
    ('porch_inside', (0.25, -4.45, 1.55), (0.0, -2.5, 1.5), 18),
    ('gable_left', (-11.0, -2.5, 4.0), (-6.0, 0.0, 4.2), 30),
    ('thatch_ridge', (-3.0, -9.5, 8.6), (-1.0, 0.0, 6.0), 35),
    ('window_close', (-2.3, -5.4, 1.5), (-2.3, -3.3, 1.35), 30),
    ('back_door', (1.5, 6.6, 1.5), (0.0, 3.3, 1.2), 30),
]


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    b, info = build()
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        B.build_meshes(b)
    else:
        B.export(b, path=out_path, budget=8000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        h = info['roof']['z_ridge'] + 1.0
        B.previews(b, out, size=(W, D + 1.6, h), levels=[0.0], only=only, interiors=[
            ('izba', (-1.75, 0.6, 1.6), (-5.0, -1.6, 1.0)),
            ('izba_stove', (-5.3, -2.4, 1.65), (-2.0, 2.0, 0.9)),
            ('hall', (0.3, -2.95, 1.6), (0.0, 3.0, 1.0)),
            ('alkierz', (1.6, -2.7, 1.6), (5.0, 2.0, 0.8)),
        ])
        import bpy
        cam = bpy.data.objects.get('cam')
        sun = bpy.data.objects.get('sun')
        for (name, loc, tgt, lens) in EXTRA:
            if only and name not in only:
                continue
            B.shot(cam, os.path.join(out, name + '.png'), loc, tgt, lens=lens, sun=sun)
