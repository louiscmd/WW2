"""pl_townhouse - two-storey house on the market square of a small Polish town, 1939 (kamieniczka).

Plastered brick (lime wash, white trim), eaves to the street, steep gable roof of karpiowka (beaver-tail)
tiles with two chimneys on the ridge. Ground floor: a shop with a wooden shopfront, display window,
glazed double door and a painted sign; on the left a through-passage hall (sien) from the street door to
the yard door with the stair to the first floor. Back room behind the shop with a coal range. First
floor: a flat of two rooms (front parlour with a tiled stove, back bedroom) off the stair landing. Cross
windows with transoms (box windows upstairs), shutters on the yard side.

Variants (so a row of houses round a square is not a row of clones):
    a  ochre, grocer's 'SKLEP KOLONJALNY', no house number, terrace house (blind side walls)  -> pl_townhouse
    b  cream, bakery 'PIEKARNIA', number 7, a side window upstairs on the right (corner house)
    c  grey, butcher's 'RZEZNIK', number 15, terrace house
    d  white with grey trim, no shop: plain living rooms on the ground floor, number 3, two side windows upstairs
All variants share the footprint, frame, doors (street door of the hall at the same place) and storey heights.
--damaged builds the battle-damaged variant of a (shell holes, broken roof, collapsed back-right corner).

    blender -b --factory-startup --python tools/blender/buildings/pl_townhouse.py -- [--variant a|b|c|d] [--damaged]
            [--out <glb>] [--preview <dir>] [--only n1,n2] [--no-export]

Variant a exports to public/models/buildings/pl_townhouse.glb, --damaged to pl_townhouse_damaged.glb, the
others to pl_townhouse_<v>.glb (add those ids to index.json before exporting them there).

Frame: origin at the ground-floor floor level in the middle of the footprint, street front toward -Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402

ID = 'pl_townhouse'
W, D, T = 10.4, 9.0, 0.45
GF, FF = 3.45, 3.3                 # storey heights (floor to floor)
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
P1X = -2.3                         # hall / shop partition (0.3 m, load-bearing)
P2Y = 0.425                        # front / back room partition (0.15 m)
STAIR_X0, STAIR_W, STAIR_Y0 = IX0, 0.95, -2.55
RISERS, GOING = 18, 0.26
RISE = GF / RISERS
STAIR_TOP = STAIR_Y0 + (RISERS - 1) * GOING   # 1.87 (face of the top riser)
# the stairwell ends 2 cm short of the top riser, so the slab edge covers the riser (no coplanar faces)
HOLE = (IX0, IX0 + STAIR_W, -1.6, STAIR_TOP - 0.02)
AXES = (-3.4, -1.1, 1.2, 3.5)
CHIMNEYS = [(-0.85, P2Y, 0.52, 0.52), (3.0, P2Y, 0.52, 0.52)]   # over the tiled stove and the range

VARIANTS = {
    'a': dict(wall='bld_plaster_ochre', trim='bld_plaster_white', shop='SKLEP KOLONJALNY', kind='grocer', number=None, side=0),
    'b': dict(wall='bld_plaster_cream', trim='bld_plaster_white', shop='PIEKARNIA', kind='bakery', number='7', side=1),
    'c': dict(wall='bld_plaster_grey', trim='bld_plaster_white', shop='RZEZNIK', kind='butcher', number='15', side=0),
    'd': dict(wall='bld_plaster_white', trim='bld_plaster_grey', shop=None, kind=None, number='3', side=2),
}


def spec(v):
    trim = v['trim']
    up = dict(kind='window', w=1.15, h=1.65, sill=0.85, storey=1, surround=trim, head=trim, double=True)
    front = [dict(kind='door', c=AXES[0], w=1.3, h=2.85, storey=0, fan=0.62, leaves=2, panels=(1, [1.0, 1.7]), opens=(97, 88))]
    if v['shop']:
        front += [
            dict(kind='shop', c=0.05, w=3.3, h=2.3, sill=0.55, storey=0, fy=0.1),
            dict(kind='door', c=AXES[3], w=1.3, h=2.85, storey=0, fan=0.55, leaves=2, glazed=True, panels=(1, [0.8, 1.5]), opens=(93, 99)),
        ]
    else:
        # living rooms: three cross windows on the axes of the upper floor (no COVER_: the AI's 2 m grid
        # cannot route through the 0.9 m interior doors to reach them)
        front += [dict(kind='window', c=c, w=1.15, h=1.75, sill=0.95, storey=0, surround=trim, head=trim, cover=False)
                  for c in AXES[1:]]
    front += [dict(up, c=c) for c in AXES]
    back = [
        dict(kind='door', c=-3.125, w=1.02, h=2.3, storey=0, panels=(2, [1.0, 1.5]), open=88),
        # back room (kitchen): no COVER_ here - the game's 2 m navigation grid cannot route AI through the
        # interior doors, so an AI sent to these windows would end up outside the back wall
        dict(kind='window', c=-1.1, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(kind='window', c=1.2, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(kind='window', c=3.5, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(up, c=-3.125, head=None, double=False, bars=0),
        dict(up, c=-1.1, head=None, double=False, bars=0),
        dict(up, c=1.2, head=None, double=False, bars=0),
        dict(up, c=3.5, head=None, double=False, bars=0),
    ]
    openings = dict(front=front, back=back)
    if v['side']:
        # free-standing / corner house: windows in the right wall (a terrace house has blind side walls)
        # (one or two upper windows: the triangle budget of 8k does not take more)
        openings['right'] = [dict(up, c=c, head=None, double=False, bars=0) for c in (2.4, -2.2)[:v['side']]]
    attic = [dict(kind='window', c=0.0, w=0.75, h=0.95, sill=0.5, storey=2, style='casement2', surround=trim, cover=False, bars=0)]
    ground_regions = [((IX0, P1X - 0.15, IY0, IY1), 'bld_concrete')]
    return dict(
        w=W, d=D, t=T, storeys=[GF, FF], slab=0.3,
        wall=v['wall'], inner='bld_interior_plaster',
        plinth=dict(mat='bld_stone_plinth', top=0.45, proj=0.04),
        string=dict(mat=trim, levels=[1]),
        cornice=dict(mat=trim, proj=0.3),
        quoins=trim,
        # roof colliders: 'wood' (tiles, battens and rafters can be shot through, not 5 m of brick) in
        # 0.2 m bands, so a band's outer corner stands at most ~0.1 m proud of the tile surface
        roof=dict(kind='gable', pitch=42.0, overhang=0.45, verge=0.3, mat='bld_roof_tiles', col='wood', band=0.2,
                  downpipes=[(X0 + 0.22, Y0), (X1 - 0.22, Y0), (X0 + 0.22, Y1), (X1 - 0.22, Y1)]),
        openings=openings,
        gable_openings=dict(left=attic, right=attic),
        ground=dict(top='bld_floor_boards', regions=ground_regions),
        floors=[dict(holes=[HOLE], top='bld_floor_boards')],
        # chimneys are built by chimneys() below: from the attic floor, not hanging under the tiles
    )


# ------------------------------------------------------------------------------------------------
# small props (cheap: the house has an 8k triangle budget)
# ------------------------------------------------------------------------------------------------
def lamp(b, x, y, z_ceil, drop=0.75):
    """Pendant lamp: ceiling rose, cord and a flat white enamel drum shade."""
    F = b.F
    b.box('bld_iron', F, x - 0.05, x + 0.05, y - 0.05, y + 0.05, z_ceil - 0.025, z_ceil, skip='+z')
    zs = z_ceil - drop
    b.box('bld_iron', F, x - 0.006, x + 0.006, y - 0.006, y + 0.006, zs + 0.09, z_ceil - 0.025, skip='-z+z')
    b.cyl('bld_plaster_white', (x, y, zs), (x, y, zs + 0.09), 0.19, segs=7, caps=(True, True))


def curtains(b, xc, w, y_in, sgn, z0, z1):
    """Pair of drapes and a rod inside a window (opening centre xc, width w) on a front (sgn=+1, room
    toward +y) or back (sgn=-1) wall whose inner face is at y_in."""
    F = b.F
    y0 = y_in + sgn * 0.07
    ya, yb = min(y0, y0 + sgn * 0.03), max(y0, y0 + sgn * 0.03)
    for s in (-1, 1):
        e = xc + s * w / 2
        a, c = sorted((e - s * 0.16, e + s * 0.14))
        b.box('bld_textile', F, a, c, ya, yb, z0, z1 - 0.06, skip='-z+z')
    yr = y0 + sgn * 0.045
    b.box('bld_iron', F, xc - w / 2 - 0.22, xc + w / 2 + 0.22, yr - 0.012, yr + 0.012, z1 - 0.05, z1 - 0.026, skip='-x+x')


def sack(b, x, y, h=0.62, r=0.24, yaw=0.0):
    """Linen sack (flour, sugar, groats) standing open: bellied sides, a pinched shoulder and a turned-down
    rim with the goods showing inside."""
    n = 8
    ang = [yaw + i * 2 * math.pi / n for i in range(n)]
    # (radius factor, height factor): bulging belly, waist under the rolled-down rim, rim flaring out
    rings = [(0.9, 0.0), (1.05, 0.22), (1.0, 0.62), (0.8, 0.86), (0.88, 0.92), (0.86, 1.0)]
    pts = [[(x + math.cos(a) * r * f * (1.0 + 0.06 * math.sin(3 * a + x)), y + math.sin(a) * r * f * 0.88, h * zf)
            for a in ang] for (f, zf) in rings]
    for k in range(len(rings) - 1):
        lo, hi = pts[k], pts[k + 1]
        for i in range(n):
            j = (i + 1) % n
            b.fpoly('bld_textile', b.F, [lo[i], lo[j], hi[j], hi[i]])
    top = [(px + (x - px) * 0.08, py + (y - py) * 0.08, h * 0.95) for (px, py, _z) in pts[-1]]
    b.fpoly('bld_plaster_white', b.F, top, (0, 0, 1))
    b.col('wood', b.F, x - r * 1.05, x + r * 1.05, y - r * 0.93, y + r * 0.93, 0.0, h)


def stock(b, x, y, w, d=0.38, h=2.4, n=5, seed=1, kind='grocer'):
    """Goods on a wall shelving unit (B.shelves(..., goods=False) at x, y, open side toward -y): rows of
    packets, tins and glass jars on every shelf, as a stocked 1930s shop shelf looks."""
    rng = B._rng(seed)
    F = b.F
    yf, yb = y - d / 2 + 0.04, y + d / 2 - 0.05
    for k in range(1, n):
        z = 0.1 + (h - 0.15) * k / n + 0.025
        zcap = (h - 0.15) / n - 0.06          # clear height to the next shelf
        xx = x - w / 2 + 0.06
        # one kind of goods per shelf run, as a shop sorts them
        run = ('jars', 'tins', 'packets', 'packets')[int(rng.random() * 4)] if kind != 'bakery' else 'loaves'
        while xx < x + w / 2 - 0.12:
            if rng.random() < 0.08:                      # an empty place on the shelf
                xx += 0.12
                continue
            if run == 'jars':
                rr = 0.05
                hh = min(zcap, 0.16 + 0.05 * rng.random())
                b.cyl('glass', (xx + rr, y - 0.03, z), (xx + rr, y - 0.03, z + hh), rr, segs=6, caps=(False, True))
                b.cyl('bld_roof_tin', (xx + rr, y - 0.03, z + hh), (xx + rr, y - 0.03, z + hh + 0.02), rr * 0.8, segs=6, caps=(False, True))
                xx += 2 * rr + 0.025
            elif run == 'tins':
                rr = 0.045
                hh = min(zcap, 0.11 + 0.04 * rng.random())
                for zz in ((z, z + hh),) if rng.random() < 0.5 or 2 * hh > zcap else ((z, z + hh), (z + hh, z + 2 * hh)):
                    b.cyl('bld_roof_tin', (xx + rr, y - 0.05, zz[0]), (xx + rr, y - 0.05, zz[1]), rr, segs=6, caps=(False, True))
                xx += 2 * rr + 0.02
            elif run == 'loaves':
                lw = 0.26
                b.box('bld_door', F, xx, xx + lw, yf + 0.03, yb - 0.05, z, z + 0.1, skip='-z+y')
                xx += lw + 0.03
            else:
                pw = 0.08 + 0.1 * rng.random()
                ph = min(zcap, 0.14 + 0.14 * rng.random())
                m = ('bld_textile', 'bld_window_frame', 'bld_wood_paint', 'bld_door')[int(rng.random() * 4)]
                b.box(m, F, xx, xx + pw, yf, yb, z, z + ph, skip='-z+y')
                xx += pw + 0.012


def barrel(b, x, y, h=0.82, r=0.29):
    """Oak barrel (herring, pickles) with an iron hoop and a lid."""
    b.cyl('bld_wood_planks', (x, y, 0.0), (x, y, h), r, segs=8, caps=(False, True))
    b.cyl('bld_iron', (x, y, h - 0.17), (x, y, h - 0.12), r + 0.008, segs=8, caps=(False, False))
    b.col('wood', b.F, x - r, x + r, y - r, y + r, 0.0, h)


def counter_goods(b, x0, y, h, kind):
    """On the counter (top at h, front edge toward -y): a beam scale, a till and a row of glass jars."""
    F = b.F
    # beam balance (waga): base, pillar, beam, two pans
    xs = x0
    b.box('bld_iron', F, xs - 0.2, xs + 0.2, y - 0.09, y + 0.09, h, h + 0.04, skip='-z')
    b.box('bld_iron', F, xs - 0.02, xs + 0.02, y - 0.02, y + 0.02, h + 0.04, h + 0.24, skip='-z')
    b.box('bld_iron', F, xs - 0.2, xs + 0.2, y - 0.012, y + 0.012, h + 0.22, h + 0.245, skip='-z')
    for s in (-1, 1):
        b.cyl('bld_roof_tin', (xs + s * 0.17, y, h + 0.12), (xs + s * 0.17, y, h + 0.14), 0.09, segs=6, caps=(False, True))
    # cash till (kasa): wooden body with a sloping iron key top
    xt = x0 + 1.55
    b.box('bld_door', F, xt - 0.2, xt + 0.2, y - 0.15, y + 0.15, h, h + 0.16, skip='-z')
    b.box('bld_iron', F, xt - 0.17, xt + 0.17, y - 0.02, y + 0.12, h + 0.16, h + 0.27, skip='-z')
    if kind == 'grocer':
        # glass jars of sweets / spices
        for k in range(3):
            xj = x0 + 0.5 + k * 0.2
            b.cyl('glass', (xj, y + 0.05, h), (xj, y + 0.05, h + 0.24), 0.065, segs=6, caps=(False, True))
    elif kind == 'butcher':
        # chopping block on the counter end
        b.box('bld_wood_planks', F, x0 + 0.45, x0 + 1.0, y - 0.2, y + 0.2, h, h + 0.12, skip='-z')


# ------------------------------------------------------------------------------------------------
def interior(b, sh, v):
    lv = sh['levels']
    Dm = sh['damage']
    gone = (lambda x, y, z: Dm is not None and Dm.in_collapse(x, y, z))  # noqa: E731
    c1 = lv[1] - 0.3          # ground-floor ceiling (under the first-floor slab)
    c2 = lv[2] - 0.3          # first-floor ceiling
    # hall / shop wall (0.3 m) with doors: ground floor hall -> back room; first floor hall -> both rooms
    pg = B.partition(b, P1X, IY0, P1X, IY1, 0.0, c1, t=0.3, doors=[(2.6 - IY0, 0.9, 2.05)])
    pf = B.partition(b, P1X, IY0, P1X, IY1, lv[1], c2, t=0.3, doors=[(-2.9 - IY0, 0.9, 2.05), (2.95 - IY0, 0.9, 2.05)])
    B.interior_door(b, pg, 2.6 - IY0, z0=0.0, t=0.3, open_deg=88, swing=-1, hinge='right')
    B.interior_door(b, pf, -2.9 - IY0, z0=lv[1], t=0.3, open_deg=90, swing=-1, hinge='left')
    B.interior_door(b, pf, 2.95 - IY0, z0=lv[1], t=0.3, open_deg=90, swing=-1, hinge='right')
    # front / back room wall (0.15 m) between the hall wall and the right outer wall
    x_a = P1X + 0.15
    qg = B.partition(b, IX1, P2Y, x_a, P2Y, 0.0, c1, t=0.15, doors=[(IX1 - 0.65, 0.9, 2.05)])
    # first floor: in the damaged house the wall ends where the collapsed corner has taken it away
    x_q = IX1
    if Dm is not None and Dm.c:
        while x_q > x_a + 1.0 and Dm.z_break(x_q, P2Y) < c2 + 0.1:
            x_q -= 0.1
    qf = B.partition(b, x_q, P2Y, x_a, P2Y, lv[1], c2, t=0.15, doors=[(x_q - 3.95, 0.9, 2.05)])
    B.interior_door(b, qg, IX1 - 0.65, z0=0.0, t=0.15, open_deg=85, swing=-1, hinge='left')
    B.interior_door(b, qf, x_q - 3.95, z0=lv[1], t=0.15, open_deg=88, swing=-1, hinge='right')
    # stair: 18 risers of 0.192 m along the left wall, closed underneath, handrail on the open side
    B.stairs(b, b.F, STAIR_X0, STAIR_W, STAIR_Y0, RISERS, RISE, GOING, 0.0, open_side='+x')
    B.balustrade(b, b.F, [(IX0 + 0.02, HOLE[2] - 0.04), (HOLE[1] + 0.04, HOLE[2] - 0.04), (HOLE[1] + 0.04, HOLE[3] - 0.25)], lv[1])
    # --- shop / front room ------------------------------------------------------------------------
    if v['shop']:
        # counter with room behind it (0.9 m to the shelves) and a way round its right end to the back-room door
        B.counter(b, b.F, 0.2, -1.27, w=2.8, d=0.62)
        counter_goods(b, -0.75, -1.3, 0.95, v['kind'])
        ys = P2Y - 0.075 - 0.2
        B.shelves(b, b.F, -1.05, ys, w=1.95, d=0.38, goods=False)
        B.shelves(b, b.F, 2.3, ys, w=1.9, d=0.38, goods=False)
        stock(b, -1.05, ys, 1.95, seed=3, kind=v['kind'])
        stock(b, 2.3, ys, 1.9, seed=4, kind=v['kind'])
        if v['kind'] == 'grocer':
            # sacks of flour, sugar and groats along the hall wall, a herring and a pickle barrel by the right wall
            sack(b, -1.83, -3.2, yaw=0.3)
            sack(b, -1.85, -2.65, h=0.56, yaw=1.1)
            sack(b, -1.8, -2.1, h=0.66, yaw=0.7)
            # (barrels kept 1.2 m clear of the back-room door: the way there runs between them and the shelf)
            barrel(b, 4.38, -1.55)
            barrel(b, 4.4, -2.18, h=0.74, r=0.26)
        elif v['kind'] == 'bakery':
            sack(b, -1.83, -3.2, yaw=0.3)
            sack(b, -1.85, -2.65, h=0.56, yaw=1.1)
        elif v['kind'] == 'butcher':
            barrel(b, 4.38, -1.55)
        lamp(b, 0.4, -1.9, c1)
    else:
        B.table(b, b.F, 1.0, -2.2, w=1.2, d=0.8)
        B.chair(b, b.F, 0.6, -2.85, yaw=0.0)
        B.chair(b, b.F, 1.4, -1.55, yaw=math.pi)
        B.wardrobe(b, b.F, 3.4, P2Y - 0.075 - 0.3, yaw=math.pi)
        lamp(b, 1.0, -2.2, c1)
    # --- back room (kitchen behind the shop) ------------------------------------------------------
    B.kitchen_range(b, b.F, 3.0, P2Y + 0.075 + 0.33, yaw=math.pi)
    # flue pipe from the range into the chimney in the wall behind it
    b.cyl('bld_iron', (3.35, P2Y + 0.25, 0.84), (3.35, P2Y + 0.25, 1.62), 0.065, segs=8, caps=(False, False))
    b.cyl('bld_iron', (3.35, P2Y + 0.315, 1.56), (3.35, P2Y + 0.06, 1.56), 0.065, segs=8, caps=(True, False))
    B.table(b, b.F, 1.0, 2.7, w=1.1, d=0.75)
    B.chair(b, b.F, 0.6, 2.05, yaw=0.0)
    B.chair(b, b.F, 1.4, 3.35, yaw=math.pi)
    B.wardrobe(b, b.F, P1X + 0.15 + 0.3, 1.5, yaw=math.pi / 2, w=1.05, d=0.55, h=1.95)
    lamp(b, 1.0, 2.6, c1, drop=0.65)
    # --- first floor: parlour (front) ---------------------------------------------------------------
    z1 = lv[1]
    F1 = B.Frame((0, 0, z1))
    B.tiled_stove(b, F1, -0.85, P2Y - 0.075 - 0.31, yaw=0.0)
    B.table(b, F1, 1.6, -1.9, w=1.3, d=0.85)
    for (cx, cy, yaw) in ((1.25, -1.25, math.pi), (1.95, -1.25, math.pi)):
        B.chair(b, F1, cx, cy, yaw=yaw)
    B.wardrobe(b, F1, P1X + 0.15 + 0.3, -1.2, yaw=math.pi / 2)
    lamp(b, 1.6, -1.9, c2, drop=0.8)
    for c in AXES[1:]:
        curtains(b, c, 1.15, IY0, 1, z1 + 0.75, z1 + 0.85 + 1.65 + 0.14)
    # --- first floor: bedroom (back) ----------------------------------------------------------------
    if not gone(1.2, P2Y + 1.1, z1 + 0.8):
        B.bed(b, F1, 1.2, P2Y + 0.075 + 1.02, yaw=0.0, w=1.4)
    if not gone(IX1 - 0.3, 2.3, z1 + 2.0):
        B.wardrobe(b, F1, IX1 - 0.3, 2.3, yaw=-math.pi / 2)
    if Dm is None or not Dm.c:          # in the damaged house the fallen corner's rubble lies here
        B.chair(b, F1, 3.1, 3.4, yaw=2.6)
    # (the pendant only where the whole ceiling round it is still there)
    if not any(gone(1.6 + dx, 2.4 + dy, c2 - 0.1) for dx in (-0.8, 0.0, 0.8) for dy in (-0.8, 0.0, 0.8)):
        lamp(b, 1.6, 2.4, c2, drop=0.7)
    for c in AXES[1:]:
        if not gone(c + 0.7, IY1 - 0.1, z1 + 2.6):
            curtains(b, c, 1.15, IY1, -1, z1 + 0.75, z1 + 0.85 + 1.65 + 0.14)


def chimneys(b, sh):
    """Chimney stacks from the attic floor (over the flues in the wall behind the stove and the range)
    through the ridge."""
    R = sh['roof']
    Dm = sh['damage']
    for (cx, cy, cw, cd) in CHIMNEYS:
        if Dm is not None and Dm.c and (Dm.roof_gone(cx, cy) or Dm.z_break(cx, cy) < R['z_ridge'] + 1.0):
            continue
        z0 = sh['z_wall']
        if Dm is not None and Dm.c and any(Dm.in_collapse(cx + sx * cw / 2, cy + sy * cd / 2, z0 + 0.05)
                                           for sx in (-1, 1) for sy in (-1, 1)):
            # the attic floor under it has come down with the corner: the stack (built up from the wall
            # below) stands free from the first-floor floor
            z0 = sh['levels'][1]
        zr = R['top_at'](min(cy - R['eave_y'][0], R['eave_y'][1] - cy))
        B.chimney(b, cx, cy, cw, cd, z0, max(R['z_ridge'] + 0.6, zr + 0.9))


def exterior(b, sh, v):
    Ff = sh['frames']['front']
    Fb = sh['frames']['back']
    u = lambda x: x - X0  # noqa: E731  front wall u from the building x
    if v['shop']:
        # shopfront; the sign is lettered here, 10 mm proud of the fascia (no z-fighting at range)
        depth = 0.09
        tops, z_top = 2.85, 3.28
        B.shopfront(b, Ff, u(-2.0), u(4.45), z_top, [(u(-1.6), u(1.7), 'shop', 0.55, 2.85), (u(2.85), u(4.15), 'door', 0.0, 2.85)],
                    sign=None, depth=depth)
        B.text(b, Ff, v['shop'], (u(-2.0) + u(4.45)) / 2, (tops + z_top - 0.12) / 2, -depth - 0.01, 'bld_window_frame',
               size=min(0.36, (z_top - 0.12 - tops) * 0.7))
        B.steps(b, Ff, u(3.5) - 0.75, u(3.5) + 0.75, -0.04, 2, rise=0.17, going=0.32)
    # entrance steps (go below ground so they never float on sloping ground)
    B.steps(b, Ff, u(-3.4) - 0.75, u(-3.4) + 0.75, -0.04, 2, rise=0.17, going=0.32)
    B.steps(b, Fb, (X1 - (-3.125)) - 0.65, (X1 - (-3.125)) + 0.65, -0.04, 1, rise=0.17, going=0.35)
    if v['number']:
        # house number on a dark enamel plate beside the street door (digits 10 mm in front of the plate)
        pw = 0.12 + 0.085 * len(v['number'])
        b.box('bld_iron', Ff, u(-4.4) - pw / 2, u(-4.4) + pw / 2, -0.012, 0.0, 2.08, 2.32, skip='+y')
        B.text(b, Ff, v['number'], u(-4.4), 2.2, -0.022, 'bld_plaster_white', size=0.16)


def build(variant='a', damaged=False):
    v = VARIANTS[variant]
    bid = ID + ('' if variant == 'a' else '_' + variant) + ('_damaged' if damaged else '')
    b = B.Building(bid, seed=12)
    sp = spec(v)
    if damaged:
        # shelled in September 1939: holes, broken roof and glass, the back-right corner of the upper floor
        # brought down (the shop, the hall, the stair and the front rooms stay enterable)
        dm = B.Damage('heavy', seed=4, collapse='back_right', detail=0.8)
        # the collapse is set here the way shell() would set it (same random draws, so the same break line),
        # but without the library's big diagonal heap: that heap reaches 4.5 m past the right wall and the
        # back wall, so the damaged house would not fit the intact one's footprint (terrace rows stand
        # 0.6 m apart). The fallen masonry lies instead in a half heap against the back wall, in the yard,
        # and in a heap on the bedroom floor under the break.
        lv = [0.0, GF, GF + FF]
        zc = lv[-2] + 0.45 + 0.5 * dm.rng.random()
        r = max(2.4, min(4.4, min(W, D) * (0.42 + 0.08 * dm.rng.random())))
        dm.set_collapse(X1, Y1, zc, lv[-1] + 0.4, r, floor=lv[-2], inner=(IX0, IX1, IY0, IY1),
                        out=(0.7071, 0.7071), wall=v['wall'], heap=False)
        sp['damage'] = dm
    sh = B.shell(b, sp)
    if damaged:
        rng = sh['damage'].rng
        # the heap against the back wall stays within the eaves (its colliders inside the intact house's
        # footprint, so maps can swap the two); the rest of the fallen masonry is an ankle-high spread of
        # bricks, tiles and battens further into the yard (no collider)
        B.scatter(b, X1 - 1.9, Y1 + 1.25, 2.0, 1.0, rng, n=22, kinds=('brick', 'brick', 'tile', 'batten'))
        B.heap(b, X1 - 1.95, Y1 + 0.02, 2.15, 0.6, 0.62, rng, yaw=0.0, half=True, wall=v['wall'],
               chunks=22, timber=3, tiles=6)
        rr = 1.1
        B.heap(b, IX1 - rr, IY1 - rr, rr * 0.95, rr * 0.95, 0.45, rng, yaw=0.0, z0=GF + 0.005, skirt=-0.01,
               wall=v['wall'], chunks=11, timber=2, tiles=3)
    interior(b, sh, v)
    chimneys(b, sh)
    exterior(b, sh, v)
    return b, sh


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    variant = argv[argv.index('--variant') + 1] if '--variant' in argv else 'a'
    damaged = '--damaged' in argv or '--ruin' in argv
    b, sh = build(variant, damaged)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        B.build_meshes(b)
    else:
        B.export(b, path=out_path, budget=20000 if damaged else 12000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        z1 = sh['levels'][1]
        B.previews(b, out, size=(W, D, sh['roof']['z_ridge']), levels=sh['levels'][:2], only=only, interiors=[
            ('shop', (3.9, -3.7, 1.65), (-1.5, 0.0, 1.1)),
            ('shop_counter', (-1.6, -3.6, 1.7), (1.5, -0.6, 0.9)),
            ('hall', (-2.75, -3.85, 1.7), (-4.2, 1.0, 2.0)),
            ('backroom', (4.3, 3.75, 1.6), (0.0, 1.0, 0.9)),
            ('range', (1.2, 3.6, 1.6), (3.2, P2Y, 1.2)),
            ('parlour', (4.3, -3.75, z1 + 1.6), (-1.0, -0.2, z1 + 0.9)),
            ('parlour_win', (1.0, 0.0, z1 + 1.6), (1.0, -4.1, z1 + 1.8)),
            ('bedroom', (4.3, 3.8, z1 + 1.6), (0.0, 1.0, z1 + 0.8)),
            ('landing', (-2.75, 3.85, z1 + 1.7), (-4.3, -1.5, z1 - 0.6)),
            ('stairtop', (-4.3, 0.2, z1 + 0.2), (-4.3, 2.0, z1 - 0.2)),
            ('attic', (4.0, 0.0, sh['z_wall'] + 1.4), (-2.0, 0.0, sh['z_wall'] + 1.0)),
        ])
