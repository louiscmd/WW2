"""pl_townhouse - two-storey house on the market square of a small Polish town, 1939 (kamieniczka).

Plastered brick (ochre lime wash, white trim), eaves to the street, steep gable roof of karpiowka
(beaver-tail) tiles with two chimneys on the ridge. Ground floor: a grocer's shop (sklep kolonialny)
with a wooden shopfront, display window, glazed double door and a painted sign; on the left a
through-passage hall (sien) from the street door to the yard door with the stair to the first floor.
Back room behind the shop with a coal range. First floor: a flat of two rooms (front parlour with a
tiled stove, back bedroom) off the stair landing. Cross windows with transoms (box windows upstairs),
shutters on the yard side.

    blender -b --factory-startup --python tools/blender/buildings/pl_townhouse.py -- [--preview <dir>] [--no-export]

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
STAIR_TOP = STAIR_Y0 + (RISERS - 1) * GOING   # 1.87
HOLE = (IX0, IX0 + STAIR_W, -1.6, STAIR_TOP)
AXES = (-3.4, -1.1, 1.2, 3.5)
TRIM = 'bld_plaster_white'

UP = dict(kind='window', w=1.15, h=1.65, sill=0.85, storey=1, surround=TRIM, head=TRIM, double=True)


def spec():
    front = [
        dict(kind='door', c=AXES[0], w=1.3, h=2.85, storey=0, fan=0.62, leaves=2, panels=(1, [1.0, 1.7]), opens=(97, 88)),
        dict(kind='shop', c=0.05, w=3.3, h=2.3, sill=0.55, storey=0, fy=0.1),
        dict(kind='door', c=AXES[3], w=1.3, h=2.85, storey=0, fan=0.55, leaves=2, glazed=True, panels=(1, [0.8, 1.5]), opens=(93, 99)),
    ] + [dict(UP, c=c) for c in AXES]
    back = [
        dict(kind='door', c=-3.125, w=1.02, h=2.3, storey=0, panels=(2, [1.0, 1.5]), open=88),
        # back room (kitchen): no COVER_ here - the game's 2 m navigation grid cannot route AI through the
        # interior doors, so an AI sent to these windows would end up outside the back wall
        dict(kind='window', c=-1.1, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(kind='window', c=1.2, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(kind='window', c=3.5, w=1.05, h=1.5, sill=0.95, storey=0, shutters='bld_wood_paint', bars=1, cover=False),
        dict(UP, c=-3.125, head=None, double=False, bars=0),
        dict(UP, c=-1.1, head=None, double=False, bars=0),
        dict(UP, c=1.2, head=None, double=False, bars=0),
        dict(UP, c=3.5, head=None, double=False, bars=0),
    ]
    right = [
        dict(UP, c=-2.2, head=None, double=False, bars=0),
        dict(UP, c=2.4, head=None, double=False, bars=0),
        dict(kind='window', c=2.4, w=1.05, h=1.5, sill=0.95, storey=0, surround=TRIM, cover=False),
    ]
    attic = [dict(kind='window', c=0.0, w=0.75, h=0.95, sill=0.5, storey=2, style='casement2', surround=TRIM, cover=False, bars=0)]
    return dict(
        w=W, d=D, t=T, storeys=[GF, FF], slab=0.3,
        wall='bld_plaster_ochre', inner='bld_interior_plaster',
        plinth=dict(mat='bld_stone_plinth', top=0.45, proj=0.04),
        string=dict(mat=TRIM, levels=[1]),
        cornice=dict(mat=TRIM, proj=0.3),
        quoins=TRIM,
        roof=dict(kind='gable', pitch=42.0, overhang=0.45, verge=0.3, mat='bld_roof_tiles',
                  downpipes=[(X0 + 0.22, Y0), (X1 - 0.22, Y0), (X0 + 0.22, Y1), (X1 - 0.22, Y1)]),
        openings=dict(front=front, back=back, right=right),
        gable_openings=dict(left=attic, right=attic),
        ground=dict(top='bld_floor_boards', regions=[((IX0, P1X - 0.15, IY0, IY1), 'bld_concrete')]),
        floors=[dict(holes=[HOLE], top='bld_floor_boards')],
        chimneys=[(-0.85, P2Y, 0.52, 0.52), (3.0, P2Y, 0.52, 0.52)],
    )


def interior(b, sh):
    lv = sh['levels']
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
    qf = B.partition(b, IX1, P2Y, x_a, P2Y, lv[1], c2, t=0.15, doors=[(IX1 - 3.95, 0.9, 2.05)])
    B.interior_door(b, qg, IX1 - 0.65, z0=0.0, t=0.15, open_deg=85, swing=-1, hinge='left')
    B.interior_door(b, qf, IX1 - 3.95, z0=lv[1], t=0.15, open_deg=88, swing=-1, hinge='right')
    # stair: 18 risers of 0.192 m along the left wall, closed underneath, handrail on the open side
    B.stairs(b, b.F, STAIR_X0, STAIR_W, STAIR_Y0, RISERS, RISE, GOING, 0.0, open_side='+x')
    B.balustrade(b, b.F, [(IX0 + 0.02, HOLE[2] - 0.04), (HOLE[1] + 0.04, HOLE[2] - 0.04), (HOLE[1] + 0.04, HOLE[3] - 0.25)], lv[1])
    # --- shop -------------------------------------------------------------------------------------
    # counter with room behind it (0.9 m to the shelves) and a way round its right end to the back-room door
    B.counter(b, b.F, 0.2, -1.27, w=2.8, d=0.62)
    B.shelves(b, b.F, -1.05, P2Y - 0.075 - 0.2, w=1.95, d=0.38, seed=3)
    B.shelves(b, b.F, 2.3, P2Y - 0.075 - 0.2, w=1.9, d=0.38, seed=4)
    # --- back room (kitchen behind the shop) ------------------------------------------------------
    B.kitchen_range(b, b.F, 3.0, P2Y + 0.075 + 0.33, yaw=math.pi)
    B.table(b, b.F, 1.0, 2.7, w=1.1, d=0.75)
    B.chair(b, b.F, 0.6, 2.05, yaw=0.0)
    B.chair(b, b.F, 1.4, 3.35, yaw=math.pi)
    B.wardrobe(b, b.F, P1X + 0.15 + 0.3, 1.5, yaw=math.pi / 2, w=1.05, d=0.55, h=1.95)
    # --- first floor: parlour (front) ---------------------------------------------------------------
    z1 = lv[1]
    F1 = B.Frame((0, 0, z1))
    B.tiled_stove(b, F1, -0.85, P2Y - 0.075 - 0.31, yaw=0.0)
    B.table(b, F1, 1.6, -1.9, w=1.3, d=0.85)
    for (cx, cy, yaw) in ((1.25, -2.55, 0.0), (1.95, -2.55, 0.0), (1.25, -1.25, math.pi), (1.95, -1.25, math.pi)):
        B.chair(b, F1, cx, cy, yaw=yaw)
    B.wardrobe(b, F1, P1X + 0.15 + 0.3, -1.2, yaw=math.pi / 2)
    # --- first floor: bedroom (back) ----------------------------------------------------------------
    B.bed(b, F1, 1.2, P2Y + 0.075 + 1.02, yaw=0.0, w=1.4)
    B.wardrobe(b, F1, IX1 - 0.3, 2.3, yaw=-math.pi / 2)
    B.chair(b, F1, 3.1, 3.4, yaw=2.6)


def exterior(b, sh):
    Ff = sh['frames']['front']
    Fb = sh['frames']['back']
    u = lambda x: x - X0  # noqa: E731  front wall u from the building x
    # shopfront with the sign "SKLEP KOLONJALNY" (pre-1936 spelling, still common on signs in 1939)
    B.shopfront(b, Ff, u(-2.0), u(4.45), 3.28, [(u(-1.6), u(1.7), 'shop', 0.55, 2.85), (u(2.85), u(4.15), 'door', 0.0, 2.85)],
                sign='SKLEP KOLONJALNY')
    # entrance steps (go below ground so they never float on sloping ground)
    B.steps(b, Ff, u(-3.4) - 0.75, u(-3.4) + 0.75, -0.04, 2, rise=0.17, going=0.32)
    B.steps(b, Ff, u(3.5) - 0.75, u(3.5) + 0.75, -0.04, 2, rise=0.17, going=0.32)
    B.steps(b, Fb, (X1 - (-3.125)) - 0.65, (X1 - (-3.125)) + 0.65, -0.04, 1, rise=0.17, going=0.35)
    # house number plate beside the street door (blue enamel plate: a dark iron plate here)
    B.text(b, Ff, '12', u(-4.4), 2.2, -0.012, 'bld_window_frame', size=0.16)
    b.box('bld_iron', Ff, u(-4.4) - 0.14, u(-4.4) + 0.14, -0.01, 0.0, 2.08, 2.32, skip='+y-z')


def build(ruin=False):
    """ruin: shell-damaged variant (holes, broken roof and glass, rubble) - kit test, not in the index."""
    b = B.Building(ID + ('_ruin' if ruin else ''), seed=12)
    sp = spec()
    if ruin:
        sp['damage'] = dict(seed=3, holes=5, roof=3, glass=0.6, rubble=4)
    sh = B.shell(b, sp)
    interior(b, sh)
    exterior(b, sh)
    return b, sh


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ruin = '--ruin' in argv
    b, sh = build(ruin)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if ruin and not out_path:
        argv.append('--no-export')
    if '--no-export' in argv:
        B.build_meshes(b)
    else:
        B.export(b, path=out_path, budget=8000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        z1 = sh['levels'][1]
        B.previews(b, out, size=(W, D, sh['roof']['z_ridge']), levels=sh['levels'][:2], only=only, interiors=[
            ('shop', (3.9, -3.7, 1.65), (-1.5, 0.0, 1.1)),
            ('hall', (-2.75, -3.85, 1.7), (-4.2, 1.0, 2.0)),
            ('backroom', (4.3, 3.75, 1.6), (0.0, 1.0, 0.9)),
            ('parlour', (4.3, -3.75, z1 + 1.6), (-1.0, -0.2, z1 + 0.9)),
            ('bedroom', (4.3, 3.8, z1 + 1.6), (0.0, 1.0, z1 + 0.8)),
            ('landing', (-2.75, 3.85, z1 + 1.7), (-4.3, -1.5, z1 - 0.6)),
        ])
