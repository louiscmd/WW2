"""pl_cottage_brick - single-storey red-brick house of a Polish village or small town, 1939 (dom murowany).

Typical interwar brick house of central Poland (Kutno, Lowicz, the Bzura country): walls of exposed red
brick 1.5 bricks thick (0.38 m) on a cement-rendered plinth, white plastered window surrounds (opaski) with
a small head moulding, a corbelled brick cornice with a dentil course under the eaves, brick gables with
an attic window, a 40 deg gable roof of red-painted sheet metal (blacha) with two chimneys on the ridge,
tin gutters and downpipes. In front of the hall door a wooden porch (ganek) with a gable of vertical
boards and a sun-ray decoration, painted wind boards and a finial, boarded side parapets with benches, on
a concrete platform with steps.

Plan (double-bay house, spine wall on the ridge line):
  front bay:  room 1 (pokoj, best room) | hall (sien) | storeroom (komora)
  back bay:   room 2 (bedroom)          | kitchen (living kitchen with a tiled coal range)
Front door, hall door to the kitchen and kitchen door to the yard lie on one axis, so the game's
navigation corridors of the two outside doors run straight through the house. Rooms 1 and 2 are entered
from the hall and the kitchen. Tiled room stoves back to back on the spine wall under one chimney, the
range under the other. A ladder to the attic hatch stands in the hall.

Game data: DOOR_ at the front and back doors; COVER_ in the two outside doorways on the door axis (window
positions are left out on purpose, see WIN below); COL_ boxes for every wall piece round the openings,
glass, floors, partitions, roof (own stepped shell along the slopes: wood, i.e. tin on boarding; brick gable
bands; the attic stays empty), chimneys, porch and furniture.

    blender -b --factory-startup --python tools/blender/buildings/pl_cottage_brick.py -- [--damaged] [--preview <dir>]
          [--no-export] [--only a,b] [--ground <z>]
    --damaged builds and exports pl_cottage_brick_damaged (same footprint, front and doors; see damage_spec()).

Frame: origin at the ground-floor floor level in the middle of the footprint, street front toward -Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from mathutils import Vector  # noqa: E402

ID = 'pl_cottage_brick'
W, D, T = 10.4, 8.2, 0.38          # outer footprint, wall thickness (1.5 bricks)
H = 3.15                           # floor to attic floor (top of the walls)
SLAB = 0.3
CEIL = H - SLAB                    # 2.85 m rooms
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
SP_T = 0.25                        # spine wall (load-bearing, on the ridge line y = 0)
PXL = -1.1                         # rooms / hall+kitchen partition (0.15)
PXS = 2.05                         # hall / storeroom partition (0.15, front bay only)
XD = 0.475                         # door axis: front door, hall-kitchen door, back door
PT = 0.15
BRICK = 'bld_brick_red'
TRIM = 'bld_plaster_white'
PORCH_W, PORCH_D = 2.5, 1.8        # porch (ganek) platform
PORCH_H = 2.05                     # top of the porch posts
PITCH = 40.0
DOOR_H, DOOR_FAN = 2.15, 0.3          # front door: surround top 2.30 stays under the porch roof boarding
ROOF_THICK = 0.18                  # kit default slab thickness of the roof (for the own roof colliders)
DM = None                          # Damage of the variant being built (None: intact)

# Window firing positions are not marked: the game's 2 m navigation grid only opens corridors straight
# through outside doors, so a COVER_ point in a room is reached in under a quarter of placements (an AI
# soldier walks at the wall from outside). The two doorway positions on the door axis are always reached.
WIN = dict(kind='window', w=1.0, h=1.4, sill=0.85, storey=0, surround=TRIM, head=TRIM, reveal_mat=TRIM, bars=1, cover=False)
CORBEL = [(0.0, 0.0), (0.06, 0.0), (0.06, 0.077), (0.11, 0.077), (0.11, 0.154), (0.16, 0.154), (0.16, 0.231), (0.0, 0.231)]


def spec():
    front = [
        dict(kind='door', c=XD, w=1.2, h=DOOR_H, storey=0, fan=DOOR_FAN, leaves=2, panels=(1, [1.0, 1.5]), opens=(96, 84), reveal_mat=TRIM),
        dict(WIN, c=-3.95),
        dict(WIN, c=-2.05),
        dict(WIN, c=3.47),                          # storeroom
    ]
    back = [
        dict(WIN, c=-3.0),
        dict(kind='door', c=XD, w=0.95, h=2.1, storey=0, leaves=1, panels=(1, [1.0, 1.0]), open=96, reveal_mat=TRIM),
        dict(WIN, c=2.15),
        dict(WIN, c=3.95),
    ]
    left = [dict(WIN, c=-1.92), dict(WIN, c=1.92)]
    right = [
        dict(kind='window', c=-1.92, w=0.6, h=0.8, sill=1.25, storey=0, style='casement2', surround=TRIM, reveal_mat=TRIM,
             bars=0, cover=False),                   # storeroom (barred, see exterior())
        dict(WIN, c=1.92),
    ]
    attic = [dict(kind='window', c=0.0, w=0.8, h=0.85, sill=0.5, storey=1, style='single', surround=TRIM, reveal_mat=TRIM,
                  cover=False, bars=1)]
    return dict(
        w=W, d=D, t=T, storeys=[H], slab=SLAB,
        wall=BRICK, inner='bld_interior_plaster',
        plinth=dict(mat='bld_plaster_grey', top=0.4, proj=0.03),
        cornice=dict(mat=BRICK, profile=CORBEL, proj=0.2, **{'return': 0.38}),
        quoins=None,
        roof=dict(kind='gable', pitch=PITCH, overhang=0.42, verge=0.32, mat='bld_roof_tin', fascia='bld_wood_planks',
                  under='bld_wood_planks', col=None, downpipes=[(X0 + 0.25, Y0), (X1 - 0.25, Y0), (X0 + 0.25, Y1), (X1 - 0.25, Y1)]),
        openings=dict(front=front, back=back, left=left, right=right),
        gable_openings=dict(left=attic, right=attic),
        ground=dict(top='bld_floor_boards', regions=[((PXL + PT / 2, PXS - PT / 2, IY0, -SP_T / 2), 'bld_brick_dark'),
                                                     ((PXS - PT / 2, IX1, IY0, -SP_T / 2), 'bld_concrete')]),
        floors=[],
        chimneys=[(-4.05, 0.0, 0.52, 0.52), (3.4, 0.0, 0.52, 0.52)],
    )


# ------------------------------------------------------------------------------------------------
# small pieces the kit does not have (built from library materials)
# ------------------------------------------------------------------------------------------------
def beam(b, mat, p0, p1, w, h):
    """Rectangular timber between two points (w across, h in the vertical plane of the beam)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.to_track_quat('X', 'Z').to_matrix()
    b.obox(mat, (p0 + p1) / 2, (d.length, w, h), rot)


def dentils(b, F, u0, u1, z0, h=0.065, w=0.12, step=0.25, depth=0.06, mat=BRICK):
    """Course of projecting brick headers (zabki) on a wall face (wall frame F, outside is -y)."""
    n = int((u1 - u0 - w) / step)
    off = (u1 - u0 - w - n * step) / 2
    for i in range(n + 1):
        a = u0 + off + i * step
        if DM is not None and DM.c:
            p = F.p(a + w / 2, -depth / 2, z0)
            if DM.z_break(p.x, p.y) < z0 + h + 0.1:
                continue                                  # fell with the collapsed corner
        b.box(mat, F, a, a + w, -depth, 0.0, z0, z0 + h, skip='+y+z')


RIDGE_ARC = (-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi)


def roll_ring(p, ax, r, segs, arc=RIDGE_ARC):
    """Points of a ridge roll's cross-section at p (same parametrisation as Building.cyl)."""
    ax = Vector(ax).normalized()
    up = Vector((0, 0, 1))
    e1 = (up - ax * up.dot(ax)).normalized()
    e2 = ax.cross(e1)
    return [Vector(p) + e1 * math.cos(arc[0] + (arc[1] - arc[0]) * i / segs) * r + e2 * math.sin(arc[0] + (arc[1] - arc[0]) * i / segs) * r
            for i in range(segs + 1)]


def roll_cap(b, mat, p, ax, r, segs, outward):
    """Closes the open end of a ridge roll (sheet-metal end plate), facing `outward`."""
    b.poly(mat, roll_ring(p, ax, r, segs), normal=outward)


def ridge_roll(b, p0, p1, r, segs=6, cap0=True, cap1=True, mat='bld_roof_tin'):
    p0, p1 = Vector(p0), Vector(p1)
    b.cyl(mat, p0, p1, r, segs=segs, arc=RIDGE_ARC, caps=(False, False))
    ax = p1 - p0
    if cap0:
        roll_cap(b, mat, p0, ax, r, segs, -ax)
    if cap1:
        roll_cap(b, mat, p1, ax, r, segs, ax)


def gone(x, y, m=0.0):
    """True if plan point (x, y) (or a point within m of it) lies in the collapsed corner of the damaged
    variant: walls there are broken below the ceiling, the ceiling and roof are gone - no furniture."""
    if DM is None or not DM.c:
        return False
    for (dx, dy) in ((0, 0), (m, 0), (-m, 0), (0, m), (0, -m)):
        if DM.z_break(x + dx, y + dy) < H + 0.25:
            return True
    return False


def roof_colliders(b, R):
    """Own roof colliders (the kit's bands fill the whole attic): a stepped shell 0.7 m deep following
    each slope (sheet metal on boarding and rafters = wood) from the eave edge to the ridge, eaves and
    verges included, and stepped brick bands for the two gable triangles. The attic in between is empty,
    so shells and bullets that pierce the roof carry on to the ceiling. Bands over the collapsed corner
    of the damaged variant are left out."""
    tp = math.tan(math.radians(PITCH))
    vt = ROOF_THICK / math.cos(math.radians(PITCH))      # vertical thickness of the roof slab
    hz = vt / tp                                          # its horizontal thickness
    ey0, ey1 = R['eave_y']
    ze, zr = R['z_edge'], R['z_ridge']
    gx0, gx1 = X0 - 0.32, X1 + 0.32

    def keep(x, y, z):
        return DM is None or not DM.c or (DM.z_break(x, y) > z + 0.1 and not DM.roof_gone(x, y))

    def runs(a0, a1, f, step=0.5):
        """Splits a0..a1 into runs where f(mid) holds."""
        n = max(1, int(round((a1 - a0) / step)))
        out, cur = [], None
        for i in range(n):
            s0, s1 = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n
            if f((s0 + s1) / 2):
                cur = [cur[0], s1] if cur else [s0, s1]
            else:
                if cur:
                    out.append(cur)
                cur = None
        if cur:
            out.append(cur)
        return out

    band = 0.35
    z = ze - vt
    while z < zr - 0.02:
        zt = min(zr, z + band)
        yo = max(0.0, (z - ze) / tp)               # top surface reaches z here (from the eave edge)
        yi = min(0.0 - ey0, (zt - ze) / tp + hz)   # underside reaches zt here
        for sgn in (-1, 1):
            if sgn < 0:
                y_a, y_b = ey0 + yo, ey0 + yi
            else:
                y_a, y_b = ey1 - yi, ey1 - yo
            ym = (y_a + y_b) / 2
            for (a, c) in runs(gx0, gx1, lambda x: keep(x, ym, (z + zt) / 2)):
                b.col('wood', b.F, a, c, y_a, y_b, z, zt)
        z = zt
    # gable triangles (brick), from the attic floor up under the roof boarding
    z = H
    while z < zr - vt - 0.02:
        zt = min(zr - vt, z + band)
        zm = (z + zt) / 2
        yh = min(-Y0, -(ey0 + (zm - ze + vt) / tp))   # half width of the gable at zm
        if yh > 0.05:
            for (xa, xb) in ((X0, X0 + T), (X1 - T, X1)):
                for (a, c) in runs(-yh, yh, lambda y: keep((xa + xb) / 2, y, zm)):
                    b.col('brick', b.F, xa, xb, a, c, z, zt)
        z = zt


def bench_col(b, F, x, y, w=1.4, yaw=0.0, mat='bld_door'):
    B.bench(b, F, x, y, w=w, yaw=yaw, mat=mat)
    S = F.sub(x, y, 0, yaw)
    b.col('wood', S, -w / 2, w / 2, -0.17, 0.17, 0.0, 0.53)   # above the 0.5 m step height: not walked onto


def dresser(b, F, x, y, yaw=0.0, w=1.2):
    """Kitchen dresser (kredens): panelled base cupboard with a worktop, glazed upper cabinet set back on
    it, a cornice; front toward -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    d0, d1 = 0.5, 0.36
    b.box(m, S, -w / 2, w / 2, -d0 / 2, d0 / 2, 0.0, 0.84, skip='-z-y')
    b.panel_grid(m, S, -w / 2, w / 2, 0.06, 0.84, -d0 / 2 - 0.02, -d0 / 2, 2, 1, 0.07, 0.06, inset=0.008, back=False)
    b.box(m, S, -w / 2 - 0.02, w / 2 + 0.02, -d0 / 2 - 0.04, d0 / 2, 0.84, 0.88)
    yb = d0 / 2 - d1
    # open niche (as on a real kredens): turned side posts and a back board carry the upper cabinet
    for sx in (-1, 1):
        b.box(m, S, sx * (w / 2 - 0.03) - 0.025, sx * (w / 2 - 0.03) + 0.025, yb, yb + 0.05, 0.88, 1.22, skip='-z+z')
    b.box(m, S, -w / 2 + 0.03, w / 2 - 0.03, d0 / 2 - 0.02, d0 / 2, 0.88, 1.22, skip='-z+z+y')
    b.box(m, S, -w / 2 + 0.03, w / 2 - 0.03, yb, d0 / 2, 1.22, 2.05, skip='-y-z')
    fills = [['glass', 'glass']]
    b.panel_grid(m, S, -w / 2 + 0.03, w / 2 - 0.03, 1.22, 2.05, yb - 0.02, yb, 2, 1, 0.06, 0.05, fills=fills, back=False)
    b.box(m, S, -w / 2 - 0.01, w / 2 + 0.01, yb - 0.05, d0 / 2, 2.05, 2.12)
    # plates on the shelves behind the glass are suggested by a light board
    b.box('bld_window_frame', S, -w / 2 + 0.1, w / 2 - 0.1, d0 / 2 - 0.03, d0 / 2 - 0.01, 1.3, 1.95, skip='+y')
    b.col('wood', S, -w / 2, w / 2, -d0 / 2, d0 / 2, 0.0, 2.12)


def chest(b, F, x, y, yaw=0.0, w=1.0, d=0.5, h=0.55):
    """Painted dowry chest (skrzynia) with a lid and iron bands; front toward -y."""
    S = F.sub(x, y, 0, yaw)
    b.box('bld_wood_paint', S, -w / 2, w / 2, -d / 2, d / 2, 0.06, h - 0.06, skip='-z+z')
    b.box('bld_wood_paint', S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, h - 0.06, h)
    for sx in (-1, 1):
        b.box('bld_door', S, sx * (w / 2 - 0.08) - 0.05, sx * (w / 2 - 0.08) + 0.05, -d / 2, d / 2, 0.0, 0.06, skip='-z')
    for sx in (-1, 1):
        b.box('bld_iron', S, sx * 0.25 - 0.025, sx * 0.25 + 0.025, -d / 2 - 0.025, -d / 2, 0.1, h, skip='+y-z')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def barrel(b, F, x, y, r=0.3, h=0.8):
    """Stave barrel with two iron hoops (sauerkraut, pickles)."""
    p = F.p(x, y, 0)
    b.cyl('bld_wood_planks', (p.x, p.y, 0.0), (p.x, p.y, h), r, segs=10, caps=(False, True))
    for zz in (0.12, h - 0.14):
        b.cyl('bld_iron', (p.x, p.y, zz), (p.x, p.y, zz + 0.04), r + 0.008, segs=10, caps=(False, False))
    b.col('wood', F, x - r, x + r, y - r, y + r, 0.0, h)


def crucifix(b, Fw, u, z, y=0.0):
    """Wooden crucifix on a wall (wall frame, the room is +y; y = the inner face)."""
    b.box('bld_door', Fw, u - 0.02, u + 0.02, y, y + 0.025, z - 0.3, z + 0.12, skip='-y')
    b.box('bld_door', Fw, u - 0.12, u + 0.12, y, y + 0.025, z - 0.02, z + 0.02, skip='-y')


def picture(b, Fw, u, z, w=0.42, h=0.55, y=0.0):
    """Framed holy picture (dark frame, pale print) hanging on a wall (wall frame, room at +y, y = face)."""
    b.box('bld_door', Fw, u - w / 2, u + w / 2, y, y + 0.025, z - h / 2, z + h / 2, skip='-y')
    b.fpoly('bld_window_frame', Fw, [(u - w / 2 + 0.05, y + 0.028, z - h / 2 + 0.05), (u + w / 2 - 0.05, y + 0.028, z - h / 2 + 0.05),
                                     (u + w / 2 - 0.05, y + 0.028, z + h / 2 - 0.05), (u - w / 2 + 0.05, y + 0.028, z + h / 2 - 0.05)], (0, 1, 0))


def commode(b, F, x, y, yaw=0.0, w=0.95, d=0.5, h=0.85):
    """Chest of drawers (komoda) with three drawers; front toward -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -w / 2, w / 2, -d / 2, d / 2, 0.08, h - 0.03, skip='-z+z-y')
    b.panel_grid(m, S, -w / 2, w / 2, 0.08, h - 0.03, -d / 2 - 0.02, -d / 2, 1, 3, 0.05, 0.035, inset=0.008, back=False)
    b.box(m, S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.04, d / 2, h - 0.03, h)
    b.box(m, S, -w / 2 + 0.02, w / 2 - 0.02, -d / 2 + 0.02, d / 2, 0.0, 0.08, skip='-z+y')
    for k in range(3):
        zz = 0.08 + 0.05 + (h - 0.03 - 0.08 - 0.1) * (k + 0.5) / 3
        b.box('bld_iron', S, -0.05, 0.05, -d / 2 - 0.045, -d / 2 - 0.02, zz - 0.012, zz + 0.012, skip='+y')
    b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def pegs(b, Fw, u0, u1, z, y=0.0):
    """Coat rail with wooden pegs on a wall (room at +y)."""
    b.box('bld_door', Fw, u0, u1, y, y + 0.025, z - 0.06, z + 0.06, skip='-y')
    n = int((u1 - u0) / 0.25)
    for i in range(n):
        u = u0 + 0.125 + i * 0.25
        b.box('bld_door', Fw, u - 0.015, u + 0.015, y + 0.025, y + 0.11, z - 0.015, z + 0.015, skip='-y')


def ladder(b, xw, y0, y1, out, top, mat='bld_wood_planks'):
    """Wooden ladder stored against a wall (wall face at x = xw, room toward +x): two rails from the floor
    `out` m from the wall up to the wall at height `top`, rungs every 0.3 m."""
    for yy in (y0 + 0.03, y1 - 0.03):
        beam(b, mat, (xw + out, yy, 0.0), (xw + 0.04, yy, top - 0.02), 0.05, 0.075)
    n = int((top - 0.35) / 0.3)
    for k in range(n):
        z = 0.3 + k * 0.3
        x = xw + out - (out - 0.04) * z / (top - 0.02)
        b.box(mat, b.F, x - 0.018, x + 0.018, y0 + 0.055, y1 - 0.055, z - 0.018, z + 0.018, skip='-y+y')
    b.col('wood', b.F, xw, xw + out, y0, y1, 0.0, top)


def lamp(b, x, y, z_low=2.05, top=CEIL):
    """Hanging kerosene lamp (no electricity in most villages in 1939): rod from the ceiling, enamel shade,
    brass font and a glass chimney."""
    b.cyl('bld_iron', (x, y, z_low + 0.2), (x, y, top), 0.01, segs=4, caps=(False, False))
    b.cyl('bld_window_frame', (x, y, z_low + 0.17), (x, y, z_low + 0.2), 0.2, segs=10, caps=(True, True))
    b.cyl('bld_window_frame', (x, y, z_low + 0.2), (x, y, z_low + 0.24), 0.06, segs=6, caps=(False, False))
    b.cyl('bld_iron', (x, y, z_low), (x, y, z_low + 0.08), 0.075, segs=8, caps=(True, True))
    b.cyl('glass', (x, y, z_low + 0.08), (x, y, z_low + 0.17), 0.035, segs=6, caps=(False, False))


def curtains(b, Fw, u0, u1, zb, zt, kitchen=False):
    """Lace curtains hung on the inside of a window (wall frame, room at +y, inner face y = T): side
    panels and a valance on a wooden rail in the rooms, a half-height cafe curtain (zazdrostka) in the
    kitchen. Both faces, so they read from the street through the glass and from the room."""
    y = T + 0.04

    def panel(a0, a1, c0, c1, yy):
        # two faces 3 mm apart (the mesh welding drops coincident faces)
        b.fpoly('bld_textile', Fw, [(a0, yy, c0), (a1, yy, c0), (a1, yy, c1), (a0, yy, c1)], (0, -1, 0))
        yy += 0.003
        b.fpoly('bld_textile', Fw, [(a0, yy, c0), (a1, yy, c0), (a1, yy, c1), (a0, yy, c1)], (0, 1, 0))

    if kitchen:
        panel(u0 + 0.04, u1 - 0.04, zb + 0.1, zb + 0.62, y)
        b.cyl('bld_iron', Fw.p(u0 - 0.02, y, zb + 0.63), Fw.p(u1 + 0.02, y, zb + 0.63), 0.006, segs=4, caps=(False, False))
        return
    panel(u0 - 0.12, u0 + 0.24, zb - 0.06, zt + 0.12, y)
    panel(u1 - 0.24, u1 + 0.12, zb - 0.06, zt + 0.12, y)
    panel(u0 - 0.14, u1 + 0.14, zt - 0.14, zt + 0.12, y + 0.012)
    b.box('bld_door', Fw, u0 - 0.2, u1 + 0.2, T, y + 0.03, zt + 0.12, zt + 0.16, skip='-y')


def bucket_bench(b, F, x, y, yaw=0.0):
    """Low bench with two water buckets (no running water in a 1939 village kitchen)."""
    S = F.sub(x, y, 0, yaw)
    b.box('bld_door', S, -0.45, 0.45, -0.2, 0.2, 0.5, 0.54)
    for sx in (-1, 1):
        b.box('bld_door', S, sx * 0.38 - 0.03, sx * 0.38 + 0.03, -0.17, 0.17, 0.0, 0.5, skip='-z+z')
        c = S.p(sx * 0.2, 0.0, 0.54)
        b.cyl('bld_iron', (c.x, c.y, 0.54), (c.x, c.y, 0.82), 0.14, segs=8, caps=(True, False))
        b.cyl('bld_iron', (c.x, c.y, 0.56), (c.x, c.y, 0.82), 0.132, segs=8, caps=(False, False), inside=True)
        b.cyl('bld_iron', (c.x, c.y, 0.8), (c.x, c.y, 0.82), 0.14, segs=8, caps=(False, False))      # rim band
        b.poly('glass', [(c.x + 0.131 * math.cos(a), c.y + 0.131 * math.sin(a), 0.75)
                         for a in (k * math.pi / 4 for k in range(8))], normal=(0, 0, 1))                  # water
    b.col('wood', S, -0.45, 0.45, -0.2, 0.2, 0.0, 0.82)


# ------------------------------------------------------------------------------------------------
def interior(b, sh):
    F = b.F
    Ffront, Fback, Fleft = sh['frames']['front'], sh['frames']['back'], sh['frames']['left']
    # spine wall (0.25, brick) with the hall -> kitchen door on the door axis
    sp = B.partition(b, IX0, 0.0, IX1, 0.0, 0.0, CEIL, t=SP_T, doors=[(XD - IX0, 0.9, 2.05)])
    B.interior_door(b, sp, XD - IX0, wd=0.9, z0=0.0, t=SP_T, open_deg=92, swing=1, hinge='right')
    # rooms | hall + kitchen (0.15): front part (hall -> room 1), back part (kitchen -> room 2)
    yd1, yd2 = -0.85, 0.85
    pf = B.partition(b, PXL, IY0, PXL, -SP_T / 2, 0.0, CEIL, t=PT, doors=[(yd1 - IY0, 0.85, 2.0)])
    B.interior_door(b, pf, yd1 - IY0, wd=0.85, hd=2.0, z0=0.0, t=PT, open_deg=88, swing=1, hinge='right')
    pb = B.partition(b, PXL, SP_T / 2, PXL, IY1, 0.0, CEIL, t=PT, doors=[(yd2 - SP_T / 2, 0.85, 2.0)])
    B.interior_door(b, pb, yd2 - SP_T / 2, wd=0.85, hd=2.0, z0=0.0, t=PT, open_deg=88, swing=1, hinge='left')
    # hall | storeroom
    ps = B.partition(b, PXS, IY0, PXS, -SP_T / 2, 0.0, CEIL, t=PT, doors=[(yd1 - IY0, 0.8, 2.0)])
    B.interior_door(b, ps, yd1 - IY0, wd=0.8, hd=2.0, z0=0.0, t=PT, open_deg=85, swing=-1, hinge='left')

    # --- room 1 (pokoj): best room, front left -------------------------------------------------
    B.tiled_stove(b, F, -4.05, -SP_T / 2 - 0.3 - 0.05, yaw=0.0, w=0.75, d=0.6, h=2.25)
    B.table(b, F, -3.0, -2.35, w=1.15, d=0.8)
    for (cx, cy, yaw) in ((-3.3, -3.0, 0.0), (-2.7, -3.0, 0.0), (-3.3, -1.7, math.pi), (-2.7, -1.7, math.pi)):
        B.chair(b, F, cx, cy, yaw=yaw)
    B.wardrobe(b, F, PXL - PT / 2 - 0.3, -2.75, yaw=-math.pi / 2, w=1.1, d=0.56, h=2.0)
    commode(b, F, IX0 + 0.25, -3.15, yaw=math.pi / 2, w=0.9, d=0.48)
    crucifix(b, Ffront, -3.0 - X0, 2.15, y=T)
    picture(b, Fleft, Y1 - (-3.15), 1.55, y=T)
    lamp(b, -3.0, -2.35)
    # curtains in every room and kitchen window (not in the storeroom)
    sp = spec()
    to_u = {'front': lambda c: c - X0, 'right': lambda c: c - Y0, 'back': lambda c: X1 - c, 'left': lambda c: Y1 - c}
    kitchen_w = {('back', 2.15), ('back', 3.95), ('right', 1.92)}
    store_w = {('front', 3.47), ('right', -1.92)}
    for side, ops in sp['openings'].items():
        for o in ops:
            if o['kind'] != 'window' or (side, o['c']) in store_w:
                continue
            uc = to_u[side](o['c'])
            curtains(b, sh['frames'][side], uc - o['w'] / 2, uc + o['w'] / 2, o['sill'], o['sill'] + o['h'],
                     kitchen=(side, o['c']) in kitchen_w)

    # --- room 2 (bedroom), back left ------------------------------------------------------------
    B.tiled_stove(b, F, -4.05, SP_T / 2 + 0.3 + 0.05, yaw=math.pi, w=0.75, d=0.6, h=2.25)
    B.bed(b, F, PXL - PT / 2 - 0.06 - 0.7, IY1 - 1.02, yaw=math.pi, w=1.4)
    # dowry chest under the left window, not at the foot of the bed: there it left only 0.53 m between
    # itself and the wardrobe, too narrow for a soldier to get past the door into the room. In the
    # damaged house that wall lies under the rubble of the collapsed corner, chest and chair with it.
    if DM is None:
        chest(b, F, IX0 + 0.26, 2.35, yaw=math.pi / 2, w=1.0, d=0.48)
        B.chair(b, F, -4.3, 3.35, yaw=2.4)
    picture(b, Fback, X1 - (PXL - PT / 2 - 0.76), 1.75, y=T)
    B.wardrobe(b, F, -3.0, SP_T / 2 + 0.29, yaw=math.pi, w=1.1, d=0.56, h=2.0)

    # --- kitchen, back right ------------------------------------------------------------------------
    B.kitchen_range(b, F, 3.4, SP_T / 2 + 0.33, yaw=math.pi, w=1.1, d=0.65)
    dresser(b, F, PXL + PT / 2 + 0.26, 2.45, yaw=math.pi / 2, w=1.2)
    B.table(b, F, 3.25, 2.1, w=1.2, d=0.75)
    for (cx, cy, yaw) in ((2.95, 1.45, 0.0), (3.55, 1.45, 0.0)):
        B.chair(b, F, cx, cy, yaw=yaw)
    bench_col(b, F, 3.25, 2.75, w=1.1, yaw=0.0)
    bucket_bench(b, F, IX1 - 0.22, 0.95, yaw=-math.pi / 2)
    # pots on the range, an embroidered wall hanging (makatka) over it, a plate rack on the wall
    for (px, r, hh) in ((3.1, 0.13, 0.17), (3.6, 0.1, 0.13)):
        b.cyl('bld_iron', (px, 0.5, 0.84), (px, 0.5, 0.84 + hh), r, segs=8, caps=(False, True))
    b.box('bld_textile', F, 2.85, 3.95, SP_T / 2, SP_T / 2 + 0.008, 1.25, 1.85, skip='-y')
    b.cyl('bld_door', (2.8, SP_T / 2 + 0.02, 1.86), (4.0, SP_T / 2 + 0.02, 1.86), 0.012, segs=4, caps=(False, False))
    B.shelves(b, B.Frame((0, 0, 1.45)), IX1 - 0.12, 3.1, w=0.9, d=0.24, h=0.62, n=2, yaw=-math.pi / 2, seed=11, col=False)
    b.col('wood', F, IX1 - 0.24, IX1, 2.65, 3.55, 1.45, 2.07)
    lamp(b, 3.25, 2.1)
    # firing positions in the two outside doorways (on the door axis, see WIN)
    b.cover(F, XD, IY1 - 0.95)
    b.cover(F, XD, IY0 + 0.7)

    # --- hall (sien) and storeroom ----------------------------------------------------------------
    pegs(b, ps, -3.2 - IY0, -2.0 - IY0, 1.75, y=PT)
    bench_col(b, F, PXL + PT / 2 + 0.19, -2.75, w=1.1, yaw=-math.pi / 2)
    picture(b, Ffront, 1.55 - X0, 1.7, w=0.36, h=0.46, y=T)
    ladder(b, PXL + PT / 2, -1.97, -1.47, 0.62, CEIL)
    # closed attic hatch (klapa) in the hall ceiling
    b.box('bld_door', F, -0.75, 0.05, -2.45, -1.65, CEIL - 0.035, CEIL, skip='+z')
    b.box('bld_door', F, -0.82, 0.12, -2.52, -1.58, CEIL - 0.015, CEIL, skip='+z')
    B.shelves(b, F, IX1 - 0.2, IY0 + 0.08 + 0.6, w=1.2, d=0.36, h=2.2, n=4, yaw=-math.pi / 2, seed=7)   # clear of the window
    B.shelves(b, F, 3.3, -SP_T / 2 - 0.19, w=1.8, d=0.34, h=2.2, n=4, yaw=0.0, seed=9)   # open side to the room (-y)
    barrel(b, F, 2.55, -3.25, r=0.28, h=0.75)
    barrel(b, F, 3.2, -3.3, r=0.24, h=0.65)


def porch(b):
    """Wooden porch (ganek) in front of the hall door: concrete platform and steps, four posts with knee
    braces, plates and a tie beam, boarded side parapets with benches, a low gable roof of sheet metal
    with a boarded gable, wind boards and a finial."""
    F = b.F
    x0, x1 = XD - PORCH_W / 2, XD + PORCH_W / 2
    yf, yb = Y0 - PORCH_D, Y0
    # platform (reaches 0.6 m below the floor) and two steps
    b.box('bld_concrete', F, x0, x1, yf, yb, -0.6, -0.01, skip='+y')
    b.col('concrete', F, x0, x1, yf, yb, -0.6, -0.01)
    B.steps(b, F, x0 + 0.3, x1 - 0.3, yf, 2, rise=0.16, going=0.3, z_top=-0.17, mat='bld_concrete')
    # posts
    pw = 0.14
    xs = (x0 + 0.1, x1 - 0.1)
    ys = (yf + 0.1, yb - 0.12)
    for px in xs:
        for py in ys:
            b.box('bld_wood_planks', F, px - pw / 2, px + pw / 2, py - pw / 2, py + pw / 2, -0.01, PORCH_H, skip='-z')
            b.col('wood', F, px - pw / 2, px + pw / 2, py - pw / 2, py + pw / 2, 0.0, PORCH_H)
    # plates along the sides and the tie beam across the front
    zt = PORCH_H + 0.15
    for px in xs:
        b.box('bld_wood_planks', F, px - 0.075, px + 0.075, yf - 0.05, yb, PORCH_H, zt, skip='+y')
    b.box('bld_wood_planks', F, x0 - 0.02, x1 + 0.02, ys[0] - 0.075, ys[0] + 0.075, PORCH_H, zt)
    b.col('wood', F, x0, x1, yf, yb, PORCH_H, zt)
    # knee braces (zastrzaly) from the posts to the plates and the tie beam
    br = 0.45
    for px, sx in ((xs[0], 1), (xs[1], -1)):
        beam(b, 'bld_wood_planks', (px, ys[0] + 0.0, PORCH_H - br), (px, ys[0] + br, PORCH_H), 0.09, 0.1)
        beam(b, 'bld_wood_planks', (px, ys[1], PORCH_H - br), (px, ys[1] - br, PORCH_H), 0.09, 0.1)
        beam(b, 'bld_wood_planks', (px, ys[0], PORCH_H - br), (px + sx * br, ys[0], PORCH_H), 0.09, 0.1)
    # side parapets: vertical boards on rails, a capping board; benches inside
    for px, sx in ((xs[0], -1), (xs[1], 1)):
        ya, yb2 = ys[0] + pw / 2, ys[1] - pw / 2
        b.box('bld_wood_planks', F, px - 0.02, px + 0.02, ya, yb2, -0.01, 0.85, skip='-z-y+y')
        b.box('bld_wood_planks', F, px - 0.06, px + 0.06, ya - 0.02, yb2 + 0.02, 0.85, 0.9)
        b.col('wood', F, px - 0.06, px + 0.06, ya, yb2, 0.0, 0.9)
        # benches kept 0.4 m back from the front posts: an AI path entering the porch at an angle
        # passes the mouth of the porch without clipping a bench corner
        bench_col(b, B.Frame((0, 0, -0.01)), px - sx * 0.25, yb2 - 0.05 - 0.5, w=1.0, yaw=math.pi / 2)
    # roof: two slopes, ridge along y on the door axis, back end against the wall under the main eave
    pitch = math.radians(26.0)
    ov = 0.18
    half = PORCH_W / 2 + ov
    th = 0.11
    ze = zt - ov * math.tan(pitch) + 0.02
    zr = ze + half * math.tan(pitch)
    yfr = yf - 0.28
    for sgn in (-1, 1):
        xe = XD + sgn * half
        top = [Vector((xe, yfr, ze)), Vector((XD, yfr, zr)), Vector((XD, yb, zr)), Vector((xe, yb, ze))]
        n = B._newell(top)
        b.poly('bld_roof_tin', top, normal=n if n.z > 0 else -n)
        bot = [p - Vector((0, 0, th)) for p in top]
        b.poly('bld_wood_planks', bot, normal=-n if n.z > 0 else n)
        # fascia along the eave and the front edge
        b.poly('bld_wood_planks', [top[0], top[3], bot[3], bot[0]], normal=(sgn, 0, 0))
        b.poly('bld_wood_planks', [top[0], top[1], bot[1], bot[0]], normal=(0, -1, 0))
        # wind board (deska szczytowa) along the front verge, painted
        beam(b, 'bld_wood_paint', (xe - sgn * 0.01, yfr - 0.02, ze - 0.045), (XD, yfr - 0.02, zr - 0.045), 0.025, 0.11)
    # ridge cap
    ridge_roll(b, (XD, yfr - 0.02, zr - 0.01), (XD, yb, zr - 0.01), 0.07, segs=4, cap0=True, cap1=False)
    # boarded gable over the tie beam (both faces), vertical boards, apex under the roof boarding
    yg = ys[0] - 0.075
    hg = (zr - th) - zt
    g = [(x0, yg, zt), (x1, yg, zt), (XD, yg, zt + hg)]
    b.fpoly('bld_wood_planks', F, g, (0, -1, 0))
    b.fpoly('bld_wood_planks', F, [(p[0], p[1] + 0.02, p[2]) for p in g], (0, 1, 0))
    # sun-ray battens radiating from a half disc at the bottom middle of the gable (a common folk
    # decoration), kept inside the triangle, and a turned finial at the front of the ridge
    tg = hg / (PORCH_W / 2)
    apex = Vector((XD, yg - 0.012, zt + 0.03))
    for k in range(7):
        a = math.radians(14 + k * 25.3)
        L = (hg - 0.03 - 0.06) / (math.sin(a) + abs(math.cos(a)) * tg)
        beam(b, 'bld_wood_paint', apex, apex + Vector((math.cos(a) * L, 0, math.sin(a) * L)), 0.02, 0.035)
    disc = [apex + Vector((math.cos(math.pi * i / 8) * 0.17, -0.012, math.sin(math.pi * i / 8) * 0.17)) for i in range(9)]
    b.poly('bld_wood_paint', disc, normal=(0, -1, 0))
    b.box('bld_wood_paint', F, XD - 0.025, XD + 0.025, yfr - 0.05, yfr, zr - 0.12, zr + 0.3, skip='-z')
    b.cyl('bld_wood_paint', (XD, yfr - 0.025, zr + 0.3), (XD, yfr - 0.025, zr + 0.36), 0.04, segs=6)
    b.cyl('bld_wood_paint', (XD, yfr - 0.025, zr + 0.36), (XD, yfr - 0.025, zr + 0.42), 0.015, segs=4, caps=(False, True))
    # roof colliders (two bands)
    b.col('wood', F, x0 - ov, x1 + ov, yfr, yb, zt, zt + (zr - zt) * 0.5)
    b.col('wood', F, XD - half * 0.5, XD + half * 0.5, yfr, yb, zt + (zr - zt) * 0.5, zr)


def exterior(b, sh):
    Ff, Fb, Fr = (sh['frames'][k] for k in ('front', 'back', 'right'))
    u = lambda x: x - X0  # noqa: E731  front wall u from the building x
    # dentil course under the corbelled cornice, front and back eaves (not behind the porch roof)
    zc = H - CORBEL[-1][1]
    gap = PORCH_W / 2 + 0.35
    dentils(b, Ff, 0.15, u(XD) - gap, zc - 0.065)
    dentils(b, Ff, u(XD) + gap, W - 0.15, zc - 0.065)
    dentils(b, Fb, 0.15, W - 0.15, zc - 0.065)
    porch(b)
    # plastered surround round the front door (opaska)
    du0, du1 = u(XD) - 0.6, u(XD) + 0.6
    b.ring(TRIM, Ff, du0 - 0.15, du1 + 0.15, 0.0, DOOR_H + 0.15, 0.15, -0.025, 0.0, outer=True, back=False, wb=1e-4, inner=False)
    # back door: surround and a concrete step
    bu0, bu1 = (X1 - XD) - 0.475, (X1 - XD) + 0.475
    b.ring(TRIM, Fb, bu0 - 0.14, bu1 + 0.14, 0.0, 2.1 + 0.14, 0.14, -0.025, 0.0, outer=True, back=False, wb=1e-4, inner=False)
    B.steps(b, Fb, bu0 - 0.25, bu1 + 0.25, -0.01, 2, rise=0.16, going=0.32, z_top=-0.03, mat='bld_concrete')
    # iron bars in the storeroom window (right wall, u from y0)
    ru0, ru1 = (-1.92 - Y0) - 0.3, (-1.92 - Y0) + 0.3
    for k in range(1, 4):
        uu = ru0 + (ru1 - ru0) * k / 4
        b.box('bld_iron', Fr, uu - 0.009, uu + 0.009, 0.05, 0.068, 1.25, 2.05, skip='-z+z')
    for zz in (1.5, 1.8):
        b.box('bld_iron', Fr, ru0, ru1, 0.05, 0.068, zz - 0.009, zz + 0.009, skip='-x+x')
    # house number on an enamel plate beside the door, under the porch roof
    # on the brick between the door surround (outer edge 0.75 from the axis) and the porch post (1.08)
    pu = u(XD) - 1.03
    b.box('bld_iron', Ff, pu, pu + 0.24, -0.012, 0.0, 1.72, 1.9, skip='+y')
    B.text(b, Ff, '27', pu + 0.12, 1.81, -0.014, 'bld_window_frame', size=0.12)


def damage_spec():
    """Battle damage of the _damaged variant (September 1939: artillery and a bombed village street): shell
    holes in the brick walls, the red tin roof torn open with the boarding and rafters showing, most glass
    gone, soot over the broken windows, rubble along the walls, and the back left corner (the bedroom)
    brought down by a hit. Front door, porch, hall, room 1, kitchen and storeroom stay enterable; the back
    door too (it is on the far side of the kitchen, outside the collapse)."""
    D = B.Damage('heavy', seed=6, collapse=False, holes=1.0, roof=1.6, glass=0.9, rubble=0, detail=0.85)
    # the collapsed corner is set here (not by shell()) so its rubble can be piled by collapse_heaps():
    # the kit's heap spreads 3 m out of the footprint, into the neighbouring house of a village row
    D.set_collapse(X0, Y1, 1.15, H + 0.4, 3.7, floor=0.0, inner=(IX0, IX1, IY0, IY1), out=(-0.7071, 0.7071), wall=BRICK, heap=False)
    return D


def collapse_heaps(b):
    """Rubble of the collapsed back left corner: the main heap inside on the bedroom floor (most of the
    roof and the gable fell in), and lower half heaps against the outside of the broken walls, kept close to
    the walls so the house keeps its footprint (village rows stand 0.6 m apart)."""
    rng = B._rng(61)
    B.heap(b, -3.55, 2.45, 1.55, 1.35, 0.85, rng, yaw=0.35, z0=0.005, skirt=-0.01, wall='bld_interior_plaster',
           chunks=34, timber=5, tiles=0, inside=True)
    B.heap(b, -4.6, 3.55, 0.75, 0.6, 0.55, rng, yaw=0.0, z0=0.005, skirt=-0.01, wall='bld_interior_plaster',
           chunks=8, timber=1, tiles=0, inside=True)
    B.heap(b, X0, 2.35, 1.5, 0.5, 0.5, rng, yaw=math.pi / 2, half=True, wall=BRICK, plaster=False, chunks=14, timber=1)
    B.heap(b, -3.4, Y1, 1.7, 0.75, 0.6, rng, yaw=0.0, half=True, wall=BRICK, plaster=False, chunks=16, timber=2)


def clip_colliders(b, bounds):
    """Keeps every collider inside the plan bounds (x0, x1, y0, y1) of the intact house, so the damaged
    variant has exactly the same footprint (the game takes it from the colliders) and can be swapped in."""
    x0, x1, y0, y1 = bounds
    out = []
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        if c.x - ex >= x0 - 1e-6 and c.x + ex <= x1 + 1e-6 and c.y - ey >= y0 - 1e-6 and c.y + ey <= y1 + 1e-6:
            out.append((surf, c, h, yaw))
            continue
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


def collider_bounds(b):
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        x0, x1, y0, y1 = min(x0, c.x - ex), max(x1, c.x + ex), min(y0, c.y - ey), max(y1, c.y + ey)
    return x0, x1, y0, y1


def build(damaged=False):
    global DM
    bounds = None
    if damaged:
        b0, _ = build(False)
        bx0, bx1, by0, by1 = collider_bounds(b0)
        hx, hy = max(-bx0, bx1), max(-by0, by1)      # the game's footprint is symmetric about the origin
        bounds = (-hx, hx, -hy, hy)
    DM = None
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=27)
    sp = spec()
    if damaged:
        sp['damage'] = damage_spec()
    sh = B.shell(b, sp)
    DM = sh.get('damage')
    if DM is not None:
        collapse_heaps(b)
    roof_colliders(b, sh['roof'])
    # close the ends of the ridge roll (the kit leaves it open at the verges)
    zr = sh['roof']['z_ridge']
    for (xx, sg) in ((X0 - 0.32 - 0.02, -1), (X1 + 0.32 + 0.02, 1)):
        if DM is None or not DM.roof_gone(xx - sg * 0.3, 0.0):
            roll_cap(b, 'bld_roof_tin', (xx, 0.0, zr - 0.02), (1, 0, 0), 0.13, 6, (sg, 0, 0))
    interior(b, sh)
    exterior(b, sh)
    if DM is not None:
        # the kit's loose roof pieces in the rubble heaps are clay tiles: this house has a sheet-metal roof
        for store in (b.polys, b.uvpolys):
            if 'bld_roof_tiles' in store:
                store.setdefault('bld_roof_tin', []).extend(store.pop('bld_roof_tiles'))
        clip_colliders(b, bounds)
    return b, sh


# ------------------------------------------------------------------------------------------------
# previews (own set: the kit's plus a lowered ground option to show the plinth and steps as on a slope)
# ------------------------------------------------------------------------------------------------
def previews(b, sh, outdir, only=None, ground=-0.02):
    import bpy
    os.makedirs(outdir, exist_ok=True)
    cam, sun = B.preview_setup()
    g = bpy.data.objects.get('ground')
    if g:
        g.location.z = ground + 0.02
    h = sh['roof']['z_ridge']
    w, d = W, D

    def S(name, *a, **k):
        if only and name not in only:
            return
        B.shot(cam, os.path.join(outdir, name + '.png'), *a, sun=sun, **k)

    zc = h * 0.45
    S('34_front_left', (-w * 1.15, -d * 1.6 - 6, h * 0.5 + 1.2), (0, -1, zc), lens=30)
    S('34_front_right', (w * 1.2, -d * 1.5 - 6, h * 0.45 + 1.0), (0, -1, zc), lens=30)
    S('34_back_right', (w * 1.2, d * 1.6 + 6, h * 0.6 + 1.5), (0, 0, zc), lens=30)
    S('34_back_left', (-w * 1.3, d * 1.4 + 6, h * 0.5 + 1), (0, 0, zc), lens=30)
    fit = lambda a: max(a * 1.15, h * 1.15 * 4 / 3)  # noqa: E731
    S('elev_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit(w + 0.8))
    S('elev_back', (0, 40, h / 2), (0, 0, h / 2), ortho=fit(w + 0.8))
    S('elev_left', (-40, -1, h / 2), (0, -1, h / 2), ortho=fit(d + 2.5))
    S('elev_right', (40, -1, h / 2), (0, -1, h / 2), ortho=fit(d + 2.5))
    S('eye_front', (XD - 7.0, Y0 - 11.0, 1.65), (XD - 1.0, Y0, 2.0), lens=28)
    S('closeup_porch', (XD + 2.2, Y0 - 4.6, 1.6), (XD, Y0 - 0.5, 1.7), lens=26)
    S('closeup_porch_gable', (XD + 0.8, Y0 - 4.4, 2.0), (XD, Y0 - 1.8, 2.45), lens=35)
    S('closeup_window', (-3.0, Y0 - 3.2, 1.7), (-3.0, Y0, 1.75), lens=35)
    S('closeup_eaves', (3.2, Y0 - 2.4, 2.4), (4.6, Y0, 3.1), lens=28)
    S('closeup_roof', (-2.5, Y0 - 5.0, 7.5), (-1.0, 0, 5.4), lens=30)
    S('closeup_gable', (X1 + 5.0, -2.5, 4.0), (X1, 0.0, 4.8), lens=30)
    S('closeup_back', (2.0, Y1 + 5.0, 1.8), (2.0, Y1, 1.6), lens=30)
    S('section_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit(w + 0.8), clip=40 - 0.5 + 0.3, sun_shadow=False)
    S('section_side', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit(d + 2.5), clip=40 + PXL - 0.5, sun_shadow=False)
    S('plan_0', (0, -1.0 - 0.001, 40), (0, -1.0, 0), ortho=max(w, d + 2) * 1.12, clip=40 - 1.9, sun_shadow=False, res=(1100, 1000))
    for (name, loc, target) in (
        ('hall', (XD + 0.9, Y0 + 0.6, 1.65), (XD - 0.4, 2.0, 1.0)),
        ('hall_b', (XD + 0.3, -0.5, 1.7), (-0.6, -3.4, 1.2)),
        ('room1', (PXL - 0.4, -0.5, 1.7), (-3.6, -2.9, 0.9)),
        ('room1b', (-4.4, -3.3, 1.7), (-1.8, -0.8, 1.0)),
        ('room2', (PXL - 0.4, 0.5, 1.7), (-3.4, 3.0, 0.8)),
        ('room2b', (-4.4, 3.3, 1.7), (-1.5, 0.6, 1.0)),
        ('kitchen', (-0.6, 3.3, 1.7), (3.8, 0.6, 1.0)),
        ('kitchen_b', (4.4, 3.3, 1.7), (0.0, 1.0, 1.0)),
        ('store', (2.2, -2.6, 1.7), (4.4, -0.6, 0.9)),
        ('porch_in', (XD - 0.3, Y0 - 1.6, 1.6), (XD + 1.0, Y0 - 0.2, 1.9)),
    ):
        S('int_' + name, loc, target, lens=16)
    if not only or 'colliders' in only or 'colliders_back' in only or 'colliders_plan' in only:
        cm = B.collider_meshes(b)
        hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(b.id + '_')]
        for o in hide:
            o.hide_render = True
        S('colliders', (-w * 1.1, -d * 1.6 - 6, h * 0.55 + 2), (0, 0, zc), lens=30)
        S('colliders_back', (w * 1.2, d * 1.6 + 6, h * 0.6 + 2), (0, 0, zc), lens=30)
        S('colliders_plan', (0, -1.0 - 0.001, 40), (0, -1.0, 0), ortho=max(w, d + 2) * 1.12, clip=40 - 1.9, sun_shadow=False, res=(1100, 1000))
        for o in hide:
            o.hide_render = False
        for o in cm:
            bpy.data.objects.remove(o)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    b, sh = build(damaged)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print(f'TRIS {sum(tris.values())}', {k: v for k, v in sorted(tris.items(), key=lambda kv: -kv[1])})
        print(f'COLLIDERS {len(b.colliders)} DOORS {len(b.doors)} COVER {len(b.covers)}')
    else:
        B.export(b, path=out_path, budget=16000 if damaged else 8000)
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        gz = float(argv[argv.index('--ground') + 1]) if '--ground' in argv else -0.02
        previews(b, sh, out, only=only, ground=gz)
