"""pl_barn - Polish farm barn (stodola) of the 1930s with a lean-to shed on one gable.

A three-bay timber-frame barn of central Poland (Mazovia / Bzura country), September 1939, just after the
harvest: post-and-beam frame on a fieldstone foundation (sill beam, posts, a mid rail, wall plate, tie
beams with knee braces), clad with weathered vertical boards and battens (the battens sit on the board
joints of the shared plank texture); steep rye-straw thatched roof (strzecha) with deep eaves on rafters,
collars and battens, a straw ridge roll pinned by crossed riders (kozly), barge boards crossing at the apex
(pazdury). Drive-through threshing floor (klepisko) of planks in the middle bay with big ledged-and-braced
double doors (wrota, iron strap hinges) on both long sides: the left leaf stands open front and back (one
straight lane for the AI's navigation grid). Over the threshing floor a pole loft (gorka) carries sheaves;
on the floor a fanning mill, grain sacks, flails, sheaves. The right bay (sasiek) is full of sheaves to
under the roof behind a board partition (a pitchfork stuck in it); the left bay has been partly threshed:
its front half is open floor and the sheaves at the back are taken down in layers, a stepped stack (0.45 m
steps) that climbs to the pitching hatch in the left gable - an elevated firing position 3.6 m up. Two
boards are knocked out of the front wall of the left bay as loopholes and there is a small shuttered window
in the left gable (COVER_ points at the loopholes). On the right gable a board lean-to (szopa) with a shingle roof,
open to the front: a ladder wagon with its shaft raised, sawn boards, a chopping block, a spare wheel, and
a loophole in its end wall.

    blender -b --factory-startup --python tools/blender/buildings/pl_barn.py -- [--preview <dir>] [--no-export] [--only a,b]

Frame: origin at the floor level in the middle of the whole footprint (barn + lean-to), front (doors)
toward -Y. Materials: only the shared library (building_lib.MATERIALS).
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import building_lib as B  # noqa: E402

ID = 'pl_barn'
PL = 'bld_wood_planks'      # weathered boards (cladding, doors, partition, frame)
TH = 'bld_thatch'           # rye straw (roof, sheaves, straw litter)
ST = 'bld_stone_plinth'     # fieldstone foundation
IR = 'bld_iron'

# --- main dimensions -----------------------------------------------------------------------------
LEAN = 3.6                  # lean-to depth (x) on the right gable
OX = -LEAN / 2              # barn centre x (the whole footprint is centred on the origin)
BX0, BX1 = OX - 8.0, OX + 8.0   # barn outer faces (16 m)
BY0, BY1 = -4.0, 4.0            # (8 m)
TB = 0.03                   # board thickness
IX0, IX1, IY0, IY1 = BX0 + TB, BX1 - TB, BY0 + TB, BY1 - TB   # inner faces of the boards
FD = 0.2                    # frame depth (sill, posts, plate) inside the boards
ZF = 0.2                    # top of the fieldstone foundation = bottom of the boards
ZS = 0.42                   # top of the sill beam
ZW = 4.4                    # top of the wall plate (eaves wall height)
ZP = ZW - 0.2               # bottom of the wall plate / tie beams
PITCH, OVH, VERGE, THICK = 45.0, 0.8, 0.35, 0.35
TP = math.tan(math.radians(PITCH))
CTH = THICK / math.cos(math.radians(PITCH))   # vertical thatch thickness
BENTS = [BX0, OX - 5.0, OX - 2.0, OX + 2.0, OX + 5.0, BX1]
KX0, KX1 = OX - 1.9, OX + 1.9   # threshing-floor doorway (3.8 m clear between the jamb posts)
DH = 3.5                    # doorway height
PART_X = OX + 2.1           # right bay partition (boards on the bay side of the bent posts)
PART_H = 1.5
LEFT_Y = 0.6                # left bay: open floor in front of y = LEFT_Y, stepped stack behind it
# stepped stack in the left bay: (x_far, x_near, top) - rises toward the left gable; step 5 is long so the
# head clears the tie beam of the bent at OX - 5 (bottom at ZP)
STEPS = [(-2.55, -1.95, 0.45), (-3.15, -2.55, 0.9), (-3.75, -3.15, 1.35), (-4.35, -3.75, 1.8),
         (-5.75, -4.35, 2.25), (-6.35, -5.75, 2.7), (-6.95, -6.35, 3.15), (None, -6.95, 3.6)]
STEPS = [((IX0 if a is None else OX + a), OX + c, z) for (a, c, z) in STEPS]
# lean-to
LX0, LX1 = BX1, BX1 + LEAN
LY0, LY1 = -3.0, 3.0
L_TOP = 4.2                 # roof surface at the barn gable
L_K = math.tan(math.radians(26.0))
L_TH = 0.13
L_OVH, L_SIDE = 0.35, 0.3


def l_top(x):
    return L_TOP - (x - LX0) * L_K


def l_under(x):
    return l_top(x) - L_TH


def under_main(y):
    """Underside of the thatch at y (inside the footprint and under the eaves)."""
    return ZW + (BY1 - abs(y)) * TP


# ================================================================================================
# helpers
# ================================================================================================
def grain_rot(n, ax):
    """True if a face with normal n must have its texture turned 90 degrees so that the wood grain (the
    texture's V, along the boards) runs along the member axis ax (build_meshes' planar UV axes)."""
    U, V = B._uv_axes(Vector(n))
    return abs(U.dot(ax)) > abs(V.dot(ax)) + 1e-6


def gpoly(b, mat, pts, normal, ax):
    pts = [Vector(p) for p in pts]
    n = Vector(normal)
    b.poly(mat, pts, normal=n, uvrot=grain_rot(n, Vector(ax).normalized()))


def tbox(b, mat, F, x0, x1, y0, y1, z0, z1, skip=''):
    """Box of timber in frame F with the grain along its longest side (b.box has one texture rotation for
    all faces; a beam needs it per face)."""
    if x1 - x0 < 1e-6 or y1 - y0 < 1e-6 or z1 - z0 < 1e-6:
        return
    dims = [(x1 - x0, (1, 0, 0)), (y1 - y0, (0, 1, 0)), (z1 - z0, (0, 0, 1))]
    ax = F.dir(*max(dims)[1])
    faces = {
        '-x': ([(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)], (-1, 0, 0)),
        '+x': ([(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)], (1, 0, 0)),
        '-y': ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0)),
        '+y': ([(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)], (0, 1, 0)),
        '-z': ([(x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0)], (0, 0, -1)),
        '+z': ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)),
    }
    for k, (pts, nl) in faces.items():
        if k in skip:
            continue
        gpoly(b, mat, [F.p(*p) for p in pts], F.dir(*nl), ax)


def beam(b, mat, p0, p1, w, h, up=(0, 0, 1), skip=(), caps=True):
    """Rectangular timber between centre-line points p0, p1: w across (horizontal side), h in the plane of
    `up`, grain along the axis. skip: faces to leave out ('+s', '-s', '+t', '-t')."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    if L < 1e-6:
        return
    ax = d / L
    s = ax.cross(Vector(up))
    if s.length < 1e-6:
        s = ax.cross(Vector((0, 1, 0)))
    s.normalize()
    t = s.cross(ax).normalized()
    hs, ht = s * (w / 2), t * (h / 2)
    faces = {'+s': (s, t), '-s': (-s, t), '+t': (t, s), '-t': (-t, s)}
    for k, (n, e) in faces.items():
        if k in skip:
            continue
        nn = n * (w / 2 if k[1] == 's' else h / 2)
        ee = e * (h / 2 if k[1] == 's' else w / 2)
        gpoly(b, mat, [p0 + nn - ee, p1 + nn - ee, p1 + nn + ee, p0 + nn + ee], n, ax)
    if caps:
        for p, sg in ((p0, -1), (p1, 1)):
            b.poly(mat, [p - hs - ht, p + hs - ht, p + hs + ht, p - hs + ht], normal=ax * sg)


def pole(b, mat, p0, p1, r, segs=5, caps=False):
    """Round pole with the grain along it."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    if d.length < 1e-6:
        return
    ax = d.normalized()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.95 else Vector((1, 0, 0))
    e1 = (up - ax * up.dot(ax)).normalized()
    e2 = ax.cross(e1)
    ring = [e1 * math.cos(2 * math.pi * i / segs) * r + e2 * math.sin(2 * math.pi * i / segs) * r for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        mid = (ring[i] + ring[j]) * 0.5
        gpoly(b, mat, [p0 + ring[i], p0 + ring[j], p1 + ring[j], p1 + ring[i]], mid, ax)
    if caps:
        b.poly(mat, [p0 + v for v in ring], normal=-ax)
        b.poly(mat, [p1 + v for v in ring], normal=ax)


def board_joints(period=2.0, seed=52):
    """Joint positions (m, 0..period) of the bld_wood_planks texture (same generator as tex_planks), so cut
    boards can end on a texture joint."""
    rng = np.random.default_rng(seed)
    ws, t = [], 0.0
    while t < period - 0.3:
        w = 0.16 + 0.12 * rng.random()
        ws.append(w)
        t += w
    ws.append(period - t)
    return [float(v) for v in np.cumsum([0.0] + ws)]


JOINTS = board_joints()


def joint_near(m, side=0):
    """Nearest texture joint to texture-metre coordinate m (side=-1 / +1: the next one below / above)."""
    base = math.floor(m / 2.0) * 2.0
    cands = sorted({base - 2.0 + j for j in JOINTS} | {base + j for j in JOINTS} | {base + 2.0 + j for j in JOINTS})
    if side < 0:
        return max(c for c in cands if c <= m + 1e-9)
    if side > 0:
        return min(c for c in cands if c >= m - 1e-9)
    return min(cands, key=lambda c: abs(c - m))


def hsh(*v):
    """Deterministic 0..1 hash of a nominal position (shared vertices get the same jitter)."""
    k = 0
    for x in v:
        k = (k * 1000003 + int(round(x * 1000)) * 2654435761) & 0xFFFFFFFF
    k ^= k >> 15
    k = (k * 2246822519) & 0xFFFFFFFF
    k ^= k >> 13
    return (k & 0xFFFFFF) / float(0xFFFFFF)


def tri_quad(b, mat, a, c, d, e, normal):
    """Quad a-c-d-e as two triangles (non-planar safe), facing `normal`."""
    b.poly(mat, [a, c, d], normal=normal)
    b.poly(mat, [a, d, e], normal=normal)


def grid_surface(b, mat, P, nu, nv, normal):
    """Surface from a (nu+1) x (nv+1) grid of points P[i][j]."""
    for i in range(nu):
        for j in range(nv):
            tri_quad(b, mat, P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1], normal)


def straw(p, amp=0.05, fix_x=(), fix_y=(), fix_z=()):
    """Jittered position of a straw/sheaf surface vertex at nominal p (fix_*: coordinates that stay put,
    e.g. where the stack meets a wall)."""
    x, y, z = p
    dx = (hsh(x, y, z, 1) - 0.5) * 2 * amp
    dy = (hsh(x, y, z, 2) - 0.5) * 2 * amp
    dz = (hsh(x, y, z, 3) - 0.5) * 2 * amp
    if any(abs(x - f) < 1e-4 for f in fix_x):
        dx = 0.0
    if any(abs(y - f) < 1e-4 for f in fix_y):
        dy = 0.0
    if any(abs(z - f) < 1e-4 for f in fix_z):
        dz = 0.0
    return Vector((x + dx, y + dy, z + dz))


def leaf(b, H, D, N, lw, z0, z1, theta, th=0.05, ledges=(0.32, 1.72, 3.12), straps=True, brace=True, col=True,
         mat=PL):
    """Ledged-and-braced board leaf hung outside a wall opening. H: hinge point on the outer wall face
    (z = 0), D: unit vector along the wall from the hinge toward the closed leaf's free edge, N: outward wall
    normal; the leaf opens outward by theta (degrees). Boards outside, ledges and Z braces on the inner face,
    iron strap hinges on the outer face. Returns the leaf frame (x along the leaf, y from the outer face
    toward the wall side, z up)."""
    a = math.radians(theta)
    D, N = Vector(D).normalized(), Vector(N).normalized()
    L = D * math.cos(a) + N * math.sin(a)
    T = N * math.cos(a) - D * math.sin(a)
    piv = Vector(H) + N * (0.005 + th)          # outer face corner at the hinge (never enters the wall)
    F = B.Frame((piv.x, piv.y, 0.0), math.atan2(L.y, L.x))
    # F.uy = rotate(L, +90) ; the leaf body lies along -T from the pivot: check which sign of F.uy that is
    sg = 1.0 if F.uy.dot(-T) > 0 else -1.0
    y0, y1 = (0.0, th) if sg > 0 else (-th, 0.0)
    b.box(mat, F, 0.0, lw, y0, y1, z0, z1)
    yin = y1 if sg > 0 else y0                  # inner (wall side) face
    yout = y0 if sg > 0 else y1
    di = 1.0 if sg > 0 else -1.0                # direction of the inner side along F.y
    lt = 0.028
    # ledges and braces on the inner face
    lz = [z0 + h for h in ledges]
    for z in lz:
        yy = sorted((yin, yin + di * lt))
        tbox(b, mat, F, 0.09, lw - 0.04, yy[0], yy[1], z - 0.08, z + 0.08, skip='+y' if di < 0 else '-y')
    if brace:
        for za, zb in zip(lz, lz[1:]):
            # from the hinge side low to the free side high (compression brace)
            pa = F.p(0.2, yin + di * lt / 2, za + 0.1)
            pb = F.p(lw - 0.2, yin + di * lt / 2, zb - 0.1)
            beam(b, mat, pa, pb, 0.15, lt, up=F.dir(0, di, 0))
    if straps:
        do = -di
        for z in lz:
            yy = sorted((yout, yout + do * 0.007))
            # strap tapering to a point, and the hinge eye round the pintle
            ya_, yb_ = sorted((yout, yout + do * 0.007))
            yf = yb_ if do > 0 else ya_
            pts = [(-0.03, yf, z - 0.035), (1.1, yf, z - 0.03), (1.25, yf, z), (1.1, yf, z + 0.03), (-0.03, yf, z + 0.035)]
            b.fpoly(IR, F, pts, (0, do, 0))
            b.fpoly(IR, F, [(-0.03, ya_, z - 0.035), (1.1, ya_, z - 0.03), (1.1, yb_, z - 0.03), (-0.03, yb_, z - 0.035)], (0, 0, -1))
            b.fpoly(IR, F, [(-0.03, yb_, z + 0.035), (1.1, yb_, z + 0.03), (1.1, ya_, z + 0.03), (-0.03, ya_, z + 0.035)], (0, 0, 1))
    if col:
        b.col('wood', F, 0.0, lw, min(y0, y1), max(y0, y1), z0, z1)
    return F


# ================================================================================================
# structure
# ================================================================================================
def foundation(b):
    """Fieldstone foundation under the boarded walls (0.6 m below the floor to ZF), projecting 8 cm
    outside the boards; broken for the doorways, which get stone thresholds at floor level."""
    pr, inn = 0.08, FD
    zb = -0.6
    segs = [
        # front and back: corner to doorway, doorway to corner
        (BX0 - pr, KX0, BY0 - pr, BY0 + inn), (KX1, BX1 + pr, BY0 - pr, BY0 + inn),
        (BX0 - pr, KX0, BY1 - inn, BY1 + pr), (KX1, BX1 + pr, BY1 - inn, BY1 + pr),
        # gables
        (BX0 - pr, BX0 + inn, BY0 + inn, BY1 - inn), (BX1 - inn, BX1 + pr, BY0 + inn, BY1 - inn),
    ]
    for (x0, x1, y0, y1) in segs:
        b.box(ST, b.F, x0, x1, y0, y1, zb, ZF, skip='-z')
        b.col('concrete', b.F, x0, x1, y0, y1, zb, ZF)
    for (y0, y1) in ((BY0 - 0.12, BY0 + inn), (BY1 - inn, BY1 + 0.12)):
        b.box(ST, b.F, KX0, KX1, y0, y1, zb, 0.0, skip='-z-x+x')
        b.col('concrete', b.F, KX0, KX1, y0, y1, zb, 0.0)


def floors(b):
    """Plank floor (threshing floor and the bays, which were boarded against damp and mice) with loose straw
    lying about; the ground collider."""
    x0, x1, y0, y1 = BX0 + FD, BX1 - FD, BY0 + FD, BY1 - FD
    B.slab(b, x0, x1, y0, y1, 0.0, 0.6, top=PL, bottom=None, col='earth')
    # loose straw lying about on the boards
    for (cx, cy, rx, ry, seed) in ((OX - 6.0, -2.3, 1.1, 0.7, 1), (OX - 7.4, -0.9, 0.7, 0.8, 2), (OX - 3.1, -0.2, 0.9, 0.5, 3),
                                   (OX + 0.6, 2.4, 0.9, 1.1, 4), (OX + 1.3, -2.9, 0.6, 0.6, 5)):
        straw_patch(b, cx, cy, rx, ry, seed)


def straw_patch(b, cx, cy, rx, ry, seed, z=0.006, n=5, h=0.035):
    """Loose straw strewn on the floor: a thin layer with a ragged (star-shaped) edge lying flat on the boards
    and a slightly raised middle. Flat faces keep the straw texture running one way across it."""
    out, inn = [], []
    for i in range(2 * n):
        a = 2 * math.pi * (i + 0.35 * (hsh(cx, i, seed) - 0.5)) / (2 * n)
        k = (0.95 + 0.3 * hsh(cx, cy, i, seed)) if i % 2 == 0 else (0.5 + 0.25 * hsh(cy, cx, i, seed))
        out.append(Vector((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k, z)))
    for i in range(n):
        a = 2 * math.pi * (2 * i) / (2 * n)
        k = 0.38 + 0.12 * hsh(cy, i, seed + 9)
        inn.append(Vector((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k, z + h)))
    up = (0, 0, 1)
    for i in range(n):
        j = (i + 1) % n
        o0, o1, o2 = out[2 * i], out[2 * i + 1], out[(2 * i + 2) % (2 * n)]
        b.poly(TH, [inn[i], o0, o1], normal=up)
        b.poly(TH, [inn[i], o1, inn[j]], normal=up)
        b.poly(TH, [inn[j], o1, o2], normal=up)
    b.poly(TH, inn, normal=up)


def walls(b, R):
    """Boarded walls (3 cm boards, collider per piece around the openings) on the frame."""
    hole = dict(reveal_mat=PL, reveal_mat_in=PL, sill_mat=PL, frame_y=0.015)
    # --- front: wrota + two loopholes of knocked-out boards in the left bay -----------------------
    ops = [B.Opening('plain', KX0 - BX0, KX1 - BX0, 0.0, DH, **hole)]
    for xc in LOOPHOLES:
        for (a, c, zb, zt) in loophole_rects(xc):
            ops.append(B.Opening('hole', a - BX0, c - BX0, zb, zt, **hole))
    Ff = B.wall(b, (BX0, BY0), (BX1, BY0), TB, ZF, ZW, ops, out=PL, inn=PL, caps=(False, False), top=False, col='wood')
    # --- back: wrota ----------------------------------------------------------------------------
    ops = [B.Opening('plain', BX1 - KX1, BX1 - KX0, 0.0, DH, **hole)]
    Fb = B.wall(b, (BX1, BY1), (BX0, BY1), TB, ZF, ZW, ops, out=PL, inn=PL, caps=(False, False), top=False, col='wood')
    # --- left gable: small window low, pitching hatch high, vent at the apex ----------------------
    lo = [B.Opening('plain', BY1 - GW_Y1, BY1 - GW_Y0, GW_Z0, GW_Z1, **hole)]
    hi = [B.Opening('plain', BY1 - HT_Y1, BY1 - HT_Y0, HT_Z0, HT_Z1, **hole),
          B.Opening('plain', BY1 - 0.18, BY1 + 0.18, VENT_Z0, VENT_Z1, **hole)]
    Fl = B.wall(b, (BX0, BY1), (BX0, BY0), TB, ZF, ZW, lo, out=PL, inn=PL, caps=(False, False), top=False, col='wood')
    B.wall(b, (BX0, BY1), (BX0, BY0), TB, ZW, R['z_ridge'], hi, out=PL, inn=PL, caps=(False, False), top=False,
           clip=R['clip']['left'], col=None)
    gable_cols(b, Fl, R, hi)
    # --- right gable (behind the lean-to): vent at the apex -------------------------------------
    hi_r = [B.Opening('plain', -BY0 - 0.18, -BY0 + 0.18, VENT_Z0, VENT_Z1, **hole)]
    Fr = B.wall(b, (BX1, BY0), (BX1, BY1), TB, ZF, ZW, [], out=PL, inn=PL, caps=(False, False), top=False, col='wood')
    B.wall(b, (BX1, BY0), (BX1, BY1), TB, ZW, R['z_ridge'], hi_r, out=PL, inn=PL, caps=(False, False), top=False,
           clip=R['clip']['right'], col=None)
    gable_cols(b, Fr, R, hi_r)
    # battens over the board joints (texture coordinate along a wall = u + c, see battens())
    flat = lambda u: ZW - 0.02  # noqa: E731
    front_ops = [(KX0 - BX0, KX1 - BX0, -1.0, DH)] + [(a - BX0, c - BX0, zb, zt) for xc in LOOPHOLES
                                                       for (a, c, zb, zt) in loophole_rects(xc)]
    battens(b, Ff, BX1 - BX0, BX0, ZF, flat, front_ops)
    battens(b, Fb, BX1 - BX0, -BX1, ZF, flat, [(BX1 - KX1, BX1 - KX0, -1.0, DH)])
    for (Fw, side, c, ops) in ((Fl, 'left', -BY1, lo + hi), (Fr, 'right', BY0, hi_r)):
        clip = R['clip'][side]
        battens(b, Fw, BY1 - BY0, c, ZF, lambda u, cl=clip: min(cc - a * u for (a, bb, cc) in cl) - 0.03,
                [(o.u0, o.u1, o.zb, o.zt) for o in ops])
    return {'front': Ff, 'back': Fb, 'left': Fl, 'right': Fr}


def battens(b, F, L, c, z0, top, ops):
    """Vertical battens (listwy) nailed over the board joints of a boarded wall (frame F, outer face at
    y = 0). The plank texture coordinate along every outer wall is u + c (uv offset 0), so the battens sit
    on the texture's joints. top(u): batten top; ops: openings (u0, u1, zb, zt) the battens stop at."""
    k0 = int(math.floor(c / 2.0)) - 2
    us = []
    for k in range(k0, k0 + int(L / 2.0) + 5):
        for j in JOINTS[:-1]:
            u = 2.0 * k + j - c
            if 0.16 < u < L - 0.24:
                us.append(u)
    for u in us:
        segs = [(z0, top(u))]
        for (o0, o1, zb, zt) in ops:
            if not (o0 - 0.07 < u < o1 - 0.014):
                continue
            new = []
            for (s0, s1) in segs:
                if zt <= s0 or zb >= s1:
                    new.append((s0, s1))
                    continue
                if zb > s0:
                    new.append((s0, zb))
                if zt < s1:
                    new.append((zt, s1))
            segs = new
        for (s0, s1) in segs:
            if s1 - s0 > 0.08:
                tbox(b, PL, F, u + 0.014, u + 0.07, -0.018, 0.0, s0, s1, skip="+y-z+z")


# openings
LOOPHOLES = [OX - 6.55, OX - 3.75]          # centres (x) of the knocked-out boards in the front wall
GW_Y0, GW_Y1, GW_Z0, GW_Z1 = -2.4, -1.7, 0.8, 1.45      # left gable window
HT_Y0, HT_Y1, HT_Z0, HT_Z1 = 1.15, 2.05, ZW + 0.05, ZW + 1.15   # left gable pitching hatch
VENT_Z0, VENT_Z1 = 7.05, 7.45


def loophole_rects(xc):
    """Three adjacent boards knocked out (ragged ends), edges on the texture's board joints. Front wall
    texture u = x (uv offset 0)."""
    j0 = joint_near(xc - 0.28)
    j1 = joint_near(j0 + 0.12, side=1)
    j2 = joint_near(j1 + 0.12, side=1)
    j3 = joint_near(j2 + 0.12, side=1)
    return [(j0, j1, 0.8, 1.7), (j1, j2, 0.74, 1.76), (j2, j3, 0.84, 1.66)]


def gable_cols(b, Fw, R, ops):
    """Colliders of a gable above the wall plate: grid cells under the roof underside, minus openings."""
    L = Fw.length
    clip = R['clip']['left'] if abs(Fw.o.x - BX0) < 1e-6 else R['clip']['right']

    def under(u):
        return min(c - a * u for (a, bb, c) in clip)

    us = sorted({0.0, L, *[o.u0 for o in ops], *[o.u1 for o in ops], *[k * L / 10 for k in range(11)]})
    zs = sorted({ZW, *[o.zb for o in ops], *[o.zt for o in ops], *[ZW + 0.4 * k for k in range(1, 12)]})
    zs = [z for z in zs if z <= R['z_ridge']]
    cells = set()
    for i in range(len(us) - 1):
        for j in range(len(zs) - 1):
            um, zm = (us[i] + us[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
            if any(o.u0 < um < o.u1 and o.zb < zm < o.zt for o in ops):
                continue
            if zs[j] >= max(under(us[i]), under(us[i + 1])) - 0.02:
                continue
            cells.add((i, j))
    for (i0, i1, j0, j1) in B.merge_rects(cells):
        b.col('wood', Fw, us[i0], us[i1], 0.0, TB, zs[j0], zs[j1])


def frame(b):
    """Timber frame inside the boards: sill beams, posts, mid rails, wall plates, tie beams with knee braces,
    corner boards outside."""
    s = 0.18
    # sill beams (broken at the doorways), wall plates
    for (y0, y1) in ((IY0, IY0 + FD), (IY1 - FD, IY1)):
        for (x0, x1) in ((IX0, KX0 - 0.2), (KX1 + 0.2, IX1)):
            tbox(b, PL, b.F, x0, x1, y0, y1, ZF, ZS, skip='-z')
            b.col('wood', b.F, x0, x1, y0, y1, ZF, ZS)
        tbox(b, PL, b.F, IX0, IX1, y0, y1, ZP, ZW, skip='+z')
        b.col('wood', b.F, IX0, IX1, y0, y1, ZP, ZW)
    for (x0, x1) in ((IX0, IX0 + FD), (IX1 - FD, IX1)):
        tbox(b, PL, b.F, x0, x1, IY0 + FD, IY1 - FD, ZF, ZS, skip='-z-y+y')
        b.col('wood', b.F, x0, x1, IY0 + FD, IY1 - FD, ZF, ZS)
    # posts on the long walls at every bent (door jambs are wider and stand on the foundation)
    for xb in BENTS:
        jamb = abs(abs(xb - OX) - 2.0) < 1e-6
        xa = min(max(xb - s / 2, IX0), IX1 - s)
        w = 0.2 if jamb else s
        xa = xb - w / 2 if jamb else xa
        z0 = ZF if jamb else ZS
        for (y0, y1) in ((IY0, IY0 + s), (IY1 - s, IY1)):
            tbox(b, PL, b.F, xa, xa + w, y0, y1, z0, ZP, skip='-z+z')
            b.col('wood', b.F, xa, xa + w, y0, y1, z0, ZP)
    # gable posts
    for xg, sx in ((IX0, 1), (IX1, -1)):
        for yc in (-1.0, 1.0):
            xa, xc = (xg, xg + s) if sx > 0 else (xg - s, xg)
            tbox(b, PL, b.F, xa, xc, yc - s / 2, yc + s / 2, ZS, ZP, skip='-z+z')
            b.col('wood', b.F, xa, xc, yc - s / 2, yc + s / 2, ZS, ZP)
    # mid rails between the posts on all walls (boards are nailed to sill, rail and plate)
    zr0, zr1 = 2.02, 2.16
    xs = [IX0 + s] + sorted(x for x in BENTS[1:-1]) + [IX1 - s]
    for (y0, y1) in ((IY0, IY0 + 0.12), (IY1 - 0.12, IY1)):
        for xa, xc in zip(xs, xs[1:]):
            a = xa + (0.1 if xa > IX0 + s + 1e-6 else 0.0)
            c = xc - (0.1 if xc < IX1 - s - 1e-6 else 0.0)
            if KX0 - 0.15 < (a + c) / 2 < KX1 + 0.15:
                continue
            tbox(b, PL, b.F, a, c, y0, y1, zr0, zr1, skip='-x+x')
            b.col('wood', b.F, a, c, y0, y1, zr0, zr1)
    for xg, sx in ((IX0, 1), (IX1, -1)):
        xa, xc = (xg, xg + 0.12) if sx > 0 else (xg - 0.12, xg)
        for (ya, yc) in ((IY0 + s, -1.09), (-0.91, 0.91), (1.09, IY1 - s)):
            tbox(b, PL, b.F, xa, xc, ya, yc, zr0, zr1, skip='-y+y')
            b.col('wood', b.F, xa, xc, ya, yc, zr0, zr1)
    # door heads
    for (y0, y1) in ((IY0, IY0 + FD), (IY1 - FD, IY1)):
        tbox(b, PL, b.F, KX0, KX1, y0, y1, DH, DH + 0.2, skip='-x+x')
        b.col('wood', b.F, KX0, KX1, y0, y1, DH, DH + 0.2)
    # tie beams across every bent (on the plates) and knee braces from the posts
    for xb in BENTS:
        xa = min(max(xb - 0.1, IX0), IX1 - 0.2)
        tbox(b, PL, b.F, xa, xa + 0.2, IY0, IY1, ZP - 0.03, ZP + 0.24, skip='-y+y')
        b.col('wood', b.F, xa, xa + 0.2, IY0, IY1, ZP - 0.03, ZP + 0.24)
        if xb in (BX0, BX1):
            continue
        for sy in (-1, 1):
            yw = (IY0 + s) if sy < 0 else (IY1 - s)
            p0 = Vector((xa + 0.1, yw - sy * 0.05, ZP - 0.85))
            p1 = Vector((xa + 0.1, yw - sy * 0.9, ZP + 0.0))
            beam(b, PL, p0, p1, 0.12, 0.14, up=(0, 1, 0))
            ya, yc = sorted((yw, yw - sy * 0.9))
            b.col('wood', b.F, xa + 0.04, xa + 0.16, ya, yc, ZP - 0.9, ZP)
    # knee braces along the long walls under the plates (from each post toward the next one)
    for xb in BENTS:
        for dirx in (-1, 1):
            if (xb == BX0 and dirx < 0) or (xb == BX1 and dirx > 0):
                continue
            if abs(abs(xb - OX) - 2.0) < 1e-6 and (xb - OX) * dirx < 0:
                continue        # no brace across the doorway
            xc = min(max(xb, IX0 + s / 2), IX1 - s / 2)
            for (yc, sy) in ((IY0 + 0.07, -1), (IY1 - 0.07, 1)):
                p0 = Vector((xc + dirx * 0.05, yc, ZP - 0.9))
                p1 = Vector((xc + dirx * 0.95, yc, ZP))
                beam(b, PL, p0, p1, 0.13, 0.12, up=(0, 1, 0))
                xa_, xc_ = sorted((xc + dirx * 0.05, xc + dirx * 0.95))
                b.col('wood', b.F, xa_, xc_, yc - 0.07, yc + 0.07, ZP - 0.9, ZP)
    # corner boards outside (narozniki)
    cw, ct = 0.15, 0.025
    for (cx, sx) in ((BX0, 1), (BX1, -1)):
        for (cy, sy) in ((BY0, 1), (BY1, -1)):
            ya, yc = sorted((cy, cy - sy * ct))
            xa, xc = sorted((cx - sx * ct, cx + sx * cw))
            tbox(b, PL, b.F, xa, xc, ya, yc, ZF, ZW - 0.05, skip='-z' + ('+y' if sy > 0 else '-y'))
            xa, xc = sorted((cx, cx - sx * ct))
            ya, yc = sorted((cy - sy * ct, cy + sy * cw))
            tbox(b, PL, b.F, xa, xc, ya, yc, ZF, ZW - 0.05, skip='-z' + ('+x' if sx > 0 else '-x') + ('-y' if sy > 0 else '+y'))
    # drip boards along the gables at the wall-plate line (gable boarding above)
    for (cx, sx) in ((BX0, -1), (BX1, 1)):
        xa, xc = sorted((cx, cx + sx * 0.1))
        tbox(b, PL, b.F, xa, xc, BY0, BY1, ZW - 0.04, ZW + 0.03, skip='+x' if sx < 0 else '-x')


def roof_frame(b, R):
    """Rafters with collars, battens under the thatch (seen from inside and under the eaves)."""
    ze = R['z_edge']
    ey0, ey1 = BY0 - OVH, BY1 + OVH
    zr = R['z_ridge']
    rw, rh = 0.12, 0.15
    lath = 0.04
    n = 16
    xs = [BX0 + 0.1 + k * (BX1 - BX0 - 0.2) / n for k in range(n + 1)]
    for k, x in enumerate(xs):
        # rafter under the battens: top at underside - lath; tails stop 0.15 short of the eave edge
        for sy in (-1, 1):
            ye = (ey0 + 0.15) if sy < 0 else (ey1 - 0.15)
            dist0 = 0.15
            z_e = ze - CTH + dist0 * TP - lath - rh / 2
            z_r = zr - CTH - lath - rh / 2
            beam(b, PL, (x, ye, z_e), (x, 0.0, z_r), rw, rh, up=(0, 0, 1), skip=('+t',))
        # collar beam
        zc = 6.7
        yc = BY1 - (zc + rh - ZW) / TP + 0.02
        beam(b, PL, (x, -yc, zc), (x, yc, zc), 0.08, 0.16, up=(0, 0, 1), caps=False)
    # battens (laty) every 0.33 m along the slopes, full length (they carry the thatch)
    xg0, xg1 = BX0 + 0.02, BX1 - 0.02
    dist = 0.25
    while dist < BY1 + OVH - 0.15:
        for sy in (-1, 1):
            y = (ey0 + dist) if sy < 0 else (ey1 - dist)
            z = ze + dist * TP - CTH
            tbox(b, PL, b.F, xg0, xg1, y - 0.025, y + 0.025, z - lath, z, skip='+z-x+x')
        dist += 0.33
    # straw ridge roll (a thick bundle laid over the apex), closed at both ends
    rr, zc0 = 0.25, zr - 0.1
    xr0, xr1 = BX0 - VERGE + 0.02, BX1 + VERGE - 0.02
    b.cyl(TH, (xr0, 0.0, zc0), (xr1, 0.0, zc0), rr, segs=8, arc=(-1.9, 1.9), caps=(False, False))
    arcp = [Vector((0.0, math.sin(-1.9 + 3.8 * i / 8) * rr, zc0 + math.cos(-1.9 + 3.8 * i / 8) * rr)) for i in range(9)]
    for xx, sg in ((xr0, -1), (xr1, 1)):
        pts = [Vector((xx, p.y, p.z)) for p in arcp]
        b.poly(TH, pts, normal=(sg, 0, 0))
    # ridge riders (kozly): pairs of crossed poles straddling the ridge roll, tied where they cross
    z_top = zc0 + rr + 0.05
    xa_, xb_, nr = BX0 - VERGE + 0.35, BX1 + VERGE - 0.35, 14     # about 1.2 m apart
    for k in range(nr):
        x = xa_ + k * (xb_ - xa_) / (nr - 1)
        for sy in (-1, 1):
            a = Vector((x, sy * 0.7, zr - 0.7 * TP + 0.06))
            m = Vector((x, 0.0, z_top))
            c = m + (m - a).normalized() * 0.28
            pole(b, PL, a, c, 0.04, segs=4)
    # barge boards along the verges, crossing above the apex (pazdury)
    for (xv, sx) in ((BX0 - VERGE, -1), (BX1 + VERGE, 1)):
        for sy in (-1, 1):
            y_e = ey0 if sy < 0 else ey1
            off = -0.235
            a = Vector((xv + sx * 0.02, y_e, ze + off))
            c = Vector((xv + sx * 0.02, -sy * 0.55, zr + 0.55 * TP + off))
            beam(b, PL, a, c, 0.035, 0.3, up=(0, 0, 1))


def roof_cols(b, R):
    """Stepped collider bands along both slopes (the attic is open: hay and the loft are up there)."""
    ze, zr = R['z_edge'], R['z_ridge']
    ey0, ey1 = BY0 - OVH, BY1 + OVH
    step = 0.3
    xg0, xg1 = BX0 - VERGE, BX1 + VERGE
    d = 0.0
    while d < (BY1 + OVH) - 1e-6:
        d1 = min(BY1 + OVH, d + step)
        zt = ze + d1 * TP + 0.02
        zu = ze + d * TP - CTH
        for sy in (-1, 1):
            if sy < 0:
                y0, y1 = ey0 + d, ey0 + d1
            else:
                y0, y1 = ey1 - d1, ey1 - d
            b.col('wood', b.F, xg0, xg1, y0, y1, zu, min(zt, zr + 0.15))
        d = d1


# ================================================================================================
# doors, windows, hatch
# ================================================================================================
def doors(b):
    lw = (KX1 - KX0) / 2 + 0.05
    z0, z1 = 0.03, DH + 0.06
    # front (outward = -y): left leaf open, right leaf shut
    leaf(b, (KX0 - 0.05, BY0, 0), (1, 0, 0), (0, -1, 0), lw, z0, z1, 106.0)
    leaf(b, (KX1 + 0.05, BY0, 0), (-1, 0, 0), (0, -1, 0), lw, z0, z1, 0.0)
    # back (outward = +y): the leaf on the same side as the open front leaf stands half open, so AI soldiers
    # get one straight lane through the threshing floor (both doorway corridors in one nav-grid column)
    leaf(b, (KX0 - 0.05, BY1, 0), (1, 0, 0), (0, 1, 0), lw, z0, z1, 80.0)
    leaf(b, (KX1 + 0.05, BY1, 0), (-1, 0, 0), (0, 1, 0), lw, z0, z1, 0.0)
    # pintles on the jamb posts (outside)
    for (xh, yw, sy) in ((KX0 - 0.05, BY0, -1), (KX1 + 0.05, BY0, -1), (KX0 - 0.05, BY1, 1), (KX1 + 0.05, BY1, 1)):
        for zz in (z0 + 0.32, z0 + 1.72, z0 + 3.12):
            ya, yc = sorted((yw, yw + sy * 0.06))
            b.box(IR, b.F, xh - 0.06, xh + 0.06, ya, yc, zz - 0.04, zz + 0.04, skip='+y' if sy < 0 else '-y')
    # doorway markers in the open halves (the navigation grid is kept open through them)
    b.door_marker(b.F, (KX0 + (KX0 + KX1) / 2) / 2, BY0 + TB / 2, 0.0)
    b.door_marker(b.F, (KX0 + (KX0 + KX1) / 2) / 2, BY1 - TB / 2, 0.0)
    # firing positions in the doorways (inside, next to the open leaf)
    b.cover(b.F, KX0 + 0.55, BY0 + 0.75, 0.0)
    b.cover(b.F, KX0 + 0.55, BY1 - 0.75, 0.0)


def gable_window(b, Fl):
    """Small unglazed window in the left gable with a board shutter standing open, board casing."""
    u0, u1 = BY1 - GW_Y1, BY1 - GW_Y0
    cw = 0.09
    b.ring(PL, Fl, u0 - cw, u1 + cw, GW_Z0 - cw, GW_Z1 + cw, cw, -0.025, 0.0, outer=True, back=False, inner=False)
    # sill board sloping out
    tbox(b, PL, Fl, u0 - 0.12, u1 + 0.12, -0.08, 0.0, GW_Z0 - cw - 0.03, GW_Z0 - cw, skip='+y')
    # shutter hinged at the u1 side, open outward by 115 deg
    H = Fl.p(u1 + 0.0, 0.0, 0.0)
    leaf(b, (H.x, H.y, 0), Fl.dir(-1, 0, 0), Fl.dir(0, -1, 0), (u1 - u0) + 0.03, GW_Z0 - 0.02, GW_Z1 + 0.02, 104.0,
         th=0.035, ledges=(0.12, 0.55), straps=False, brace=False, col=False)
    # frame posts inside (trimmers between sill and rail)
    for u in (u0 - 0.06, u1 + 0.06):
        p = Fl.p(u, TB + 0.06, 0)
        tbox(b, PL, b.F, p.x - 0.06, p.x + 0.06, p.y - 0.06, p.y + 0.06, ZS, 2.02, skip='-z+z')
    # no COVER_ here: on the 2 m navigation grid the nearest free cell to this corner is often outside the
    # gable, and an AI sent to it would walk into the wall (the player can still use the window)


def hatch(b, Fl):
    """Pitching hatch in the left gable (sheaves are pitched in from a wagon), door leaf standing open."""
    u0, u1 = BY1 - HT_Y1, BY1 - HT_Y0
    cw = 0.1
    b.ring(PL, Fl, u0 - cw, u1 + cw, HT_Z0 - cw, HT_Z1 + cw, cw, -0.028, 0.0, outer=True, back=False, inner=False)
    H = Fl.p(u0, 0.0, 0.0)
    leaf(b, (H.x, H.y, 0), Fl.dir(1, 0, 0), Fl.dir(0, -1, 0), (u1 - u0) + 0.04, HT_Z0 - 0.03, HT_Z1 + 0.03, 102.0,
         th=0.04, ledges=(0.15, 0.95), straps=True, brace=True, col=True)
    # trimmer studs and a header inside
    for u in (u0 - 0.06, u1 + 0.06):
        p = Fl.p(u, TB + 0.06, 0)
        tbox(b, PL, b.F, p.x - 0.06, p.x + 0.06, p.y - 0.06, p.y + 0.06, ZP + 0.24, HT_Z1 + 0.12, skip='-z')
    p0, p1 = Fl.p(u0 - 0.12, TB + 0.06, HT_Z1 + 0.06), Fl.p(u1 + 0.12, TB + 0.06, HT_Z1 + 0.06)
    beam(b, PL, p0, p1, 0.12, 0.12)


def loophole_details(b, Ff):
    """Broken board ends around the loopholes: splintered stubs and a fallen board on the floor inside."""
    for k, xc in enumerate(LOOPHOLES):
        rects = loophole_rects(xc)
        cover_x = (rects[0][0] + rects[-1][1]) / 2
        # 1 m in from the wall: with the 2 m navigation grid a point closer to a wall more often snaps to a
        # free cell outside the building (nav.nearestFree), sending the AI round to the outer face
        b.cover(b.F, cover_x, BY0 + TB + 1.0, 0.0)
        # a knocked-out board lying inside along the wall
        x0 = rects[0][0] - 0.3 + 0.2 * k
        tbox(b, PL, b.F, x0, x0 + 0.95, BY0 + 0.36, BY0 + 0.55, 0.0, 0.025, skip='-z')


# ================================================================================================
# interior: partition, sheaves, loft, implements
# ================================================================================================
def partition(b):
    """Board partition (zastawki) closing the right bay toward the threshing floor, nailed to stakes."""
    x0, x1 = PART_X, PART_X + 0.03
    tbox(b, PL, b.F, x0, x1, IY0 + FD, IY1 - FD, 0.0, PART_H, skip="+x")
    b.col('wood', b.F, x0, x1 + 0.02, IY0, IY1, 0.0, PART_H)
    for yc in (-1.9, 0.0, 1.9):
        tbox(b, PL, b.F, x0 - 0.12, x0, yc - 0.06, yc + 0.06, 0.0, PART_H + 0.18, skip='-z+x')
        b.col('wood', b.F, x0 - 0.12, x0, yc - 0.06, yc + 0.06, 0.0, PART_H + 0.18)


def right_stack(b):
    """The right bay is full of sheaves to under the roof, bulging over the partition."""
    xf = PART_X + 0.03
    xb = IX1 - 0.02
    ys = [IY0 + 0.05 + k * (IY1 - IY0 - 0.1) / 12 for k in range(13)]

    def H(y):
        return min(6.2, under_main(y) - 0.38)

    ts = [0.0, 0.22, 0.45, 0.7, 1.0]
    face = []
    for y in ys:
        col = []
        for t in ts:
            z = PART_H + (H(y) - PART_H) * t
            bulge = 0.16 * math.sin(math.pi * min(1.0, t * 1.25))
            col.append(straw((xf, y, z), 0.06, fix_y=(ys[0], ys[-1]), fix_z=(PART_H,)) - Vector((bulge, 0, 0)))
        face.append(col)
    grid_surface(b, TH, face, len(ys) - 1, len(ts) - 1, (-1, 0, 0))
    # top surface
    xs = [xf + k * (xb - xf) / 6 for k in range(7)]
    top = []
    for x in xs:
        row = []
        for y in ys:
            p = straw((x, y, H(y)), 0.12, fix_x=(xb,), fix_y=(ys[0], ys[-1]))
            if x == xf:
                p = face[ys.index(y)][-1].copy()
            row.append(p)
        top.append(row)
    grid_surface(b, TH, top, len(xs) - 1, len(ys) - 1, (0, 0, 1))
    # colliders: bands across y following the roof
    for (ya, yc) in zip(ys[::2], ys[2::2]):
        b.col('wood', b.F, xf, xb, ya, yc, 0.0, min(H(ya), H(yc)))


def left_stack(b):
    """Left bay: sheaves at the back taken down in layers - a stepped stack rising to the gable hatch."""
    y0, y1 = LEFT_Y, IY1 - 0.02
    ys = [y0, 1.25, 1.9, 2.55, 3.2, y1]
    fy = (y1,)
    fx = (IX0,)
    zs = [0.0] + [s[2] for s in STEPS]
    xb = [s[1] for s in STEPS] + [IX0]          # x boundaries: near edge of each step, then the gable
    amp = 0.05
    for k, (xa, xn, zt) in enumerate(STEPS):
        zprev = zs[k]
        # tread
        xm = (xa + xn) / 2
        xsx = [xn, xm, xa] if xa - xn < -0.9 else [xn, xa]
        if xa - xn < -0.9:
            xsx = [xn, xn + (xa - xn) / 3, xn + 2 * (xa - xn) / 3, xa]
        P = [[straw((x, y, zt), amp, fix_x=fx, fix_y=fy) for y in ys] for x in xsx]
        grid_surface(b, TH, P, len(xsx) - 1, len(ys) - 1, (0, 0, 1))
        # riser facing +x (toward the threshing floor)
        R = [[straw((xn, y, z), amp, fix_y=fy, fix_z=(0.0,)) for z in (zprev, zt)] for y in ys]
        grid_surface(b, TH, R, len(ys) - 1, 1, (1, 0, 0))
        b.col('wood', b.F, xa, xn, y0, IY1, 0.0, zt)
    # side face toward the open front half (facing -y): columns per step, rows per layer
    for k, (xa, xn, zt) in enumerate(STEPS):
        xsx = [xn, xa] if xa - xn >= -0.9 else [xn, xn + (xa - xn) / 3, xn + 2 * (xa - xn) / 3, xa]
        rows = zs[:k + 2]
        P = [[straw((x, y0, z), amp, fix_x=fx, fix_z=(0.0,)) for z in rows] for x in xsx]
        grid_surface(b, TH, P, len(xsx) - 1, len(rows) - 1, (0, -1, 0))


def loft(b):
    """Pole loft (gorka) over the threshing floor on the tie beams, sheaves laid on it."""
    xa, xc = OX - 2.0 + 0.1, OX + 2.0 - 0.1
    zp = ZP + 0.24
    r = 0.05
    y = IY0 + FD + 0.12
    while y < IY1 - FD - 0.05:
        pole(b, PL, (xa - 0.08, y, zp + r), (xc + 0.08, y, zp + r), r, segs=5)
        y += 0.36
    zb = zp + 2 * r
    # underside of the sheaf layer seen between the poles, and the layer itself
    b.fpoly(TH, b.F, [(xa, IY0 + FD, zb), (xc, IY0 + FD, zb), (xc, IY1 - FD, zb), (xa, IY1 - FD, zb)], (0, 0, -1))
    ys = [IY0 + FD + k * (IY1 - IY0 - 2 * FD) / 8 for k in range(9)]
    xs = [xa + k * (xc - xa) / 4 for k in range(5)]

    def Hg(y):
        return max(zb + 0.04, min(zb + 0.95, under_main(y) - 0.12))

    top = [[straw((x, y, Hg(y)), 0.1, fix_y=(ys[0], ys[-1])) for y in ys] for x in xs]
    grid_surface(b, TH, top, len(xs) - 1, len(ys) - 1, (0, 0, 1))
    # side face toward the left bay (the right side runs into the full bay's sheaves)
    side = [[straw((xa, y, zb), 0.0) if t == 0 else top[0][j].copy() for t in (0, 1)] for j, y in enumerate(ys)]
    grid_surface(b, TH, side, len(ys) - 1, 1, (-1, 0, 0))
    b.col('wood', b.F, xa - 0.1, xc + 0.1, IY0, IY1, zp, zb + 0.6)


def sheaf(b, c, d, r=0.12, L=1.0):
    """A sheaf of rye lying on the floor: bundle with a straw band; c centre (on the floor), d direction."""
    c, d = Vector(c), Vector(d).normalized()
    p0 = c - d * (L / 2) + Vector((0, 0, r))
    p1 = c + d * (L / 2) + Vector((0, 0, r))
    m = c + d * (L * 0.1) + Vector((0, 0, r))
    b.cyl(TH, p0, m, r * 1.15, segs=6, caps=(True, False))
    b.cyl(TH, m, p1, r * 0.95, segs=6, caps=(False, True))
    b.cyl(TH, m - d * 0.04, m + d * 0.04, r * 1.05, segs=6, caps=(False, False))


def sack(b, S, h, lean=0.0, seed=0, n=6):
    """Full grain sack standing on the floor in frame S: flat-bottomed, bellied, gathered and tied at the
    neck with the ears of cloth above the string. lean: the top leans toward +x by this much (m)."""
    rings = [  # (z fraction, half width x, half depth y)
        (0.0, 0.25, 0.17), (0.13, 0.285, 0.2), (0.6, 0.27, 0.19), (0.86, 0.2, 0.14), (0.94, 0.055, 0.045),
        (1.0, 0.09, 0.065)]
    pts = []
    for r, (t, rx, ry) in enumerate(rings):
        z = h * t
        ring = []
        for i in range(n):
            a = 2 * math.pi * (i + 0.25 * (r == 2)) / n
            j = 1.0 + 0.16 * (hsh(seed, r, i, 7) - 0.5) * (r not in (0, 4))
            ring.append(S.p(math.cos(a) * rx * j + lean * t * t, math.sin(a) * ry * j, z))
        pts.append(ring)
    for r in range(len(rings) - 1):
        for i in range(n):
            k = (i + 1) % n
            c = (pts[r][i] + pts[r][k] + pts[r + 1][i] + pts[r + 1][k]) / 4
            ax = S.p(lean * 0.5, 0.0, c.z)
            out = c - ax
            out.z = 0.0
            tri_quad(b, 'bld_textile', pts[r][i], pts[r][k], pts[r + 1][k], pts[r + 1][i], out)
    top = sum(pts[-1], Vector()) / n + Vector((0, 0, 0.02))
    for i in range(n):
        b.poly('bld_textile', [pts[-1][i], pts[-1][(i + 1) % n], top], normal=(0, 0, 1))


def implements(b):
    """Fanning mill, grain sacks, flails, a pitchfork, sheaves on the threshing floor, loose straw."""
    # fanning mill (wialnia), worn green paint, against the partition at the back
    mx, my = PART_X - 0.15 - 0.4, 0.4
    S = B.Frame((mx, my, 0), math.pi / 2)
    m = PL
    tbox(b, m, S, -0.55, 0.55, -0.32, 0.32, 0.35, 1.05)                         # body (fan drum casing)
    for sx in (-1, 1):
        for sy in (-1, 1):
            tbox(b, m, S, sx * 0.48 - 0.04, sx * 0.48 + 0.04, sy * 0.26 - 0.04, sy * 0.26 + 0.04, 0.0, 0.35, skip='-z+z')
    # drum bulge on the side (the fan housing) and corner posts proud of the boards
    pole(b, m, S.p(-0.3, -0.34, 0.72), S.p(-0.3, 0.34, 0.72), 0.36, segs=8, caps=True)
    # hopper (frustum) on top
    hb, ht = 0.24, 0.42
    pts_b = [S.p(-hb, -hb * 0.9, 1.05), S.p(hb, -hb * 0.9, 1.05), S.p(hb, hb * 0.9, 1.05), S.p(-hb, hb * 0.9, 1.05)]
    pts_t = [S.p(-ht, -ht * 0.8, 1.42), S.p(ht, -ht * 0.8, 1.42), S.p(ht, ht * 0.8, 1.42), S.p(-ht, ht * 0.8, 1.42)]
    for i in range(4):
        q = [pts_b[i], pts_b[(i + 1) % 4], pts_t[(i + 1) % 4], pts_t[i]]
        cen = (pts_b[i] + pts_b[(i + 1) % 4]) / 2 - S.p(0, 0, 1.05)
        b.poly(m, q, normal=Vector((cen.x, cen.y, 0.2)))
        b.poly(m, list(reversed(q)), normal=-Vector((cen.x, cen.y, 0.2)))
    # grain chute and crank wheel
    b.fpoly(m, S, [(0.55, -0.25, 0.42), (0.85, -0.25, 0.22), (0.85, 0.25, 0.22), (0.55, 0.25, 0.42)], (0.4, 0, 1))
    b.cyl(IR, S.p(-0.1, 0.33, 0.72), S.p(-0.1, 0.38, 0.72), 0.26, segs=10, caps=(True, True))
    b.box(IR, S, -0.12, -0.08, 0.38, 0.5, 0.42, 0.46)
    b.col('wood', S, -0.55, 0.55, -0.32, 0.32, 0.0, 1.42)
    # grain sacks (linen, tied at the neck), one slumped against the others
    for k, (sx, sy, yaw, h, lean) in enumerate(((PART_X - 0.42, -1.3, 0.2, 0.82, 0.0), (PART_X - 0.44, -0.72, -0.3, 0.78, 0.0),
                                                (PART_X - 0.98, -1.05, 0.9, 0.72, 0.12))):
        S2 = B.Frame((sx, sy, 0), yaw)
        sack(b, S2, h, lean, seed=k)
        b.col('sandbag', S2, -0.28, 0.28, -0.2, 0.2, 0.0, h)
    # flails leaning on the partition
    for k, y in enumerate((1.45, 1.75)):
        foot = Vector((PART_X - 0.55, y, 0.0))
        top = Vector((PART_X - 0.03, y + 0.08, 1.45))
        pole(b, 'bld_door', foot, top, 0.018, segs=5, caps=True)
        h0 = top + Vector((0.0, 0.02, 0.0))
        pole(b, 'bld_door', h0, h0 + Vector((-0.12, 0.05 + 0.03 * k, -0.62)), 0.025, segs=5, caps=True)
    # pitchfork stuck in the face of the full bay, handle resting over the partition
    f0 = Vector((PART_X - 1.1, -2.6, 0.0))
    f1 = Vector((PART_X + 0.02, -2.5, 1.95))
    pole(b, 'bld_door', f0, f1, 0.018, segs=5, caps=True)
    ax = (f1 - f0).normalized()
    side = ax.cross(Vector((1, 0, 0))).normalized()
    for k in (-1, 1):
        pole(b, IR, f1, f1 + ax * 0.32 + side * 0.06 * k, 0.008, segs=4, caps=False)
    # sheaves on the threshing floor beside the stack, ready for the flail
    for (cx, cy, dx, dy) in ((OX + 0.75, 1.75, 1.0, 0.25), (OX + 0.9, 2.4, 0.95, -0.2), (OX + 0.6, 3.0, 1.0, 0.1),
                             (OX + 0.05, 2.3, 0.2, 1.0)):
        sheaf(b, (cx, cy, 0.0), (dx, dy, 0.0))
    # removed partition boards leaning against the left bay's stack side
    for k in range(3):
        xa = OX - 4.9 - 0.32 * k
        p0 = Vector((xa, LEFT_Y - 0.45 - 0.04 * k, 0.0))
        p1 = Vector((xa + 0.05, LEFT_Y - 0.06, 2.4 - 0.15 * k))
        beam(b, PL, p0, p1, 0.2, 0.025, up=(0, 1, 0))
    b.col('wood', b.F, OX - 5.75, OX - 4.75, LEFT_Y - 0.5, LEFT_Y, 0.0, 2.3)
    # loose straw heap in the front corner of the left bay (low, walkable)
    cx, cy = OX - 4.4, -1.1
    ring_out = [Vector((cx + math.cos(a) * 0.95 * k, cy + math.sin(a) * 0.7 * k, 0.005))
                for (a, k) in [(2 * math.pi * i / 9, (1.0 + 0.25 * hsh(i, 1)) if i % 2 == 0 else (0.72 + 0.12 * hsh(i, 2)))
                               for i in range(9)]]
    ring_in = [Vector((cx + (p.x - cx) * (0.42 + 0.12 * hsh(i, 4)), cy + (p.y - cy) * (0.42 + 0.12 * hsh(i, 5)),
                       0.13 + 0.14 * hsh(p.x, 3))) for i, p in enumerate(ring_out)]
    tipp = Vector((cx + 0.12, cy - 0.05, 0.36))
    for i in range(9):
        j = (i + 1) % 9
        tri_quad(b, TH, ring_out[i], ring_out[j], ring_in[j], ring_in[i], (0, 0, 1))
        b.poly(TH, [ring_in[i], ring_in[j], tipp], normal=(0, 0, 1))
    b.col('wood', b.F, cx - 0.55, cx + 0.55, cy - 0.35, cy + 0.35, 0.0, 0.22)


# ================================================================================================
# lean-to (szopa) on the right gable
# ================================================================================================
def lean_to(b):
    zb = -0.6
    zfl = 0.12          # top of the low footing under its boards
    # footing (fieldstone) under the end and back walls, curb along the open front
    b.box(ST, b.F, LX1 - 0.25, LX1 + 0.06, LY0, LY1 + 0.06, zb, zfl, skip='-z')
    b.box(ST, b.F, LX0 + 0.08, LX1 - 0.25, LY1 - 0.25, LY1 + 0.06, zb, zfl, skip='-z-x')
    b.box(ST, b.F, LX0 + 0.08, LX1 - 0.25, LY0 - 0.08, LY0 + 0.06, zb, 0.02, skip='-z-x')
    b.col('concrete', b.F, LX1 - 0.25, LX1 + 0.06, LY0, LY1 + 0.06, zb, zfl)
    b.col('concrete', b.F, LX0 + 0.08, LX1 - 0.25, LY1 - 0.25, LY1 + 0.06, zb, zfl)
    # floor (thick planks like the barn's, a little straw) and its collider
    B.slab(b, LX0 + 0.08, LX1 - 0.25, LY0 + 0.06, LY1 - 0.25, 0.0, 0.6, top=PL, bottom=None, col='earth')
    straw_patch(b, LX0 + 2.6, -1.9, 0.6, 0.5, 7)
    b.col('earth', b.F, LX0 + 0.08, LX1 - 0.25, LY0 - 0.08, LY0 + 0.06, zb, 0.02)
    # walls: end wall (x = LX1) with a loophole, back wall (y = LY1) under the sloping roof
    hole = dict(reveal_mat=PL, reveal_mat_in=PL, sill_mat=PL, frame_y=0.015)
    # end wall texture u = y (normal +x): joints on y
    j0 = joint_near(-0.2)
    j1 = joint_near(j0 + 0.12, side=1)
    j2 = joint_near(j1 + 0.12, side=1)
    lh = [B.Opening('hole', j0 - LY0, j1 - LY0, 0.8, 1.7, **hole), B.Opening('hole', j1 - LY0, j2 - LY0, 0.88, 1.62, **hole)]
    zl = l_under(LX1)
    Fe = B.wall(b, (LX1, LY0), (LX1, LY1), TB, zfl, zl, lh, out=PL, inn=PL, caps=(True, False), top=False, col='wood')
    # no COVER_ here: the gap beside the wagon is too narrow for the 2 m navigation grid (players use it)
    clip = [(-L_K, 1.0, zl)]
    Fb = B.wall(b, (LX1, LY1), (LX0, LY1), TB, zfl, l_under(LX0), [], out=PL, inn=PL, caps=(False, False), top=False,
                clip=clip, col=None)
    battens(b, Fe, LY1 - LY0, LY0, zfl, lambda u: zl - 0.02, [(o.u0, o.u1, o.zb, o.zt) for o in lh])
    battens(b, Fb, LX1 - LX0, -LX1, zfl, lambda u: zl + L_K * u - 0.03, [])
    # back wall colliders (clipped wall): bands under the slope
    u = 0.0
    while u < LEAN - 1e-6:
        u1 = min(LEAN, u + 0.6)
        b.col('wood', Fb, u, u1, 0.0, TB, zfl, zl + L_K * u1)
        u = u1
    # frame: corner posts, front post, plates under the roof, rails
    s = 0.15
    posts = [(LX1 - TB - s, LX1 - TB, LY0, LY0 + s), (LX1 - TB - s, LX1 - TB, LY1 - TB - s, LY1 - TB),
             (LX0 + 1.75 - s / 2, LX0 + 1.75 + s / 2, LY1 - TB - s, LY1 - TB)]
    for (x0, x1, y0, y1) in posts:
        zt = l_under((x0 + x1) / 2) - 0.14
        tbox(b, PL, b.F, x0, x1, y0, y1, zfl, zt, skip='-z+z')
        b.col('wood', b.F, x0, x1, y0, y1, zfl, zt)
    # front beam along the open side, under the roof edge (sloping)
    beam(b, PL, (LX0, LY0 + 0.08, l_under(LX0) - 0.08), (LX1 - TB, LY0 + 0.08, l_under(LX1 - TB) - 0.08), 0.15, 0.16,
         up=(0, 0, 1))
    beam(b, PL, (LX0, LY1 - TB - 0.08, l_under(LX0) - 0.08), (LX1 - TB, LY1 - TB - 0.08, l_under(LX1 - TB) - 0.08), 0.15, 0.16,
         up=(0, 0, 1))
    tbox(b, PL, b.F, LX1 - TB - 0.15, LX1 - TB, LY0 + s, LY1 - TB - s, zl - 0.16, zl, skip='')
    for (ya, yc) in ((LY0 + s, LY1 - TB - s),):
        tbox(b, PL, b.F, LX1 - TB - 0.1, LX1 - TB, ya, yc, 1.95, 2.07, skip='-y+y')
    tbox(b, PL, b.F, LX0 + 0.1, LX1 - TB - s, LY1 - TB - 0.1, LY1 - TB, 1.95, 2.07, skip='-x+x')
    # knee brace in the open front corner (above head height: its foot on the post is at 1.85 m)
    beam(b, PL, (LX1 - TB - 0.08, LY0 + 0.08, zl - 0.42), (LX1 - TB - 0.6, LY0 + 0.08, l_under(LX1 - 0.6) - 0.13), 0.1, 0.11,
         up=(0, 1, 0))
    b.col("wood", b.F, LX1 - 0.65, LX1 - TB, LY0, LY0 + 0.16, zl - 0.47, l_under(LX1 - 0.65))
    # roof: shingles on boarding, rafters underneath
    xa, xc = LX0, LX1 + L_OVH
    ya, yc = LY0 - L_SIDE, LY1 + L_SIDE
    top = [Vector((xa, ya, l_top(xa))), Vector((xc, ya, l_top(xc))), Vector((xc, yc, l_top(xc))), Vector((xa, yc, l_top(xa)))]
    n = B._newell(top)
    b.poly('bld_roof_shingle', top, normal=n if n.z > 0 else -n)
    bot = [p - Vector((0, 0, L_TH)) for p in top]
    b.poly(PL, bot, normal=-n if n.z > 0 else n)
    for (p, q, nn) in ((top[1], top[2], (1, 0, 0)), (top[0], top[1], (0, -1, 0)), (top[2], top[3], (0, 1, 0))):
        b.poly(PL, [p, q, q - Vector((0, 0, L_TH)), p - Vector((0, 0, L_TH))], normal=nn)
    # fascia / verge boards
    for (yy, sy) in ((ya, -1), (yc, 1)):
        beam(b, PL, (xa, yy + sy * 0.015, l_top(xa) - 0.1), (xc, yy + sy * 0.015, l_top(xc) - 0.1), 0.03, 0.2)
    beam(b, PL, (xc + 0.015, ya - 0.03, l_top(xc) - 0.1), (xc + 0.015, yc + 0.03, l_top(xc) - 0.1), 0.2, 0.03, up=(1, 0, 0))
    # flashing board over the joint with the barn gable
    tbox(b, PL, b.F, LX0, LX0 + 0.18, ya, yc, l_top(LX0) - 0.02, l_top(LX0) + 0.04, skip='-x')
    for k in range(7):
        y = ya + 0.12 + k * (yc - ya - 0.24) / 6
        beam(b, PL, (LX0 + 0.05, y, l_under(LX0 + 0.05) - 0.07), (xc - 0.05, y, l_under(xc - 0.05) - 0.07), 0.08, 0.13,
             up=(0, 0, 1), skip=('+t',))
    # roof colliders: stepped bands down the slope
    x = xa
    while x < xc - 1e-6:
        x1 = min(xc, x + 0.3)
        b.col('wood', b.F, x, x1, ya, yc, l_under(x1) - 0.02, l_top(x) + 0.02)
        x = x1
    # contents: a ladder wagon, sawn boards stacked behind it, chopping block, a spare wheel
    wagon(b, LX0 + 1.5, 0.0)
    sx0, sx1, sy0, sy1 = LX0 + 0.3, LX1 - 0.4, LY1 - 0.8, LY1 - 0.3
    z = 0.0
    for k in range(3):
        x = sx0 + 0.1 + k * (sx1 - sx0 - 0.2) / 2
        tbox(b, PL, b.F, x - 0.05, x + 0.05, sy0 - 0.02, sy1 + 0.02, z, z + 0.08, skip='-z')
    z = 0.08
    for k in range(7):
        dx = 0.04 * (hsh(k, 1) - 0.5)
        tbox(b, PL, b.F, sx0 + dx, sx1 + dx, sy0, sy1, z, z + 0.05, skip='-z')
        z += 0.05
        if k < 6:
            for j in range(3):
                x = sx0 + 0.1 + j * (sx1 - sx0 - 0.2) / 2
                tbox(b, PL, b.F, x - 0.02, x + 0.02, sy0 + 0.02, sy1 - 0.02, z, z + 0.025, skip='-z+z')
            z += 0.025
    b.col('wood', b.F, sx0, sx1, sy0 - 0.02, sy1 + 0.02, 0.0, z)
    cb = Vector((LX0 + 0.75, LY0 + 0.7, 0.0))
    pole(b, PL, cb, cb + Vector((0, 0, 0.55)), 0.27, segs=9, caps=True)
    b.col('wood', b.F, cb.x - 0.25, cb.x + 0.25, cb.y - 0.25, cb.y + 0.25, 0.0, 0.55)
    # axe stuck in the block
    b.box(IR, B.Frame((cb.x + 0.05, cb.y, 0.55), 0.6), -0.09, 0.09, -0.012, 0.012, -0.04, 0.08)
    beam(b, 'bld_door', cb + Vector((0.05, 0.0, 0.6)), cb + Vector((0.45, 0.33, 0.85)), 0.035, 0.03)
    # spare wheel leaning on the end wall
    wd = Vector((0.94, 0.0, -0.35)).normalized()
    wheel(b, Vector((LX1 - TB - 0.2, -2.15, 0.51)), wd, 0.52)
    b.col('wood', b.F, LX1 - TB - 0.35, LX1 - TB, -2.15 - 0.52, -2.15 + 0.52, 0.0, 1.05)


def wheel(b, c, axis, R, n=10, spokes=5, w=0.065):
    """Wooden cart wheel: felloes with an iron tyre, spokes, hub. c centre, axis unit vector."""
    axis = Vector(axis).normalized()
    up = Vector((0, 0, 1)) - axis * axis.z
    up.normalize()
    sv = axis.cross(up)
    dirs = [up * math.cos(2 * math.pi * (i + 0.5) / n) + sv * math.sin(2 * math.pi * (i + 0.5) / n) for i in range(n)]
    R1 = R - 0.07
    hw = axis * (w / 2)
    for i in range(n):
        j = (i + 1) % n
        o0, o1 = c + dirs[i] * R, c + dirs[j] * R
        i0, i1 = c + dirs[i] * R1, c + dirs[j] * R1
        for sg in (-1, 1):
            b.poly(PL, [o0 + hw * sg, o1 + hw * sg, i1 + hw * sg, i0 + hw * sg], normal=axis * sg)
        b.poly(IR, [o0 - hw, o1 - hw, o1 + hw, o0 + hw], normal=(dirs[i] + dirs[j]))
        b.poly(PL, [i1 - hw, i0 - hw, i0 + hw, i1 + hw], normal=-(dirs[i] + dirs[j]))
    pole(b, 'bld_door', c - axis * 0.13, c + axis * 0.13, 0.085, segs=7, caps=True)
    for k in range(spokes):
        d = dirs[int(k * n / spokes)]
        beam(b, PL, c + d * 0.08, c + d * (R1 + 0.01), 0.045, 0.035, up=axis, caps=False)


def wagon(b, xc, yc):
    """Peasant ladder wagon (woz drabiniasty) parked in the shed, shaft out of the open front on the
    ground. Front at -y."""
    Rr, Rf, tr = 0.52, 0.42, 0.7
    yr, yf = yc + 1.1, yc - 0.95
    ax = Vector((1, 0, 0))
    for (yy, R) in ((yr, Rr), (yf, Rf)):
        for sx in (-1, 1):
            wheel(b, Vector((xc + sx * tr, yy, R)), ax, R)
        # axle tree and bolster
        tbox(b, PL, b.F, xc - tr - 0.08, xc + tr + 0.08, yy - 0.06, yy + 0.06, R - 0.06, R + 0.05)
        tbox(b, PL, b.F, xc - 0.55, xc + 0.55, yy - 0.07, yy + 0.07, R + 0.05, 0.74)
    # reach pole joining the axles, bed boards
    beam(b, PL, (xc, yf - 0.1, Rf + 0.02), (xc, yr + 0.35, Rr + 0.02), 0.08, 0.08)
    zb = 0.74
    tbox(b, PL, b.F, xc - 0.42, xc + 0.42, yf - 0.55, yr + 0.6, zb, zb + 0.04)
    # ladders (drabiny): bottom rail on the bed edge, top rail out and up, rungs between, stakes at the axles
    L0, L1 = yf - 0.75, yr + 0.8
    for sx in (-1, 1):
        bot = (xc + sx * 0.44, zb + 0.06)
        top = (xc + sx * 0.8, zb + 0.72)
        pole(b, PL, (bot[0], L0 + 0.1, bot[1]), (bot[0], L1 - 0.1, bot[1]), 0.04, segs=5, caps=True)
        pole(b, PL, (top[0], L0, top[1]), (top[0], L1, top[1]), 0.045, segs=5, caps=True)
        y = L0 + 0.25
        while y < L1 - 0.15:
            pole(b, PL, (bot[0], y, bot[1]), (top[0], y, top[1]), 0.018, segs=4)
            y += 0.3
        for yy in (yr, yf):
            beam(b, PL, (xc + sx * 0.55, yy, 0.62), (top[0] + sx * 0.02, yy, top[1] + 0.06), 0.06, 0.06, up=(0, 1, 0))
    # end boards
    for yy in (yf - 0.55, yr + 0.6):
        tbox(b, PL, b.F, xc - 0.42, xc + 0.42, yy - 0.015, yy + 0.015, zb + 0.04, zb + 0.34)
    # shaft (dyszel) raised upright on its pivot, as a parked wagon leaves it, with the swingle tree
    p0 = Vector((xc, yf - 0.1, Rf + 0.05))
    p1 = Vector((xc, yf - 0.95, 3.15))
    pole(b, PL, p0, p1, 0.045, segs=5, caps=True)
    pole(b, PL, (xc - 0.55, yf - 0.35, Rf + 0.02), (xc + 0.55, yf - 0.35, Rf + 0.02), 0.035, segs=5, caps=True)
    b.col('wood', b.F, xc - tr - 0.12, xc + tr + 0.12, L0, L1, 0.0, zb + 0.75)


# ================================================================================================
def build():
    b = B.Building(ID, seed=31)
    b.uv_off = (0.0, 0.0)           # board joints of the texture known in building coordinates
    R = B.roof(b, BX0, BX1, BY0, BY1, ZW, kind='gable', pitch=PITCH, overhang=OVH, verge=VERGE, thick=THICK,
               mat=TH, under=TH, fascia=TH, proj=0.0, gutters=None, col=None)
    foundation(b)
    floors(b)
    Fw = walls(b, R)
    frame(b)
    roof_frame(b, R)
    roof_cols(b, R)
    doors(b)
    gable_window(b, Fw['left'])
    hatch(b, Fw['left'])
    loophole_details(b, Fw['front'])
    partition(b)
    right_stack(b)
    left_stack(b)
    loft(b)
    implements(b)
    lean_to(b)
    return b, R


def previews(b, R, outdir, only=None):
    os.makedirs(outdir, exist_ok=True)
    cam, sun = B.preview_setup()
    zr = R['z_ridge']
    W, D = BX1 + LEAN - BX0 + 2 * VERGE, BY1 - BY0 + 2 * OVH
    shots = [
        ('34_front_left', (-16, -17, 6.5), (0, 0, 3.6), 30),
        ('34_front_right', (17, -16, 6.0), (0, 0, 3.4), 30),
        ('34_back_right', (17, 17, 7.5), (0, 0, 3.6), 30),
        ('34_back_left', (-17, 16, 5.0), (0, 0, 3.4), 30),
        ('closeup_doors', (OX - 3.0, -9.0, 2.0), (OX - 0.8, BY0, 2.1), 30),
        ('closeup_eaves', (OX - 6.0, -6.2, 2.3), (OX - 4.8, BY0, 4.0), 24),
        ('closeup_gable', (BX0 - 6.0, -2.0, 4.0), (BX0, 0.5, 4.6), 28),
        ('closeup_ridge', (OX - 5.5, -5.5, 11.0), (OX - 3.0, 0.0, 8.6), 30),
        ('closeup_leanto', (LX1 + 3.5, -6.0, 1.9), (LX0 + 1.4, 0.0, 1.6), 24),
        ('closeup_loophole', (OX - 5.2, -6.0, 1.5), (OX - 5.2, BY0, 1.3), 35),
    ]
    inter = [
        ('int_threshing', (OX + 0.6, BY0 + 0.6, 1.6), (OX - 2.0, 2.0, 2.4), 16),
        ('int_threshing_up', (OX - 1.0, BY1 - 0.7, 1.6), (OX - 1.0, 0.0, 4.8), 16),
        ('int_left_bay', (OX - 1.0, -3.4, 1.6), (OX - 6.5, 1.0, 1.4), 16),
        ('int_stack_top', (OX - 7.2, 1.7, 3.6 + 1.6), (BX0, 1.6, 4.8), 18),
        ('int_from_stack', (OX - 7.0, 2.5, 3.6 + 1.6), (OX + 1.0, -1.5, 3.0), 16),
        ('int_leanto', (LX0 + 1.0, LY0 - 0.5, 1.6), (LX1, 2.0, 0.9), 16),
        ('int_back_door', (OX - 0.6, 2.0, 1.6), (OX - 1.0, BY1 + 3, 1.4), 18),
    ]
    out = []

    def S(name, loc, tgt, lens=30, **kw):
        if only and name not in only:
            return
        p = os.path.join(outdir, name + '.png')
        B.shot(cam, p, loc, tgt, lens=lens, sun=sun, **kw)
        out.append(p)

    for (n, l, t, lens) in shots:
        S(n, l, t, lens)
    h = zr + 0.5
    fit = max(W * 1.06, h * 1.12 * 4 / 3)
    S('elev_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit)
    S('elev_back', (0, 40, h / 2), (0, 0, h / 2), ortho=fit)
    fit2 = max(D * 1.1, h * 1.12 * 4 / 3)
    S('elev_left', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit2)
    S('elev_right', (40, 0, h / 2), (0, 0, h / 2), ortho=fit2)
    S('section_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit, clip=40 - 1.0, sun_shadow=False)
    S('section_side', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit2, clip=40 + OX - 1.0, sun_shadow=False)
    S('section_side2', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit2, clip=40 + OX - 5.0, sun_shadow=False)
    S('plan_0', (0, -0.001, 40), (0, 0, 0), ortho=W * 1.05, clip=40 - 1.9, sun_shadow=False, res=(1400, 900))
    S('plan_loft', (0, -0.001, 40), (0, 0, 0), ortho=W * 1.05, clip=40 - 5.6, sun_shadow=False, res=(1400, 900))
    for (n, l, t, lens) in inter:
        S(n, l, t, lens, sun_shadow=True)
    if not only or 'colliders' in only or 'colliders_back' in only:
        cm = B.collider_meshes(b)
        hide = [o for o in bpy_objects() if o.type == 'MESH' and o.name.startswith(b.id + '_')]
        for o in hide:
            o.hide_render = True
        S('colliders', (-16, -17, 6.5), (0, 0, 3.6), 30)
        S('colliders_back', (17, 17, 7.5), (0, 0, 3.6), 30)
        S('colliders_plan', (0, -0.001, 40), (0, 0, 0), ortho=W * 1.05, clip=40 - 2.5, sun_shadow=False, res=(1400, 900))
        for o in hide:
            o.hide_render = False
    return out


def bpy_objects():
    import bpy
    return list(bpy.context.scene.objects)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    b, R = build()
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        B.build_meshes(b)
    else:
        B.export(b, path=out_path, budget=8000)
    print('RIDGE', round(R['z_ridge'], 3), 'EDGE', round(R['z_edge'], 3), 'JOINTS', [round(j, 3) for j in JOINTS])
    print('LOOPHOLES', [loophole_rects(x) for x in LOOPHOLES])
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        previews(b, R, out, only)
