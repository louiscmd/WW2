"""Battle debris pieces for the maps (September 1939): placed by the building kit loader like buildings, so they
follow the building contract (docs/ASSET_PIPELINE.md, "Buildings"): origin at ground level in the middle of
the piece, metres, Z up (the glTF export maps it to Y up), library materials only (building_lib MATERIALS),
COL_ boxes for cover and movement, no DOOR_ or COVER_ empties. Every piece reaches ~0.3 m below z = 0 (a
skirt) so it never floats on sloping ground.

    debris_rubble       brick and plaster rubble heap with broken timber, about 4 x 3 m, waist high (cover)
    debris_roof_tiles   fallen roof tiles, battens and a broken rafter strewn over about 3 x 3 m, ankle high
    debris_timber       charred beams and planks of a burnt roof truss, about 4 x 2.6 m, knee to thigh high
    debris_wall_chunk   a toppled section of a brick wall, about 3 x 1 x 1.2 m, on its rubble (cover)

blender -b --factory-startup --python tools/blender/props/debris.py -- [ids...] [--no-export] [--preview <dir>]
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import building_lib as B  # noqa: E402
from mathutils import Vector  # noqa: E402

IDS = ('debris_rubble', 'debris_roof_tiles', 'debris_timber', 'debris_wall_chunk')
BUDGET = 4000


# ------------------------------------------------------------------------------------------------
def build_rubble():
    """The heap of a shell-struck wall: rubble mound (bld_rubble) with bonded lumps of brickwork, loose bricks,
    slabs of the ochre facade plaster, broken joists and boards, some tiles from the eaves; a low tail of
    spilled bricks on one side so the outline is not a plain ellipse."""
    b = B.Building('debris_rubble', seed=41)
    rng = B._rng(4101)
    B.heap(b, 0.0, 0.0, 2.0, 1.45, 0.95, rng, yaw=0.0, wall='bld_plaster_ochre', chunks=46, timber=3, tiles=6,
           col='brick', kind='masonry')
    # a lower secondary lobe (the heap ran down to one side)
    B.heap(b, 1.25, -0.75, 0.95, 0.75, 0.42, B._rng(4102), yaw=0.5, wall='bld_plaster_ochre', chunks=12, timber=0,
           tiles=3, col='brick', kind='masonry')
    # a broken floor joist sticking out of the heap, a door-frame piece
    B.timber_piece(b, (-1.1, 0.35, 0.35), (0.55, -0.15, 1.02), 0.16, 0.22, rng, mat='bld_wood_planks')
    B.timber_piece(b, (0.2, 0.9, 0.42), (-0.9, 1.45, 0.06), 0.09, 0.07, rng, mat='bld_window_frame')
    # spill of loose bricks and plaster on the ground round it
    B.scatter(b, -0.4, 0.2, 2.45, 1.85, rng, n=26, kinds=('brick', 'brick', 'plaster', 'tile', 'splinter'), mat=False)
    return b, (4.4, 3.4, 1.0)


def build_roof_tiles():
    """Tiles that slid off a hit roof: a dusty mat with whole and broken beaver-tail tiles, a few tiles still
    lying in overlapping rows on a piece of battened roof that came down in one, loose battens, a broken
    rafter lying across. Ankle high: no cover, a low collider (stepped over) for bullets at ground level."""
    b = B.Building('debris_roof_tiles', seed=42)
    rng = B._rng(4201)
    B.scatter(b, 0.0, 0.0, 1.5, 1.45, rng, n=70, kinds=('tile', 'tile', 'tile', 'tile', 'batten', 'splinter'))
    # a section of roof that fell flat: two battens with three overlapping rows of tiles on them
    F = B.Frame((-0.35, 0.3, 0.0), 0.35)
    tilt = math.radians(9)
    for k in range(3):
        y = -0.4 + k * 0.15
        z = 0.06 + y * math.tan(tilt) + 0.05
        B.timber_piece(b, F.p(-0.55, y + 0.12, z - 0.035), F.p(0.62, y + 0.12, z - 0.03), 0.05, 0.03, rng,
                       mat='bld_wood_planks', splinter=k == 1)
        for i in range(6):
            if rng.random() < 0.18:
                continue
            x = -0.45 + i * 0.18 + (k % 2) * 0.09
            B.tile_piece(b, F.p(x, y + 0.19, z + 0.012 + k * 0.004), rng, yaw=F.yaw + math.pi / 2 + (rng.random() - 0.5) * 0.12,
                         tilt=0.05, broken=rng.random() < 0.2)
    # the rafter: broken, one end on the ground, the other propped on the tile pile
    B.timber_piece(b, (0.95, -1.1, 0.06), (-0.55, 0.85, 0.24), 0.12, 0.15, rng, mat='bld_wood_planks')
    B.timber_piece(b, (1.25, 0.55, 0.05), (0.35, 1.25, 0.07), 0.05, 0.03, rng, mat='bld_wood_planks')
    # gutter piece torn off the eaves
    b.cyl('bld_roof_tin', (-1.3, -0.6, 0.06), (-0.1, -1.25, 0.03), 0.075, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
    b.cyl('bld_roof_tin', (-1.3, -0.6, 0.06), (-0.1, -1.25, 0.03), 0.069, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False),
          inside=True)
    b.col('brick', b.F, -1.1, 1.1, -1.1, 1.1, -0.3, 0.12)
    return b, (3.2, 3.2, 0.3)


def build_timber():
    """Charred beams and planks of a burnt-out roof truss: tie beams and rafters lying crossed on a bed of ash
    and broken tiles, one rafter propped on the pile, boards, a collar with its peg joint."""
    b = B.Building('debris_timber', seed=43)
    rng = B._rng(4301)
    # bed of ash, charcoal and broken brick under the timbers (no collider of its own)
    B.scatter(b, 0.0, 0.0, 2.0, 1.4, rng, n=14, kinds=('tile', 'brick', 'splinter'))
    beams = [
        # (p0, p1, w, h, material)
        ((-1.95, -0.55, 0.16), (1.8, -0.2, 0.2), 0.22, 0.24, 'bld_wood_charred'),     # tie beam
        ((-1.7, 0.45, 0.17), (1.6, 0.8, 0.13), 0.2, 0.22, 'bld_wood_charred'),        # second tie beam
        ((-0.9, -1.25, 0.32), (-0.35, 1.25, 0.5), 0.15, 0.18, 'bld_wood_charred'),     # rafter across both
        ((0.6, -1.2, 0.36), (0.95, 1.15, 0.47), 0.14, 0.17, 'bld_wood_charred'),       # rafter across both
        ((1.05, 0.95, 0.05), (-0.2, -0.05, 0.86), 0.14, 0.16, 'bld_wood_charred'),     # rafter propped up
        ((-1.6, -1.0, 0.07), (0.1, -1.3, 0.05), 0.17, 0.035, 'bld_wood_planks'),       # boards (half burnt)
        ((-1.4, 1.1, 0.06), (0.3, 1.32, 0.08), 0.15, 0.035, 'bld_wood_planks'),
        ((0.3, -0.85, 0.6), (1.75, 0.35, 0.42), 0.16, 0.035, 'bld_wood_charred'),
        ((-0.2, 0.15, 0.62), (-1.45, -0.2, 0.42), 0.12, 0.12, 'bld_wood_charred'),     # collar
    ]
    for (p0, p1, w, h, m) in beams:
        B.timber_piece(b, p0, p1, w, h, rng, mat=m)
    # half-burnt laths and splinters lying about
    B.scatter(b, 0.0, 0.0, 2.1, 1.5, rng, n=18, kinds=('splinter', 'splinter', 'batten', 'tile'), mat=False)
    # colliders: the crossed beams form a low pile; the propped rafter a higher strip
    b.col('wood', b.F, -1.85, 1.75, -0.75, 0.95, -0.25, 0.3)
    b.col('wood', b.F, -0.95, 1.05, -1.2, 1.2, 0.3, 0.55)
    b.col('wood', b.F, -0.25, 0.9, -0.1, 0.9, 0.55, 0.85)
    return b, (4.2, 2.8, 0.9)


def _ragged_top(rng, L, h, step=B.COURSE):
    """Outline (u, z) of a broken wall section: the bottom edge straight, the ends and the top broken along
    the brick courses (stepped), returned counter-clockwise starting at (0, 0)."""
    q = 0.125
    top = []
    u = 0.0
    z = h * (0.6 + 0.2 * rng.random())
    while u < L - 1e-6:
        du = min(L - u, q * (1 + int(rng.random() * 4)))
        top.append((u, z))
        top.append((u + du, z))
        u += du
        tgt = h * (0.6 + 0.4 * math.sin(math.pi * u / L) + 0.3 * (rng.random() - 0.5))
        z = max(h * 0.4, min(h, round(tgt / step) * step))
    # broken ends: step down in courses
    left = [(0.0, 0.0), ]
    zl = top[0][1]
    pts = [(0.0, 0.0), (L, 0.0)]
    zr = top[-1][1]
    k = 0
    zz = 0.0
    right = []
    while zz < zr - 1e-6:
        dz = min(zr - zz, step * (2 + int(rng.random() * 4)))
        uu = L - (k % 2) * q * (0.5 + rng.random())
        right.append((uu, zz))
        right.append((uu, zz + dz))
        zz += dz
        k += 1
    pts = [(0.0, 0.0)]
    pts += [(right[0][0], 0.0)] + right[1:]
    pts += list(reversed(top))[1:]  # from right end back to the left along the top
    k = 0
    zz = zl
    lft = []
    while zz > 1e-6:
        dz = min(zz, step * (2 + int(rng.random() * 4)))
        uu = (k % 2) * q * (0.5 + rng.random())
        lft.append((uu, zz))
        lft.append((uu, zz - dz))
        zz -= dz
        k += 1
    pts += lft
    # clean: remove consecutive duplicates and the closing duplicate
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) > 1e-6 or abs(p[1] - out[-1][1]) > 1e-6:
            out.append(p)
    if abs(out[0][0] - out[-1][0]) < 1e-6 and abs(out[0][1] - out[-1][1]) < 1e-6:
        out.pop()
    del left
    return out


def build_wall_chunk():
    """A section of a 1.5-brick (0.38 m) outer wall blown inward in one piece, lying tilted on its own rubble:
    stepped broken outline along the courses, the ochre facade plaster (face up) with patches knocked off,
    interior plaster on the underside, brick on every broken edge."""
    b = B.Building('debris_wall_chunk', seed=44)
    rng = B._rng(4401)
    L, H, T = 3.0, 1.3, 0.38
    lean = math.radians(35)          # from vertical
    outline = _ragged_top(rng, L, H)
    org = Vector((-L / 2, -0.35, -0.14))
    ca, sa = math.cos(lean), math.sin(lean)

    def P(u, v, w):
        # u along the wall (x), w up the wall (leaning toward +y), v through the wall (toward -y and up)
        return org + Vector((u, -v * ca + w * sa, v * sa + w * ca))

    def N(v, w):
        return P(0, v, w) - P(0, 0, 0)

    for tri in B.tess_loops([outline]):
        b.poly('bld_brick_red', [P(u, 0.0, w) for (u, w) in tri], normal=N(-1, 0))
        b.poly('bld_brick_red', [P(u, T, w) for (u, w) in tri], normal=N(1, 0))
    n = len(outline)
    cu = sum(p[0] for p in outline) / n
    cw = sum(p[1] for p in outline) / n
    for i in range(n):
        a, c = outline[i], outline[(i + 1) % n]
        q = [P(a[0], 0.0, a[1]), P(c[0], 0.0, c[1]), P(c[0], T, c[1]), P(a[0], T, a[1])]
        e = Vector((c[0] - a[0], c[1] - a[1]))
        nn = Vector((e.y, -e.x))
        if nn.dot(Vector(((a[0] + c[0]) / 2 - cu, (a[1] + c[1]) / 2 - cw))) < 0:
            nn = -nn
        b.poly('bld_brick_red', q, normal=Vector((nn.x, 0, 0)) + N(0, nn.y))

    def coat(mat, v, nsgn, margin, holes):
        """Plaster coat inset from the broken edges (scaled toward the middle, jittered), with holes."""
        su, sw = 1 - 2 * margin / L, 1 - 2 * margin / H
        base = [(cu + (u - cu) * su, max(0.03, cw + (w - cw) * sw)) for (u, w) in outline]
        lo = []
        for i in range(len(base)):
            a, c = base[i], base[(i + 1) % len(base)]
            seg = math.hypot(c[0] - a[0], c[1] - a[1])
            k = max(1, int(seg / 0.09))
            for j in range(k):
                t = j / k
                jit = 0.0 if j == 0 else (rng.random() - 0.5) * 0.07
                ex, ez = (c[0] - a[0]) / max(seg, 1e-6), (c[1] - a[1]) / max(seg, 1e-6)
                lo.append((a[0] + (c[0] - a[0]) * t - ez * jit, max(0.03, a[1] + (c[1] - a[1]) * t + ex * jit)))
        loops = [lo] + [B._star(hu, hw, rx, rz, rng, n=12, jit=0.3) for (hu, hw, rx, rz) in holes]
        for tri in B.tess_loops(loops):
            b.poly(mat, [P(u, v, w) for (u, w) in tri], normal=N(nsgn, 0))
        # the broken edge of the coat (its thickness), facing away from the coat (outer loop) or into a hole
        v0 = T if nsgn > 0 else 0.0
        for li, lp in enumerate(loops):
            m = len(lp)
            ccu = sum(p[0] for p in lp) / m
            ccw = sum(p[1] for p in lp) / m
            for i in range(m):
                a, c = lp[i], lp[(i + 1) % m]
                e = Vector((c[0] - a[0], c[1] - a[1]))
                nn = Vector((e.y, -e.x))
                if nn.dot(Vector(((a[0] + c[0]) / 2 - ccu, (a[1] + c[1]) / 2 - ccw))) < 0:
                    nn = -nn
                if li > 0:
                    nn = -nn
                b.poly(mat, [P(a[0], v0, a[1]), P(c[0], v0, c[1]), P(c[0], v, c[1]), P(a[0], v, a[1])],
                       normal=Vector((nn.x, 0, 0)) + N(0, nn.y))

    coat('bld_plaster_ochre', T + 0.022, 1, 0.1, [(0.75, 0.55, 0.3, 0.2), (2.1, 0.7, 0.24, 0.22), (1.45, 0.95, 0.14, 0.1), (2.55, 0.35, 0.12, 0.09)])
    coat('bld_interior_plaster', -0.012, -1, 0.08, [(1.5, 0.45, 0.3, 0.18)])
    # the rubble it came down on, along its base and under the raised side
    B.heap(b, 0.0, 0.3, 1.75, 0.72, 0.62, B._rng(4402), wall='bld_plaster_ochre', chunks=18, timber=1, tiles=2, col=None,
           kind='masonry')
    B.scatter(b, 0.0, 0.1, 2.0, 1.15, rng, n=22, kinds=('brick', 'brick', 'plaster', 'tile'), mat=False)
    # colliders: stepped bands following the top face of the leaning slab
    def ztop(y):
        w = (y - org.y + T * ca) / sa
        return org.z + T * sa + min(w, H) * ca
    y_lo, y_hi = org.y - T * ca, org.y + H * sa
    k = 3
    for i in range(k):
        ya = y_lo + (y_hi - y_lo) * i / k
        yb = y_lo + (y_hi - y_lo) * (i + 1) / k
        b.col('brick', b.F, -L / 2 + 0.05, L / 2 - 0.05, ya, yb, -0.3, max(0.35, ztop(yb) - 0.04))
    return b, (3.2, 1.5, 1.2)


BUILDERS = {'debris_rubble': build_rubble, 'debris_roof_tiles': build_roof_tiles, 'debris_timber': build_timber,
            'debris_wall_chunk': build_wall_chunk}


def preview(b, size, outdir):
    import bpy
    os.makedirs(outdir, exist_ok=True)
    cam, sun = B.preview_setup()
    w, d, h = size
    r = max(w, d)
    shots = [
        ('fl', (-r * 0.6, -r * 0.85, r * 0.35 + h), (0, 0, h * 0.3), 35),
        ('br', (r * 0.7, r * 0.8, r * 0.3 + h), (0, 0, h * 0.3), 35),
        ('low', (-r * 0.15, -r * 0.8, 0.9), (0, 0, h * 0.4), 30),
        ('top', (0.01, -0.01, r * 2.2 + 2), (0, 0, 0), 35),
    ]
    for (nm, loc, tgt, lens) in shots:
        B.shot(cam, os.path.join(outdir, f'{b.id}_{nm}.png'), loc, tgt, lens=lens, sun=sun, res=(1000, 750))
    cm = B.collider_meshes(b)
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o.name.startswith(b.id + '_'):
            o.hide_render = True
    B.shot(cam, os.path.join(outdir, f'{b.id}_col.png'), shots[0][1], shots[0][2], lens=35, sun=sun, res=(800, 600))
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o.name.startswith(b.id + '_'):
            o.hide_render = False
    for o in cm:
        bpy.data.objects.remove(o)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ids = [a for a in argv if a in BUILDERS] or list(IDS)
    outdir = argv[argv.index('--preview') + 1] if '--preview' in argv else None
    for bid in ids:
        b, size = BUILDERS[bid]()
        if '--no-export' in argv:
            B.build_meshes(b)
        else:
            B.export(b, budget=BUDGET)
        if outdir:
            preview(b, size, outdir)
