"""pl_barracks - Polish Army barracks block (koszary), as used by the garrisons of the 1920s-30s.

A long two-storey block of exposed red brick of the kind the Polish Army took over from the pre-1914
Russian and Prussian garrisons (Warsaw Citadel, Modlin, Grudziadz) and kept building into the 1930s:
40 x 12 m, a hipped roof of beaver-tail tiles with four chimney stacks, a stone plinth, corner lesenes,
a corbelled brick string course and main cornice, and regular rows of segmental-arched windows with brick
rowlock arches and white two-casement windows with a transom and an arched fanlight. In the middle of the
street front a shallow risalit holds the main entrance (double door, arched fanlight, stone steps, an iron
lamp bracket over the door and the unit's sign board "KOSZARY / 21 PULKU PIECHOTY").

Inside (both storeys): an entrance hall in the middle, the main staircase (two flights with a half landing,
concrete steps, iron railings) at the back of the hall, a wide corridor along the yard side and on each side
two rooms toward the street: platoon dormitories with two-tier iron bunks, lockers, rifle racks and tiled
stoves; on the ground floor the end rooms are the company office (east) and the NCOs' room (west).
Doors: main door (street), yard door (behind the hall) and a door at each end of the corridor.

    blender -b --factory-startup --python tools/blender/buildings/pl_barracks.py -- [--preview <dir>] [--only a,b] [--no-export]

Frame: origin at the ground-floor floor level in the middle of the main block, street front toward -Y.
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import building_lib as B  # noqa: E402
from building_lib import Frame, Opening, GLASS  # noqa: E402
from mathutils import Matrix  # noqa: E402

ID = 'pl_barracks'
BRICK, INNER = 'bld_brick_red', 'bld_interior_plaster'
FRAME = 'bld_window_frame'
STONE = 'bld_stone_plinth'

W, D, T = 40.0, 12.0, 0.52          # main block and outer wall thickness (two bricks plus plaster)
X0, X1, Y0, Y1 = -W / 2, W / 2, -D / 2, D / 2
IX0, IX1, IY0, IY1 = X0 + T, X1 - T, Y0 + T, Y1 - T
RIS, RP = 3.8, 0.15                 # risalit half width and projection
RT = T + RP                         # risalit wall thickness (inner face flush with the wings)
GF, FF, SLAB = 3.9, 3.7, 0.35       # storey heights, floor slab
L1, L2 = GF, GF + FF                # first floor level, wall top (attic floor)
C1, C2 = L1 - SLAB, L2 - SLAB       # ceilings
PL_TOP, PL_PR = 0.6, 0.05           # plinth top and projection
CORN_H, CORN_P = 0.42, 0.3          # main cornice height and projection
PITCH, OVER = 35.0, 0.6
ROOF_PROJ = RP + CORN_P + 0.01      # the roof underside clears the risalit cornice

CWY0, CWY1 = 1.3, 1.68              # corridor wall (0.38) - corridor 3.8 m wide along the yard side
CWC = (CWY0 + CWY1) / 2
HWX, HWT = 3.8, 0.38                # hall walls (x = +-3.8)
HWI = HWX - HWT / 2                 # hall inner face 3.61
TWX, TWT = 11.9, 0.25               # wall between the two rooms of a wing
DOOR_Y = -0.2                       # doors in the cross walls (on the building's long axis)

# window axes: risalit +-2.3, wings 6.5 / 10.1 / 13.7 / 17.3 (spacing 3.6 m)
WING = (6.5, 10.1, 13.7, 17.3)
WW = 1.3
G_ZB, G_ZC = 1.0, 3.2               # ground floor windows: sill and crown of the arch
F_ZB, F_ZC = L1 + 0.95, L1 + 2.95   # first floor
RISE = 0.2                          # segmental arch rise
FY, FD, FW = 0.12, 0.075, 0.062     # window frame depth from the outer face, frame thickness, member width

# stair island (two flights and a half landing) at the back of the hall
SX0, SX1 = -2.05, 2.05
SY0, SY1 = 2.38, IY1
FL_W, SPINE = 1.45, 0.2
RISERS, RISE_S, GOING = 10, 0.195, 0.29
LAND_X = 0.58                       # half landing from LAND_X to SX1


# ================================================================================================
# geometry helpers
# ================================================================================================
def arc(uc, zs, half, rise, n, extra=0.0):
    """Segmental arc over a span 2*half springing at zs with the given rise; points at radius R+extra."""
    R = (half * half + rise * rise) / (2 * rise)
    zc0 = zs + rise - R
    a = math.asin(half / R)
    pts = []
    for i in range(n + 1):
        th = -a + 2 * a * i / n
        pts.append((uc + (R + extra) * math.sin(th), zc0 + (R + extra) * math.cos(th)))
    return pts, R, zc0, a


def arch_head(b, F, u0, u1, zs, rise, t, fy=FY, fd=FD, fw=FW, out=BRICK, inn=INNER, frame=FRAME, n=4, band=0.25,
              proud=0.008, glass_z0=None, fan_bar=True):
    """Head of a segmental-arched opening cut as a rectangle u0..u1 up to the crown zs+rise: brick fills in the
    two top corners (outer face to the back of the frame), arched frame member, arched fanlight glass from
    glass_z0 up and a rowlock brick arch (bricks on edge) slightly proud of the facade."""
    half, uc = (u1 - u0) / 2, (u0 + u1) / 2
    zc = zs + rise
    P, R, zc0, a = arc(uc, zs, half, rise, n)
    yb = fy + fd
    m = n // 2
    for corner, pts in (((u0, zc), P[:m + 1]), ((u1, zc), P[m:])):
        for p, q in zip(pts, pts[1:]):
            b.fpoly(out, F, [(corner[0], 0.0, corner[1]), (p[0], 0.0, p[1]), (q[0], 0.0, q[1])], (0, -1, 0))
            b.fpoly(inn, F, [(corner[0], yb, corner[1]), (p[0], yb, p[1]), (q[0], yb, q[1])], (0, 1, 0))
    for p, q in zip(P, P[1:]):
        mu, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        b.fpoly(out, F, [(p[0], 0.0, p[1]), (q[0], 0.0, q[1]), (q[0], fy, q[1]), (p[0], fy, p[1])], (uc - mu, 0, zc0 - mz))
    # arched frame member
    Pi = arc(uc, zs, half, rise, n, extra=-fw)[0]
    for i in range(n):
        p, q, pi, qi = P[i], P[i + 1], Pi[i], Pi[i + 1]
        b.fpoly(frame, F, [(p[0], fy, p[1]), (q[0], fy, q[1]), (qi[0], fy, qi[1]), (pi[0], fy, pi[1])], (0, -1, 0))
        b.fpoly(frame, F, [(p[0], yb, p[1]), (q[0], yb, q[1]), (qi[0], yb, qi[1]), (pi[0], yb, pi[1])], (0, 1, 0))
        mu, mz = (pi[0] + qi[0]) / 2, (pi[1] + qi[1]) / 2
        b.fpoly(frame, F, [(pi[0], fy, pi[1]), (qi[0], fy, qi[1]), (qi[0], yb, qi[1]), (pi[0], yb, pi[1])], (uc - mu, 0, zc0 - mz))
    # fanlight glass under the arched member
    if glass_z0 is not None:
        ua, ub = u0 + fw, u1 - fw
        Rin = R - fw

        def zin(u):
            return zc0 + math.sqrt(max(0.0, Rin * Rin - (u - uc) ** 2))
        top = [(ub - (ub - ua) * i / n, zin(ub - (ub - ua) * i / n)) for i in range(n + 1)]
        gy = fy + 0.03
        b.fpoly(GLASS, F, [(ua, gy, glass_z0), (ub, gy, glass_z0)] + [(u, gy, z) for (u, z) in top], (0, -1, 0))
        if fan_bar:
            b.box(frame, F, uc - 0.02, uc + 0.02, fy + 0.01, fy + 0.05, glass_z0, zin(uc), skip='-z+z')
    # rowlock arch: a band of bricks on edge, its texture turned so the bricks stand radially
    Po = arc(uc, zs, half, rise, n, extra=band)[0]
    for i in range(n):
        p, q, po, qo = P[i], P[i + 1], Po[i], Po[i + 1]
        b.fpoly(out, F, [(p[0], -proud, p[1]), (q[0], -proud, q[1]), (qo[0], -proud, qo[1]), (po[0], -proud, po[1])], (0, -1, 0), uvrot=True)
        mu, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        b.fpoly(out, F, [(p[0], -proud, p[1]), (q[0], -proud, q[1]), (q[0], 0.0, q[1]), (p[0], 0.0, p[1])], (uc - mu, 0, zc0 - mz))
        mu, mz = (po[0] + qo[0]) / 2, (po[1] + qo[1]) / 2
        b.fpoly(out, F, [(po[0], -proud, po[1]), (qo[0], -proud, qo[1]), (qo[0], 0.0, qo[1]), (po[0], 0.0, po[1])], (mu - uc, 0, mz - zc0))
    for (p, po, sg) in ((P[0], Po[0], -1), (P[-1], Po[-1], 1)):
        b.fpoly(out, F, [(p[0], -proud, p[1]), (po[0], -proud, po[1]), (po[0], 0.0, po[1]), (p[0], 0.0, p[1])],
                (sg * math.cos(a), 0, -math.sin(a)))


def seg_window(b, F, uc, zb, zc, t, cover_z=None, w=WW, rise=RISE, fy=FY, fd=FD, fw=FW):
    """Barracks window in a segmental-arched opening (cut by the wall as u0..u1 x zb..zc): white frame,
    two casements with a glazing bar under a transom, arched fanlight, sheet-metal outer sill, wooden inner
    sill. COVER_ point inside at cover_z (floor level) if given."""
    u0, u1 = uc - w / 2, uc + w / 2
    zs = zc - rise
    ztr = zs - 0.4
    yb = fy + fd
    for (a0, a1, side) in ((u0, u0 + fw, 1), (u1 - fw, u1, -1)):
        b.fpoly(FRAME, F, [(a0, fy, zb), (a1, fy, zb), (a1, fy, zs), (a0, fy, zs)], (0, -1, 0))
        b.fpoly(FRAME, F, [(a0, yb, zb), (a1, yb, zb), (a1, yb, zs), (a0, yb, zs)], (0, 1, 0))
        xi = a1 if side > 0 else a0
        b.fpoly(FRAME, F, [(xi, fy, zb), (xi, yb, zb), (xi, yb, zs), (xi, fy, zs)], (side, 0, 0))
    b.box(FRAME, F, u0 + fw, u1 - fw, fy, yb, zb, zb + 0.08, skip='-x+x-z')
    b.box(FRAME, F, u0 + fw, u1 - fw, fy, yb, ztr - 0.035, ztr + 0.035, skip='-x+x')
    b.box(FRAME, F, uc - 0.035, uc + 0.035, fy, yb, zb + 0.08, ztr - 0.035, skip='-z+z')
    for (a0, a1) in ((u0 + fw, uc - 0.035), (uc + 0.035, u1 - fw)):
        c0, c1 = zb + 0.08, ztr - 0.035
        b.ring(FRAME, F, a0 + 0.003, a1 - 0.003, c0 + 0.003, c1 - 0.003, 0.05, fy - 0.015, fy + 0.02, back=False)
        gx0, gx1, gz0, gz1 = a0 + 0.053, a1 - 0.053, c0 + 0.053, c1 - 0.053
        zm = gz0 + (gz1 - gz0) * 0.5
        b.box(FRAME, F, gx0, gx1, fy - 0.01, fy + 0.012, zm - 0.014, zm + 0.014, skip='-x+x+y')
        b.fpoly(GLASS, F, [(gx0, fy + 0.005, gz0), (gx1, fy + 0.005, gz0), (gx1, fy + 0.005, gz1), (gx0, fy + 0.005, gz1)], (0, -1, 0))
    arch_head(b, F, u0, u1, zs, rise, t, fy, fd, fw, glass_z0=ztr + 0.035)
    # outer sill (painted sheet metal) with a drip, inner sill board
    sx0, sx1, yo = u0 - 0.04, u1 + 0.04, -0.075
    b.fpoly('bld_roof_tin', F, [(sx0, yo, zb - 0.04), (sx1, yo, zb - 0.04), (sx1, fy, zb), (sx0, fy, zb)], (0, -0.3, 1))
    b.fpoly('bld_roof_tin', F, [(sx0, yo, zb - 0.07), (sx1, yo, zb - 0.07), (sx1, yo, zb - 0.04), (sx0, yo, zb - 0.04)], (0, -1, 0))
    for sx, sg in ((sx0, -1), (sx1, 1)):
        b.fpoly('bld_roof_tin', F, [(sx, yo, zb - 0.07), (sx, 0.0, zb - 0.07), (sx, 0.0, zb - 0.02), (sx, fy, zb), (sx, yo, zb - 0.04)], (sg, 0, 0))
    b.box(FRAME, F, u0 - 0.05, u1 + 0.05, yb, t + 0.04, zb + 0.05, zb + 0.085, skip='-y-z')
    b.col('glass', F, u0, u1, fy, yb, zb, zc)
    if cover_z is not None:
        b.cover(F, uc, t + 0.85, cover_z)


def ext_door(b, F, uc, w, zc, t, leaves=2, leaf='bld_door', glazed=True, opens=(96, 90), rise=RISE, panels=(1, [1.0, 1.5])):
    """Exterior door in a segmental-arched opening (0..zc): library door with a rectangular transom light and
    the arched fanlight above. DOOR_ marker in the doorway."""
    u0, u1 = uc - w / 2, uc + w / 2
    zs = zc - rise
    B.door(b, F, u0, u1, 0.0, zs - 0.09, t, leaves=leaves, fan=0.42, glazed=glazed, panels=panels, opens=opens if leaves == 2 else None,
           open_deg=opens[0], leaf=leaf, marker=True, fy=FY - 0.02, fd=0.1)
    arch_head(b, F, u0, u1, zs, rise, t, FY - 0.02, 0.1, 0.07, glass_z0=zs)


def bunk(b, F, x, y, yaw=0.0, w=0.8, L=1.95, h=1.62):
    """Two-tier iron bunk (lozko pietrowe) with straw mattresses and pillows; head toward -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    p = 0.035
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = sx * (w / 2 - p / 2), sy * (L / 2 - p / 2)
            b.box('bld_iron', S, cx - p / 2, cx + p / 2, cy - p / 2, cy + p / 2, 0.0, h, skip='-z+z')
    for z in (0.36, 1.2):
        b.box('bld_iron', S, -w / 2 + p, w / 2 - p, -L / 2 + p, L / 2 - p, z - 0.05, z, skip='+z-z')
        b.box('bld_textile', S, -w / 2 + p + 0.01, w / 2 - p - 0.01, -L / 2 + p + 0.01, L / 2 - p - 0.01, z, z + 0.11, skip='-z')
        if z < 1.0:
            b.box('bld_textile', S, -w / 2 + 0.1, w / 2 - 0.1, -L / 2 + 0.07, -L / 2 + 0.42, z + 0.11, z + 0.2, skip='-z')
        else:   # upper tier: blanket folded at the foot
            b.box('bld_textile', S, -w / 2 + 0.06, w / 2 - 0.06, L / 2 - 0.5, L / 2 - 0.12, z + 0.11, z + 0.17, skip='-z-x+x')
    for sy in (-1, 1):
        yy = sy * (L / 2 - p / 2)
        b.box('bld_iron', S, -w / 2 + p, w / 2 - p, yy - 0.012, yy + 0.012, h - 0.06, h - 0.03, skip='-x+x')
    b.col('wood', S, -w / 2, w / 2, -L / 2, L / 2, 0.0, h)


def lockers(b, F, x0, x1, y, z0=0.0, d=0.45, h=1.85, n=None, yaw_in=1):
    """A bank of soldiers' wooden lockers (szafki) along a wall at line y (frame F), fronts toward +y*yaw_in."""
    n = n or max(1, int(round((x1 - x0) / 0.55)))
    ya, yb = (y, y + d) if yaw_in > 0 else (y - d, y)
    m = 'bld_wood_paint'
    b.box(m, F, x0, x1, ya, yb, z0 + 0.08, z0 + h, skip='-z' + ('-y' if yaw_in > 0 else '+y'))
    b.box(m, F, x0 + 0.02, x1 - 0.02, ya + 0.03, yb - 0.03, z0, z0 + 0.08, skip='-z')
    yf = yb if yaw_in > 0 else ya
    s = 1 if yaw_in > 0 else -1
    for i in range(n):
        a0 = x0 + (x1 - x0) * i / n + 0.025
        a1 = x0 + (x1 - x0) * (i + 1) / n - 0.025
        b.box(m, F, a0, a1, min(yf, yf + s * 0.015), max(yf, yf + s * 0.015), z0 + 0.13, z0 + h - 0.06, skip=('-y' if s > 0 else '+y'))
        yk = yf + s * 0.017
        b.fpoly('bld_iron', F, [(a1 - 0.07, yk, z0 + 1.0), (a1 - 0.04, yk, z0 + 1.0), (a1 - 0.04, yk, z0 + 1.1), (a1 - 0.07, yk, z0 + 1.1)], (0, s, 0))
    b.col('wood', F, x0, x1, ya, yb, z0, z0 + h)


def rifle_rack(b, F, x, y, yaw=0.0, w=1.6, n=6):
    """Wooden rifle rack (stojak na karabiny) against a wall with rifles standing in it (back toward -y)."""
    S = F.sub(x, y, 0, yaw)
    m = 'bld_door'
    b.box(m, S, -w / 2, w / 2, 0.0, 0.3, 0.0, 0.1, skip='-z')
    b.box(m, S, -w / 2, w / 2, 0.0, 0.12, 1.05, 1.13)
    for sx in (-1, 1):
        b.box(m, S, sx * w / 2 - 0.03, sx * w / 2 + 0.03, 0.0, 0.3, 0.0, 1.25, skip='-z')
    for i in range(n):
        xr = -w / 2 + 0.15 + (w - 0.3) * i / max(1, n - 1)
        rifle(b, S.p(xr, 0.2, 0.1), S.p(xr, 0.07, 1.25), S.dir(0, 1, 0))
    b.col('wood', S, -w / 2, w / 2, 0.0, 0.3, 0.0, 1.3)


def rifle(b, p0, p1, depth):
    """Mauser wz. 29 standing butt down from p0 to the muzzle at p1: butt (deep along `depth`, the rack's
    depth direction), full-length stock with the handguard and the steel barrel protruding at the top."""
    d = p1 - p0
    L = d.length
    ax = d / L
    yc = (depth - ax * depth.dot(ax)).normalized()
    rot = Matrix((yc.cross(ax), yc, ax)).transposed()

    def at(t):
        return p0 + ax * (L * t)
    for (t0, t1, sx, sy) in ((0.0, 0.26, 0.045, 0.12), (0.26, 0.86, 0.042, 0.06)):
        b.obox('bld_door', (at(t0) + at(t1)) / 2, (sx, sy, L * (t1 - t0)), rot)
    b.cyl('bld_iron', at(0.86), at(1.0), 0.0105, segs=3, caps=(False, False))


def washtrough(b, F, x, y, L, h=0.82):
    """Long washing trough on piers (concrete, iron water pipe on posts with taps on both sides)."""
    S = F.sub(x, y, 0, 0.0)
    c = 'bld_concrete'
    w = 0.55
    b.box(c, S, -L / 2, L / 2, -w / 2, w / 2, h - 0.2, h, skip='+z')
    # hollow: rim on top, inner walls facing in, floor of the trough
    xa, xb, ya, yb, e, zf = -L / 2, L / 2, -w / 2, w / 2, 0.05, h - 0.17
    for (a0, a1, b0, b1) in ((xa, xb, ya, ya + e), (xa, xb, yb - e, yb), (xa, xa + e, ya + e, yb - e), (xb - e, xb, ya + e, yb - e)):
        b.fpoly(c, S, [(a0, b0, h), (a1, b0, h), (a1, b1, h), (a0, b1, h)], (0, 0, 1))
    ix0, ix1, iy0, iy1 = xa + e, xb - e, ya + e, yb - e
    b.fpoly(c, S, [(ix0, iy0, zf), (ix1, iy0, zf), (ix1, iy1, zf), (ix0, iy1, zf)], (0, 0, 1))
    b.fpoly(c, S, [(ix0, iy0, zf), (ix1, iy0, zf), (ix1, iy0, h), (ix0, iy0, h)], (0, 1, 0))
    b.fpoly(c, S, [(ix0, iy1, zf), (ix1, iy1, zf), (ix1, iy1, h), (ix0, iy1, h)], (0, -1, 0))
    b.fpoly(c, S, [(ix0, iy0, zf), (ix0, iy1, zf), (ix0, iy1, h), (ix0, iy0, h)], (1, 0, 0))
    b.fpoly(c, S, [(ix1, iy0, zf), (ix1, iy1, zf), (ix1, iy1, h), (ix1, iy0, h)], (-1, 0, 0))
    for xp in (-L / 2 + 0.3, 0.0, L / 2 - 0.3):
        b.box('bld_brick_red', S, xp - 0.13, xp + 0.13, -0.13, 0.13, 0.0, h - 0.2, skip='-z+z')
    zp = h + 0.42
    b.cyl('bld_iron', S.p(-L / 2 + 0.1, 0, zp), S.p(L / 2 - 0.1, 0, zp), 0.022, segs=5)
    for xp in (-L / 2 + 0.1, L / 2 - 0.1):
        b.cyl('bld_iron', S.p(xp, 0, h), S.p(xp, 0, zp), 0.02, segs=5, caps=(False, False))
    k = 5
    for i in range(k):
        xt = -L / 2 + 0.5 + (L - 1.0) * i / (k - 1)
        b.box('bld_iron', S, xt - 0.012, xt + 0.012, -0.12, 0.12, zp - 0.07, zp - 0.04, skip='-x+x')
    b.col('concrete', S, -L / 2, L / 2, -w / 2, w / 2, 0.0, h)


def bench(b, F, x, y, w=1.4, yaw=0.0):
    """Library bench plus a collider kept just under 0.45 m, so a man steps onto it and the game's navigation
    grid (which ignores anything lower than 0.45 m) stays open around it."""
    B.bench(b, F, x, y, w=w, yaw=yaw)
    b.col('wood', F.sub(x, y, 0, yaw), -w / 2, w / 2, -0.17, 0.17, 0.0, 0.39)


def notice_board(b, F, x, z, y, w=1.0, h=0.7, yaw_in=1):
    """Framed board on a wall face at line y (frame F) facing +y*yaw_in."""
    s = yaw_in
    ya, yb = (y, y + 0.03 * s) if s > 0 else (y + 0.03 * s, y)
    b.box('bld_door', F, x - w / 2, x + w / 2, ya, yb, z - h / 2, z + h / 2, skip=('-y' if s > 0 else '+y'))
    yf = yb if s > 0 else ya
    for k in range(3):
        px = x - w / 2 + 0.12 + (w - 0.24) * (k + 0.5) / 3 - 0.1
        b.fpoly('bld_textile', F, [(px, yf + 0.002 * s, z - 0.2 + 0.03 * k), (px + 0.2, yf + 0.002 * s, z - 0.2 + 0.03 * k),
                                    (px + 0.2, yf + 0.002 * s, z + 0.12 + 0.02 * k), (px, yf + 0.002 * s, z + 0.12 + 0.02 * k)], (0, s, 0))


def double_door(b, Fw, uc, wd=1.4, hd=2.3, z0=0.0, t=0.38, open_deg=88.0, swing=1):
    """Two-leaf panelled interior door with casings on both faces, both leaves standing open toward +y*swing."""
    u0, u1 = uc - wd / 2, uc + wd / 2
    for yy, sg in ((0.0, -1), (t, 1)):
        y0, y1 = (yy - 0.02, yy) if sg < 0 else (yy, yy + 0.02)
        b.ring('bld_door', Fw, u0 - 0.08, u1 + 0.08, z0, z0 + hd + 0.08, 0.08, y0, y1, wb=1e-4, inner=False, outer=False,
               front=(sg < 0), back=(sg > 0))
        for xx, nx in ((u0 - 0.08, -1), (u1 + 0.08, 1)):
            b.fpoly('bld_door', Fw, [(xx, y0, z0), (xx, y1, z0), (xx, y1, z0 + hd + 0.08), (xx, y0, z0 + hd + 0.08)], (nx, 0, 0))
    lw = wd / 2 - 0.008
    a = math.radians(open_deg)
    yh = t if swing > 0 else 0.0
    l1 = (Fw.sub(u0 + 0.004, yh, 0, swing * a), (-0.04, 0.0) if swing > 0 else (0.0, 0.04))
    l2 = (Fw.sub(u1 - 0.004, yh, 0, math.pi - swing * a), (0.0, 0.04) if swing > 0 else (-0.04, 0.0))
    for LF, ys in (l1, l2):
        b.panel_grid('bld_door', LF, 0.0, lw, z0 + 0.01, z0 + hd - 0.01, ys[0], ys[1], 1, [1.0, 1.5], 0.1, 0.1, inset=0.01)


DADO, DADO_OFF = 0.9, 0.006          # oil-paint dado (lamperia) height above the floor, kept under the window sills


def dado_run(b, axis, line, a0, a1, inward, z0, gaps=()):
    """Oil-painted dado (dark green, chipped) on an interior wall face, with a thin dark line along its top.
    axis 'x': the face is the line y = `line` from x = a0 to a1, `inward` = +-1 along y (and vice versa for
    'y'). gaps: (c0, c1) ranges along the run that stay bare (doorways with their casings)."""
    a0, a1 = min(a0, a1), max(a0, a1)
    segs, u = [], a0
    for g0, g1 in sorted((min(g), max(g)) for g in gaps):
        if g1 <= a0 or g0 >= a1:
            continue
        if g0 > u + 0.03:
            segs.append((u, g0))
        u = max(u, g1)
    if a1 > u + 0.03:
        segs.append((u, a1))
    off = line + inward * DADO_OFF
    nrm = (0, inward, 0) if axis == 'x' else (inward, 0, 0)

    def P(c, z, o=off):
        return (c, o, z) if axis == 'x' else (o, c, z)
    zl = z0 + DADO - 0.025
    for (u0, u1) in segs:
        b.poly('bld_wood_paint', [P(u0, z0), P(u1, z0), P(u1, zl), P(u0, zl)], normal=nrm)
        o2 = off + inward * 0.002
        b.poly('bld_iron', [P(u0, zl, o2), P(u1, zl, o2), P(u1, z0 + DADO, o2), P(u0, z0 + DADO, o2)], normal=nrm)


def pendant_lamp(b, x, y, z_ceiling, drop=0.75):
    """Enamel pendant lamp (dark green outside, white inside) on a cord from the ceiling, with a bulb."""
    V = B.Vector
    top = V((x, y, z_ceiling - drop))
    b.cyl('bld_iron', V((x, y, z_ceiling)), top, 0.007, segs=3, caps=(False, False))
    n = 6
    rt = [top + V((math.cos(2 * math.pi * i / n) * 0.05, math.sin(2 * math.pi * i / n) * 0.05, 0)) for i in range(n)]
    rb = [top + V((math.cos(2 * math.pi * i / n) * 0.2, math.sin(2 * math.pi * i / n) * 0.2, -0.13)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        q = [rt[i], rt[j], rb[j], rb[i]]
        mid = (q[0] + q[1] + q[2] + q[3]) / 4
        nrm = mid - top
        nrm.z = 0.7
        b.poly('bld_iron', q, normal=nrm)
        b.poly(FRAME, list(reversed(q)), normal=-nrm)
    b.cyl('bld_textile', top + V((0, 0, -0.02)), top + V((0, 0, -0.1)), 0.035, segs=3, caps=(False, True))


# ================================================================================================
# the building
# ================================================================================================
class Barracks:
    def __init__(self, b):
        self.b = b
        self.door_normals = []   # (x, y, nx, ny) intended outward normal of each DOOR_ (checked at the end)

    # ---- walls, openings ---------------------------------------------------------------------
    def openings(self):
        """Openings per wall in its own u (from p0), as (kind, uc, w, zb, zc, extra)."""
        wing = [s * x for x in WING for s in (-1, 1)]
        # front wings: x from X0 to -RIS and RIS to X1 (u = x - X0 or x - RIS)
        fl, fr = [], []
        for x in wing:
            lst = fl if x < 0 else fr
            for (zb, zc, fl_) in ((G_ZB, G_ZC, 0), (F_ZB, F_ZC, 1)):
                lst.append(('window', x, WW, zb, zc, fl_))
        ris = [('door', 0.0, 1.7, 0.0, 3.0, 0)]
        for x in (-2.3, 2.3):
            ris.append(('window', x, WW, G_ZB, G_ZC, 0))
        for x in (-2.3, 0.0, 2.3):
            ris.append(('window', x, WW, F_ZB, F_ZC, 1))
        back = []
        for x in wing + [-2.9, 2.9]:
            back.append(('window', x, WW, F_ZB, F_ZC, 1))
            if abs(x) != 2.9:
                back.append(('window', x, WW, G_ZB, G_ZC, 0))
        for x in (-2.9, 2.9):    # two yard doors, one each side of the staircase
            back.append(('door', x, 1.25, 0.0, G_ZC - 0.25, 0))
        back.append(('stair', 0.0, WW, 2.35, 4.55, 0))
        side = [('window', -2.1, WW, G_ZB, G_ZC, 0), ('door', 3.58, 1.3, 0.0, G_ZC - 0.25, 0),
                ('window', -2.1, WW, F_ZB, F_ZC, 1), ('window', 3.58, WW, F_ZB, F_ZC, 1)]
        return fl, fr, ris, back, side

    def build_walls(self, R):
        b = self.b
        wall_top = R['wall_top']
        tp = math.tan(math.radians(PITCH))
        ris_top = wall_top - RP * tp
        fl, fr, ris, back, side = self.openings()

        def mk(lst, to_u):
            ops = []
            for (kind, c, w, zb, zc, lv) in lst:
                u = to_u(c)
                kw = dict(frame_y=FY - 0.02, sill_mat=STONE) if kind == 'door' else dict(frame_y=FY)
                ops.append(Opening(kind, u - w / 2, u + w / 2, zb, zc, **kw))
            return ops

        common = dict(out=BRICK, inn=INNER, out_from=PL_TOP, in_from=0.0, col='brick')
        # front wings and risalit
        Ffl = B.wall(b, (X0, Y0), (-RIS, Y0), T, -0.6, wall_top, mk(fl, lambda c: c - X0), caps=(False, False), **common)
        Ffr = B.wall(b, (RIS, Y0), (X1, Y0), T, -0.6, wall_top, mk(fr, lambda c: c - RIS), caps=(False, False), **common)
        Fr = B.wall(b, (-RIS, Y0 - RP), (RIS, Y0 - RP), RT, -0.6, ris_top, mk(ris, lambda c: c + RIS), caps=(False, False), **common)
        # the risalit's returns (outer faces between the wing face and the risalit face), top following the soffit
        for sx in (-1, 1):
            x = sx * RIS
            pts = [(x, Y0 - RP, -0.6), (x, Y0, -0.6), (x, Y0, wall_top), (x, Y0 - RP, ris_top)]
            b.poly(BRICK, pts, normal=(sx, 0, 0))
        Fb = B.wall(b, (X1, Y1), (X0, Y1), T, -0.6, wall_top, mk(back, lambda c: X1 - c), caps=(False, False), **common)
        Fsr = B.wall(b, (X1, Y0), (X1, Y1), T, -0.6, wall_top, mk(side, lambda c: c - Y0), caps=(False, False), **common)
        Fsl = B.wall(b, (X0, Y1), (X0, Y0), T, -0.6, wall_top, mk(side, lambda c: Y1 - c), caps=(False, False), **common)
        self.frames = dict(fl=Ffl, fr=Ffr, ris=Fr, back=Fb, sr=Fsr, sl=Fsl)
        # fittings
        for (lst, F, to_u, t) in ((fl, Ffl, lambda c: c - X0, T), (fr, Ffr, lambda c: c - RIS, T), (ris, Fr, lambda c: c + RIS, RT),
                                  (back, Fb, lambda c: X1 - c, T), (side, Fsr, lambda c: c - Y0, T), (side, Fsl, lambda c: Y1 - c, T)):
            for (kind, c, w, zb, zc, lv) in lst:
                u = to_u(c)
                if kind == 'window':
                    seg_window(b, F, u, zb, zc, t, cover_z=(0.0 if lv == 0 else None))
                elif kind == 'stair':
                    seg_window(b, F, u, zb, zc, t)
                elif kind == 'door':
                    main = F is Fr
                    ext_door(b, F, u, w, zc, t, leaves=2 if main else 1, leaf='bld_door' if main else 'bld_wood_paint',
                             glazed=main, opens=(96, 90) if main else (100,), panels=(1, [1.0, 1.5]) if main else (2, [1.0, 1.3]))
                    p = F.p(u, t / 2, 0)
                    n = F.dir(0, -1, 0)
                    self.door_normals.append((p.x, p.y, n.x, n.y))
        return wall_top, ris_top

    # ---- exterior dressings ----------------------------------------------------------------------
    def outline(self):
        return [(X0, Y0), (-RIS, Y0), (-RIS, Y0 - RP), (RIS, Y0 - RP), (RIS, Y0), (X1, Y0), (X1, Y1), (X0, Y1)]

    def dressings(self, wall_top, ris_top):
        b = self.b
        path = self.outline()
        # stone plinth (granite ashlar), broken at the doors (the steps cover the wall there)
        prof = [(0.0, 0.0), (PL_PR, 0.0), (PL_PR, 1.2 - 0.05), (PL_PR - 0.04, 1.2), (0.0, 1.2)]
        dw = {'front': 0.85, 'back': (2.9 - 0.625, 2.9 + 0.625), 'side': (3.58 - 0.65, 3.58 + 0.65)}
        runs = [
            [(0.85, Y0 - RP), (RIS, Y0 - RP), (RIS, Y0), (X1, Y0), (X1, dw['side'][0])],
            [(X1, dw['side'][1]), (X1, Y1), (dw['back'][1], Y1)],
            [(dw['back'][0], Y1), (-dw['back'][0], Y1)],
            [(-dw['back'][1], Y1), (X0, Y1), (X0, dw['side'][1])],
            [(X0, dw['side'][0]), (X0, Y0), (-RIS, Y0), (-RIS, Y0 - RP), (-0.85, Y0 - RP)],
        ]
        for r in runs:
            B.sweep(b, STONE, r, -0.6, prof)
        # corbelled brick string course at the first floor and the main cornice
        string = [(0.0, 0.0), (0.04, 0.0), (0.04, 0.077), (0.085, 0.077), (0.085, 0.16), (0.06, 0.2), (0.0, 0.2)]
        spath = [(-0.8, Y1), (X0, Y1), (X0, Y0), (-RIS, Y0), (-RIS, Y0 - RP), (RIS, Y0 - RP), (RIS, Y0), (X1, Y0), (X1, Y1), (0.8, Y1)]
        B.sweep(b, BRICK, spath, L1 - 0.2, string)
        c = CORN_P
        corn = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.077), (0.11, 0.077), (0.11, 0.154), (0.17, 0.154), (0.17, 0.231),
                (0.24, 0.231), (0.24, 0.32), (c, 0.32), (c, CORN_H - 0.03), (c - 0.03, CORN_H), (0.0, CORN_H)]
        B.sweep(b, BRICK, path, L2 - CORN_H, corn, closed=True)
        # frieze of dark (clinker) brick under the cornice and the string course, a few mm proud
        B.sweep(b, 'bld_brick_dark', path, L2 - CORN_H - 0.077, [(0.0, 0.0), (0.012, 0.0), (0.012, 0.077), (0.0, 0.077)], closed=True)
        B.sweep(b, 'bld_brick_dark', spath, L1 - 0.2 - 0.154, [(0.0, 0.0), (0.012, 0.0), (0.012, 0.154), (0.0, 0.154)])
        # lesenes: corners of the block and of the risalit (brick strips 6 cm proud)
        lp, lw = 0.06, 0.64
        z0, z1 = PL_TOP, L2 - CORN_H
        for (cx, sx) in ((X0, 1), (X1, -1)):
            for (cy, sy) in ((Y0, 1), (Y1, -1)):
                xa, xb = sorted((cx - sx * lp, cx + sx * lw))
                ya, yb = sorted((cy, cy - sy * lp))
                b.box(BRICK, b.F, xa, xb, ya, yb, z0, z1, skip='-z+z' + ('+y' if sy > 0 else '-y'))
                xa, xb = sorted((cx, cx - sx * lp))
                ya, yb = sorted((cy, cy + sy * lw))
                b.box(BRICK, b.F, xa, xb, ya, yb, z0, z1, skip='-z+z' + ('+x' if sx > 0 else '-x') + ('-y' if sy > 0 else '+y'))
        for sx in (-1, 1):
            x = sx * RIS
            xa, xb = sorted((x + sx * lp, x - sx * (lw - 0.1)))
            b.box(BRICK, b.F, xa, xb, Y0 - RP - lp, Y0 - RP, z0, z1, skip='-z+z+y')
            xa, xb = sorted((x, x + sx * lp))
            b.box(BRICK, b.F, xa, xb, Y0 - RP, Y0, z0, z1, skip='-z+z' + ('-x' if sx > 0 else '+x'))
        # lesenes in the middle of each wing (on the line of the cross walls), front and back
        for x in (-TWX, TWX):
            b.box(BRICK, b.F, x - 0.32, x + 0.32, Y0 - lp, Y0, z0, z1, skip='-z+z+y')
            b.box(BRICK, b.F, x - 0.32, x + 0.32, Y1, Y1 + lp, z0, z1, skip='-z+z-y')
        # entrance steps (granite), each reaching 0.6 m down so they never float on sloping ground
        Fr, Fb, Fsr, Fsl = self.frames['ris'], self.frames['back'], self.frames['sr'], self.frames['sl']
        B.steps(b, Fr, RIS - 1.45, RIS + 1.45, 0.0, 3, rise=0.16, going=0.34, z_top=-0.02)
        for xd in (-2.9, 2.9):
            B.steps(b, Fb, (X1 - xd) - 0.95, (X1 - xd) + 0.95, 0.0, 2, rise=0.16, going=0.32, z_top=-0.02)
        for F, u in ((Fsr, 3.58 - Y0), (Fsl, Y1 - 3.58)):
            B.steps(b, F, u - 0.95, u + 0.95, 0.0, 2, rise=0.16, going=0.32, z_top=-0.02)
        self.entrance(Fr)

    def entrance(self, Fr):
        """Main door dressings: unit sign board over the door, lamp on an iron bracket, house number."""
        b = self.b
        uc = RIS
        # sign board (black, white letters) above the string course, under the first-floor window
        zb0, zb1 = 3.99, 4.71
        bw = 3.2
        b.box('bld_iron', Fr, uc - bw / 2, uc + bw / 2, -0.04, 0.0, zb0, zb1, skip='+y')
        b.box(FRAME, Fr, uc - bw / 2 - 0.03, uc + bw / 2 + 0.03, -0.05, 0.0, zb0 - 0.03, zb0, skip='+y')
        b.box(FRAME, Fr, uc - bw / 2 - 0.03, uc + bw / 2 + 0.03, -0.05, 0.0, zb1, zb1 + 0.03, skip='+y')
        B.text(b, Fr, 'KOSZARY', uc, zb0 + 0.5, -0.042, FRAME, size=0.27)
        B.text(b, Fr, '21 PUŁKU PIECHOTY', uc, zb0 + 0.18, -0.042, FRAME, size=0.19)
        # lamp over the door: wall plate, iron arm, enamel shade (dark outside, white inside) and bulb
        zl = 3.46
        b.box('bld_iron', Fr, uc - 0.07, uc + 0.07, -0.02, 0.0, zl - 0.14, zl + 0.16, skip='+y')
        p0 = Fr.p(uc, -0.02, zl + 0.04)
        p1 = Fr.p(uc, -0.42, zl + 0.1)
        p2 = Fr.p(uc, -0.6, zl - 0.02)
        b.cyl('bld_iron', p0, p1, 0.016, segs=5, caps=(False, False))
        b.cyl('bld_iron', p1, p2, 0.016, segs=5, caps=(False, True))
        top = Fr.p(uc, -0.6, zl - 0.03)
        n = 8
        ring_top = [top + B.Vector((math.cos(2 * math.pi * i / n) * 0.05, math.sin(2 * math.pi * i / n) * 0.05, 0)) for i in range(n)]
        ring_bot = [top + B.Vector((math.cos(2 * math.pi * i / n) * 0.19, math.sin(2 * math.pi * i / n) * 0.19, -0.12)) for i in range(n)]
        for i in range(n):
            j = (i + 1) % n
            q = [ring_top[i], ring_top[j], ring_bot[j], ring_bot[i]]
            mid = (q[0] + q[1] + q[2] + q[3]) / 4
            nrm = mid - top
            nrm.z = 0.6
            b.poly('bld_iron', q, normal=nrm)
            b.poly(FRAME, list(reversed(q)), normal=-nrm)
        b.poly('bld_iron', ring_top, normal=(0, 0, 1))
        b.cyl('bld_textile', top + B.Vector((0, 0, -0.02)), top + B.Vector((0, 0, -0.12)), 0.042, segs=6)
        # enamel number plate beside the door (blue in reality; dark iron plate with white figures here)
        b.box('bld_iron', Fr, uc + 1.2, uc + 1.55, -0.012, 0.0, 2.05, 2.3, skip='+y')
        B.text(b, Fr, '5', uc + 1.375, 2.175, -0.013, FRAME, size=0.17)

    # ---- inside --------------------------------------------------------------------------------
    def floors(self):
        b = self.b
        hall = (-HWI, HWI, IY0, IY1)
        corr0 = (IX0, -HWI, CWY1, IY1)
        corr1 = (HWI, IX1, CWY1, IY1)
        B.slab(b, IX0, IX1, IY0, IY1, 0.0, 0.6, top='bld_floor_boards', regions=[(hall, 'bld_concrete'), (corr0, 'bld_concrete'), (corr1, 'bld_concrete')],
               bottom=None, col='concrete')
        B.slab(b, IX0, IX1, IY0, IY1, L1, SLAB, holes=[(SX0, SX1, SY0, SY1)], top='bld_floor_boards',
               regions=[(hall, 'bld_concrete'), (corr0, 'bld_concrete'), (corr1, 'bld_concrete')], bottom=INNER, edge=INNER)
        B.slab(b, IX0, IX1, IY0, IY1, L2, SLAB, top='bld_wood_planks', bottom=INNER, col='wood')

    def partitions(self):
        b = self.b
        for (z0, z1, fl) in ((0.0, C1, 0), (L1, C2, 1)):
            for sx in (-1, 1):
                # corridor wall (bearing, 0.38) from the hall to the end wall, with a door into each room
                xa, xb = (HWI, IX1) if sx > 0 else (-IX1, -HWI)
                doors = []
                for xd, wd in ((sx * 8.3, 1.0), (sx * 15.0, 1.0)):
                    doors.append((xd - xa if sx > 0 else xb - xd, wd, 2.15))
                if sx > 0:
                    pw = B.partition(b, xa, CWC, xb, CWC, z0, z1, t=0.38, doors=[(d[0], d[1], d[2]) for d in doors])
                else:
                    pw = B.partition(b, xb, CWC, xa, CWC, z0, z1, t=0.38, doors=[(d[0], d[1], d[2]) for d in doors])
                for (uc, wd, hd) in doors:
                    B.interior_door(b, pw, uc, wd, hd, z0=z0, t=0.38, open_deg=85, swing=-sx, hinge='left')
                # end cap of the corridor wall facing the hall
                b.poly(INNER, [(sx * HWI, CWY0, z0), (sx * HWI, CWY1, z0), (sx * HWI, CWY1, z1), (sx * HWI, CWY0, z1)], normal=(-sx, 0, 0))
                # hall wall with a double door into the first room
                if sx > 0:
                    ph = B.partition(b, HWX, IY0, HWX, CWY0, z0, z1, t=HWT, doors=[(DOOR_Y - IY0, 1.4, 2.3)])
                else:
                    ph = B.partition(b, -HWX, CWY0, -HWX, IY0, z0, z1, t=HWT, doors=[(CWY0 - DOOR_Y, 1.4, 2.3)])
                double_door(b, ph, (DOOR_Y - IY0) if sx > 0 else (CWY0 - DOOR_Y), z0=z0, t=HWT, swing=-1)
                # wall between the two rooms of the wing, door on the long axis
                if sx > 0:
                    pt = B.partition(b, TWX, IY0, TWX, CWY0, z0, z1, t=TWT, doors=[(DOOR_Y - IY0, 1.0, 2.15)])
                    B.interior_door(b, pt, DOOR_Y - IY0, 1.0, 2.15, z0=z0, t=TWT, open_deg=88, swing=1, hinge='right')
                else:
                    pt = B.partition(b, -TWX, CWY0, -TWX, IY0, z0, z1, t=TWT, doors=[(CWY0 - DOOR_Y, 1.0, 2.15)])
                    B.interior_door(b, pt, CWY0 - DOOR_Y, 1.0, 2.15, z0=z0, t=TWT, open_deg=88, swing=1, hinge='left')
                if fl == 0:
                    # DOOR_ markers in the cross-wall doorways (the game keeps the navigation grid open through them)
                    for xm in (sx * HWX, sx * TWX):
                        b.door_marker(b.F, xm, DOOR_Y, 0.0)
                        self.door_normals.append((xm, DOOR_Y, float(sx), 0.0))

    def stair(self):
        """Two flights of 10 risers (0.195 m) with a half landing, side by side across the back of the hall,
        a spine wall between them; the space under the upper flight and the landing is closed."""
        b = self.b
        tread, side, rail = 'bld_concrete', INNER, 'bld_iron'
        y_f1 = SY1 - FL_W                # flight 1 along the back wall, rising toward +x
        y_sp = y_f1 - SPINE              # spine wall
        F1 = Frame((SX0, SY1, 0.0), -math.pi / 2)
        B.stairs(b, F1, 0.0, FL_W, 0.0, RISERS, RISE_S, GOING, 0.0, tread=tread, side=side, rail=rail, open_side=None, col='concrete')
        zl = RISERS * RISE_S
        F2 = Frame((LAND_X, SY0, 0.0), math.pi / 2)
        B.stairs(b, F2, 0.0, FL_W, 0.0, RISERS, RISE_S, GOING, zl, tread=tread, side=side, rail=rail, open_side='-x', col='concrete')
        # half landing
        land0 = SX0 + (RISERS - 1) * GOING
        b.box(tread, b.F, land0, SX1, SY0, SY1, zl - 0.2, zl, skip='-z-y+y-x')
        b.col('concrete', b.F, land0, SX1, SY0, SY1, 0.0, zl)
        # the library leaves the tread ends on a '-x' open side open: close them
        for k in range(1, RISERS):
            xa_, xb_ = LAND_X - k * GOING, LAND_X - (k - 1) * GOING + 0.025
            zt_ = zl + k * RISE_S
            b.poly(tread, [(xb_, SY0, zt_ - 0.035), (xa_, SY0, zt_ - 0.035), (xa_, SY0, zt_), (xb_, SY0, zt_)], normal=(0, -1, 0))
        # closed space under flight 2 and the landing: plaster faces toward the hall and the corridor
        b.poly(side, [(SX0, SY0, 0.0), (SX1, SY0, 0.0), (SX1, SY0, zl), (SX0, SY0, zl)], normal=(0, -1, 0))
        b.poly(side, [(SX1, SY0, 0.0), (SX1, SY1, 0.0), (SX1, SY1, zl - 0.2), (SX1, SY0, zl - 0.2)], normal=(1, 0, 0))
        top2 = zl + (RISERS - 1) * RISE_S
        b.poly(side, [(SX0, SY0, 0.0), (SX0, y_sp, 0.0), (SX0, y_sp, C1), (SX0, SY0, C1)], normal=(-1, 0, 0))
        b.col('brick', b.F, SX0, LAND_X, SY0, y_sp, 0.0, zl)
        # spine wall: top 0.95 m above the pitch line of the upper flight
        za, zb_ = zl + 0.95 + RISE_S, top2 + 0.95 + RISE_S
        zb_ = max(zb_, L1 + 0.95)
        for (yy, ny, zlo) in ((y_sp, -1, zl), (y_f1, 1, 0.0)):
            b.poly(side, [(LAND_X, yy, zlo), (LAND_X, yy, za), (SX0, yy, zb_), (SX0, yy, zlo)], normal=(0, ny, 0))
        b.poly(side, [(LAND_X, y_sp, za), (LAND_X, y_f1, za), (SX0, y_f1, zb_), (SX0, y_sp, zb_)], normal=(0, 0, 1))
        b.poly(side, [(LAND_X, y_sp, zl), (LAND_X, y_f1, zl), (LAND_X, y_f1, za), (LAND_X, y_sp, za)], normal=(1, 0, 0))
        b.poly(side, [(SX0, y_sp, 0.0), (SX0, y_f1, 0.0), (SX0, y_f1, zb_), (SX0, y_sp, zb_)], normal=(-1, 0, 0))
        nseg = 4
        for k in range(nseg):
            xa = LAND_X + (SX0 - LAND_X) * k / nseg
            xb = LAND_X + (SX0 - LAND_X) * (k + 1) / nseg
            zt = za + (zb_ - za) * (k + 1) / nseg
            b.col('brick', b.F, min(xa, xb), max(xa, xb), y_sp, y_f1, 0.0, zt)
        # railings: half landing, and round the stairwell on the first floor
        B.balustrade(b, b.F, [(LAND_X + 0.04, SY0 + 0.04), (SX1 - 0.04, SY0 + 0.04), (SX1 - 0.04, SY1 - 0.06)], zl, rail=rail, spacing=0.24)
        B.balustrade(b, b.F, [(SX0 - 0.04, y_f1), (SX0 - 0.04, SY1 - 0.06)], L1, rail=rail, spacing=0.24)
        B.balustrade(b, b.F, [(SX0 + 0.05, SY0 - 0.04), (SX1 + 0.04, SY0 - 0.04), (SX1 + 0.04, SY1 - 0.06)], L1, rail=rail, spacing=0.24)

    def furniture(self):
        b = self.b
        for fl, z in ((0, 0.0), (1, L1)):
            Fz = Frame((0, 0, z))
            for sx in (-1, 1):
                self.dorm(Fz, sx, HWX + HWT / 2, TWX - TWT / 2, fl, 'A')
                kind = ('office' if sx > 0 else 'nco') if fl == 0 else ('wash' if sx > 0 else 'B')
                self.dorm(Fz, sx, TWX + TWT / 2, IX1, fl, kind)
            # hall: duty NCO's table by the east wall, bench by the west wall, notice board on the stair
            if fl == 0:
                B.table(b, Fz, 3.0, -2.0, w=1.1, d=0.65, yaw=math.pi / 2)
                B.chair(b, Fz, 2.4, -2.0, yaw=-math.pi / 2)
                bench(b, Fz, -3.4, -2.4, w=1.6, yaw=math.pi / 2)
                notice_board(b, Fz, -0.8, 1.45, SY0, w=1.2, h=0.8, yaw_in=-1)
            else:
                bench(b, Fz, 3.4, -2.4, w=1.6, yaw=math.pi / 2)
                bench(b, Fz, -3.4, -2.4, w=1.6, yaw=math.pi / 2)
            # corridor: rifle racks and benches along the corridor wall
            for sx in (-1, 1):
                bench(b, Fz, sx * 11.9, CWY1 + 0.25, w=1.6)

    def finishes(self):
        """Oil-paint dado on the walls of every room, the hall and the corridors, and enamel pendant lamps."""
        b = self.b
        HF, TA, TB = HWX + HWT / 2, TWX - TWT / 2, TWX + TWT / 2
        dd, sd = 0.78, 0.58                        # half widths of the double and single doorways with casings
        for fl, z in ((0, 0.0), (1, L1)):
            for s in (-1, 1):
                # dormitory / office next to the hall, and the end room
                for (xa, xb, door_c, w_in, w_out) in ((HF, TA, 8.3, HF, TA), (TB, IX1, 15.0, TB, IX1)):
                    dado_run(b, 'x', IY0, s * xa, s * xb, 1, z)
                    dado_run(b, 'x', CWY0, s * xa, s * xb, -1, z, [(s * (door_c - sd), s * (door_c + sd))])
                    gap = dd if w_in == HF else sd
                    dado_run(b, 'y', s * w_in, IY0, CWY0, s, z, [(DOOR_Y - gap, DOOR_Y + gap)])
                    dado_run(b, 'y', s * w_out, IY0, CWY0, -s, z, [] if w_out == IX1 else [(DOOR_Y - sd, DOOR_Y + sd)])
                # corridor: corridor wall, yard wall (from the stair island on), end wall, end cap at the hall
                dado_run(b, 'x', CWY1, s * HWI, s * IX1, 1, z, [(s * (8.3 - sd), s * (8.3 + sd)), (s * (15.0 - sd), s * (15.0 + sd))])
                yard = [(s * (2.9 - 0.7), s * (2.9 + 0.7))] if fl == 0 else []
                dado_run(b, 'x', IY1, s * SX1, s * IX1, -1, z, yard)
                dado_run(b, 'y', s * IX1, CWY1, IY1, -s, z, [(3.58 - 0.72, 3.58 + 0.72)] if fl == 0 else [])
                dado_run(b, 'y', s * HWI, CWY0, CWY1, -s, z)
                # hall side walls
                dado_run(b, 'y', s * HWI, IY0, CWY0, -s, z, [(DOOR_Y - dd, DOOR_Y + dd)])
            # hall front wall (main door on the ground floor); the stair island's faces on the ground floor
            dado_run(b, 'x', IY0, -HWI, HWI, 1, z, [(-0.92, 0.92)] if fl == 0 else [])
            if fl == 0:
                dado_run(b, 'x', SY0, SX0, SX1, -1, z)
                dado_run(b, 'y', SX1, SY0, IY1, 1, z)
                dado_run(b, 'y', SX0, SY0, SY1 - FL_W - SPINE, -1, z)
            # pendant lamps: two per room, two along each corridor, one in the hall
            zc = (C1 if fl == 0 else C2)
            for s in (-1, 1):
                for xl in (6.0, 9.8, 14.1, 17.6):
                    pendant_lamp(b, s * xl, -2.3, zc)
                for xl in (8.3, 15.0):
                    pendant_lamp(b, s * xl, (CWY1 + IY1) / 2, zc, drop=0.6)
            pendant_lamp(b, 0.0, -2.4, zc)

    def dorm(self, F, sx, xa, xb, fl, kind):
        """Furnishes the room between |x| = xa and xb (wing sx) of the floor at F."""
        b = self.b
        X = lambda v: sx * v  # noqa: E731
        y_front, y_back = IY0, CWY0

        def wall_frame(x, inward):
            """Frame on the cross wall face at |x|: local +y points into the room (toward +x*sx*inward)."""
            return F.sub(X(x), 0.0, 0.0, (-math.pi / 2) if sx * inward > 0 else (math.pi / 2))

        def along(Fw, y0, y1):
            """Local x range on a wall_frame for building y0..y1."""
            ux = Fw.ux.y
            return tuple(sorted((y0 / ux, y1 / ux)))

        if kind in ('A', 'B'):
            # bunks with their heads to the front wall in the piers between the windows
            wins = [w for w in WING if xa < w < xb]
            edges = [xa] + [e for w in wins for e in (w - WW / 2, w + WW / 2)] + [xb]
            for a0, a1 in zip(edges[::2], edges[1::2]):
                a0, a1 = a0 + 0.08, a1 - 0.08
                k = int((a1 - a0 + 0.05) / 0.85)
                if fl == 0:
                    # ground floor: the window side stays free (firing positions the AI must be able to reach
                    # on the game's 2 m navigation grid); bunks stand along the corridor wall only
                    k = 0
                for i in range(k):
                    xc = a0 + (a1 - a0) * (i + 0.5) / k
                    bunk(b, F, X(xc), y_front + 1.0, yaw=0.0)
            # bunks with their heads to the corridor wall, clear of the doors and the stove
            door_x = 8.3 if kind == 'A' else 15.0
            x = xa + (1.25 if kind == 'A' else 0.85)
            if fl == 0:
                # ground floor: bunks along the corridor wall (side to the wall), the room's middle stays free
                for (x0_, x1_) in ((xa + 1.3, door_x - 0.62), (door_x + 0.62, xb - 0.85)):
                    if x1_ - x0_ > 1.97:
                        bunk(b, F, X((x0_ + x1_) / 2), y_back - 0.43, yaw=math.pi / 2)
                x = xb
            while x + 0.8 < xb - 0.85:
                if not (door_x - 1.05 < x + 0.4 < door_x + 1.05):
                    bunk(b, F, X(x + 0.4), y_back - 1.0, yaw=math.pi)
                    x += 0.86
                else:
                    x = door_x + 0.65
            # tiled stove in the back corner by the cross wall (flue in the chimney stack at the wall junction)
            xs = xb - 0.42 if kind == 'A' else xa + 0.42
            B.tiled_stove(b, F, X(xs), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)
            if kind == 'A':
                # lockers along the hall wall (fronts toward the room) and a rifle rack on the cross wall
                Fl = wall_frame(xa, 1)
                lockers(b, Fl, *along(Fl, -3.4, -1.15), 0.0)
                if fl == 0:
                    rifle_rack(b, Fl, sum(along(Fl, -4.5, -4.5)) / 2, 0.0, w=1.4)
                else:
                    Fr_ = wall_frame(xb, -1)
                    rifle_rack(b, Fr_, sum(along(Fr_, -2.3, -2.3)) / 2, 0.0, w=1.5)
            else:
                Fl = wall_frame(xb, -1)
                lockers(b, Fl, *along(Fl, -3.3, -1.0), 0.0)
            if fl == 1:
                xm = (xa + xb) / 2 + (0.0 if kind == 'A' else -0.3)
                B.table(b, F, X(xm), -2.1, w=2.0, d=0.75)
                bench(b, F, X(xm), -2.75, w=1.8)
                bench(b, F, X(xm), -1.45, w=1.8)
        elif kind == 'office':
            # company office (kancelaria kompanii): desks, chairs, cupboards
            B.table(b, F, X(13.45), 0.88, w=1.2, d=0.7)
            B.chair(b, F, X(13.45), 0.3, yaw=0.0)
            B.table(b, F, X(19.05), 0.1, w=1.2, d=0.7, yaw=math.pi / 2)
            B.chair(b, F, X(18.45), 0.1, yaw=-sx * math.pi / 2)
            B.wardrobe(b, F, X(16.6), y_back - 0.26, yaw=0.0, w=1.2, d=0.5, h=2.0)
            B.wardrobe(b, F, X(17.9), y_back - 0.26, yaw=0.0, w=1.2, d=0.5, h=2.0)
            B.tiled_stove(b, F, X(xa + 0.42), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)
        elif kind == 'wash':
            # washroom (umywalnia): two long zinc-lined troughs on brick piers with a water pipe and taps
            for yc in (-3.2, -1.2):
                washtrough(b, F, X((xa + xb) / 2), yc, 5.2)
            B.tiled_stove(b, F, X(xa + 0.42), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)
        elif kind == 'nco':
            # NCOs' room: two beds against the corridor wall, wardrobe, table and chairs, stove
            for xc in (16.53, 18.5):
                B.bed(b, F, X(xc), y_back - 0.47, yaw=-sx * math.pi / 2, w=0.9, L=1.95)
            B.wardrobe(b, F, X(13.6), y_back - 0.29, yaw=0.0, w=1.2, d=0.55, h=2.0)
            B.table(b, F, X(19.0), -0.55, w=1.1, d=0.75, yaw=math.pi / 2)
            B.chair(b, F, X(18.4), -0.55, yaw=-sx * math.pi / 2)
            B.tiled_stove(b, F, X(xa + 0.42), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)

    def pediment(self, R, ris_top):
        """Brick parapet with a low triangular pediment over the risalit (in front of the roof, whose eave is
        cut away there), concrete coping, corner piers with caps and a blind oculus (brick ring) in the field."""
        b = self.b
        y0 = Y0 - RP
        z_end, pitch = 8.95, math.radians(24.0)
        tp = math.tan(pitch)
        Lw = 2 * RIS
        z_apex = z_end + RIS * tp
        clip = [(-tp, 1.0, z_end), (tp, 1.0, z_end + Lw * tp)]
        B.wall(b, (-RIS, y0), (RIS, y0), RT, ris_top, z_apex, (), out=BRICK, inn=BRICK, col=None, clip=clip)
        for sx in (-1, 1):
            x = sx * RIS
            b.poly(BRICK, [(x, y0, ris_top), (x, y0 + RT, ris_top), (x, y0 + RT, z_end), (x, y0, z_end)], normal=(sx, 0, 0))
        for k in range(6):
            xa_, xb_ = -RIS + Lw * k / 6, -RIS + Lw * (k + 1) / 6
            zt = z_end + (RIS - max(abs(xa_), abs(xb_))) * tp
            b.col('brick', b.F, xa_, xb_, y0, y0 + RT, ris_top, zt)
        V = B.Vector
        for sx in (-1, 1):
            a = V((sx * (RIS + 0.06), y0 + RT / 2, z_end - 0.06 * tp))
            c = V((0.0, y0 + RT / 2, z_apex))
            d = c - a
            rot = d.to_track_quat('X', 'Z').to_matrix()
            mid = (a + c) / 2 + rot.col[2] * 0.045
            b.obox('bld_concrete', mid, (d.length + 0.02, RT + 0.12, 0.09), rot)
        for sx in (-1, 1):
            xa_, xb_ = sorted((sx * (RIS + 0.06), sx * (RIS - 0.6)))
            b.box(BRICK, b.F, xa_, xb_, y0 - 0.06, y0 + RT, ris_top, z_end + 0.55, skip='-z')
            b.box('bld_concrete', b.F, xa_ - 0.05, xb_ + 0.05, y0 - 0.11, y0 + RT + 0.05, z_end + 0.55, z_end + 0.65)
            b.col('brick', b.F, xa_, xb_, y0 - 0.06, y0 + RT, ris_top, z_end + 0.65)
        B.sweep(b, BRICK, [(-RIS + 0.6, y0), (RIS - 0.6, y0)], z_end - 0.22, [(0.0, 0.0), (0.05, 0.0), (0.05, 0.1), (0.0, 0.14)])
        zc, r, n = z_end + 0.62, 0.42, 12
        ring_in = [(math.cos(2 * math.pi * i / n) * r, zc + math.sin(2 * math.pi * i / n) * r) for i in range(n)]
        ring_out = [(math.cos(2 * math.pi * i / n) * (r + 0.22), zc + math.sin(2 * math.pi * i / n) * (r + 0.22)) for i in range(n)]
        Fp = Frame((0.0, y0, 0.0))
        for i in range(n):
            j = (i + 1) % n
            p, q, po, qo = ring_in[i], ring_in[j], ring_out[i], ring_out[j]
            b.fpoly(BRICK, Fp, [(p[0], -0.03, p[1]), (q[0], -0.03, q[1]), (qo[0], -0.03, qo[1]), (po[0], -0.03, po[1])], (0, -1, 0), uvrot=True)
            mx, mz = (po[0] + qo[0]) / 2, (po[1] + qo[1]) / 2 - zc
            b.fpoly(BRICK, Fp, [(po[0], -0.03, po[1]), (qo[0], -0.03, qo[1]), (qo[0], 0.0, qo[1]), (po[0], 0.0, po[1])], (mx, 0, mz))
            mx, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - zc
            b.fpoly(BRICK, Fp, [(p[0], -0.03, p[1]), (q[0], -0.03, q[1]), (q[0], 0.0, q[1]), (p[0], 0.0, p[1])], (-mx, 0, -mz))

    # ---- roof, chimneys -------------------------------------------------------------------------
    def chimneys(self, R):
        b = self.b
        ex0, ex1, ey0, ey1 = X0 - OVER, X1 + OVER, Y0 - OVER, Y1 + OVER
        for x in (-TWX, -HWX, HWX, TWX):
            y = CWC
            dist = min(x - ex0, ex1 - x, y - ey0, ey1 - y)
            zr = R['top_at'](dist)
            B.chimney(b, x, y, 0.64, 0.51, zr - 0.5, R['z_ridge'] + 0.55)


def _clip(pts, n, c):
    """Sutherland-Hodgman: part of a planar 3D polygon with n.p <= c."""
    out = []
    k = len(pts)
    for i in range(k):
        p, q = pts[i], pts[(i + 1) % k]
        fp, fq = n.dot(p) - c, n.dot(q) - c
        if fp <= 1e-9:
            out.append(p)
        if (fp < -1e-9 and fq > 1e-9) or (fp > 1e-9 and fq < -1e-9):
            out.append(p + (q - p) * (fp / (fp - fq)))
    return out


def notch_roof(b, n0, xa, xb, y_cut):
    """Cuts the roof built after the snapshot n0 (polygons per material) out of the box xa < x < xb, y < y_cut:
    the eave, soffit, fascia and gutter in front of the risalit's parapet. The gutter ends get end caps."""
    V = B.Vector
    regions = [[(V((1, 0, 0)), xa)], [(V((-1, 0, 0)), -xb)], [(V((-1, 0, 0)), -xa), (V((1, 0, 0)), xb), (V((0, -1, 0)), -y_cut)]]
    for m, lst in b.polys.items():
        start = n0.get(m, 0)
        new = lst[:start]
        for (pts, rot) in lst[start:]:
            if all(p.y >= y_cut - 1e-6 for p in pts) or all(p.x <= xa + 1e-6 for p in pts) or all(p.x >= xb - 1e-6 for p in pts):
                new.append((pts, rot))
                continue
            for reg in regions:
                q = pts
                for (n, c) in reg:
                    q = _clip(q, n, c)
                    if len(q) < 3:
                        break
                if len(q) >= 3 and B._newell(q).length > 1e-8:
                    new.append((q, rot))
        lst[:] = new
    # end caps of the cut front gutter (half-round, open at the top)
    gr = 0.075
    for x, sg in ((xa, 1), (xb, -1)):
        pts = [p for (pp, _r) in b.polys.get('bld_roof_tin', []) for p in pp if abs(p.x - x) < 1e-6 and p.y < Y0 - OVER - 0.01]
        if not pts:
            continue
        yc = sum(p.y for p in pts) / len(pts)
        zt = max(p.z for p in pts)
        arc_pts = [V((x, yc - math.sin(a) * gr, zt - gr + math.cos(a) * gr)) for a in [math.pi / 2 + math.pi * i / 6 for i in range(7)]]
        b.poly('bld_roof_tin', arc_pts, normal=(-sg, 0, 0))
        b.poly('bld_roof_tin', list(reversed(arc_pts)), normal=(sg, 0, 0))


def check_doors(b, br):
    """The game turns each DOOR_ marker's position into a door normal (outward along the dominant axis of the
    footprint); make sure that matches every doorway, or the navigation grid would be carved along a wall."""
    hx = hz = 0.0
    for (surf, c, h, yaw) in b.colliders:
        hx = max(hx, abs(c.x) + h.x)
        hz = max(hz, abs(c.y) + h.y)
    ok = True
    for (x, y, nx, ny) in br.door_normals:
        ax = abs(x) / hx > abs(y) / hz
        gx, gy = (math.copysign(1, x), 0.0) if ax else (0.0, math.copysign(1, y))
        good = abs(gx * nx + gy * ny) > 0.99
        print(f'DOOR at ({x:6.2f}, {y:6.2f}) intended n=({nx:+.0f},{ny:+.0f}) game n=({gx:+.0f},{gy:+.0f}) {"ok" if good else "MISMATCH"}')
        ok = ok and good
    print('half extents', round(hx, 2), round(hz, 2), 'doors ok' if ok else 'DOOR NORMAL MISMATCH')
    return ok


def build():
    b = B.Building(ID, seed=21)
    br = Barracks(b)
    n0 = {m: len(v) for m, v in b.polys.items()}
    R = B.roof(b, X0, X1, Y0, Y1, L2, kind='hip', pitch=PITCH, overhang=OVER, mat='bld_roof_tiles', proj=ROOF_PROJ,
               fascia='bld_wood_paint', downpipes=[(sx * 3.95, Y0) for sx in (-1, 1)] + [(sx * 19.15, Y0) for sx in (-1, 1)] +
               [(sx * 19.15, Y1) for sx in (-1, 1)] + [(-4.3, Y1), (4.6, Y1)])
    notch_roof(b, n0, -RIS, RIS, Y0 - RP + RT)
    wall_top, ris_top = br.build_walls(R)
    br.dressings(wall_top, ris_top)
    br.pediment(R, ris_top)
    br.floors()
    br.partitions()
    br.stair()
    br.furniture()
    br.finishes()
    br.chimneys(R)
    return b, br, R


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    b, br, R = build()
    check_doors(b, br)
    if '--dump' in argv:
        import json
        with open(argv[argv.index('--dump') + 1], 'w') as fh:
            json.dump({'colliders': [[s, list(c), list(h), yw] for (s, c, h, yw) in b.colliders],
                       'doors': [list(p) for p in b.doors], 'covers': [list(p) for p in b.covers]}, fh)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print('TRIANGLES', sum(tris.values()))
        for m, n in sorted(tris.items(), key=lambda kv: -kv[1]):
            print(f'   {m:24s} {n:6d}')
    else:
        B.export(b, path=out_path, budget=25000)
    print('ridge', round(R['z_ridge'], 2), 'wall top', round(R['wall_top'], 2), 'covers', len(b.covers), 'doors', len(b.doors))
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        only = set(argv[argv.index('--only') + 1].split(',')) if '--only' in argv else None
        z1 = L1
        B.previews(b, out, size=(W, D, R['z_ridge']), levels=[0.0, L1], only=only, interiors=[
            ('hall', (2.9, -5.1, 1.7), (-1.0, 2.0, 1.4)),
            ('stair', (2.9, 0.2, 1.6), (-1.5, 4.5, 2.4)),
            ('dorm', (11.4, -0.9, 1.65), (5.0, -3.5, 1.0)),
            ('corridor', (17.0, 3.6, 1.7), (3.0, 3.4, 1.2)),
            ('office', (12.6, -0.4, 1.65), (18.0, -4.0, 0.9)),
            ('ff_dorm', (5.4, 0.6, z1 + 1.65), (11.0, -4.0, z1 + 0.9)),
            ('ff_hall', (-3.0, 1.0, z1 + 1.7), (2.0, -5.0, z1 + 1.2)),
            ('ff_landing', (-3.2, 3.6, z1 + 1.7), (1.5, 3.2, z1 - 0.4)),
        ])
        import bpy
        cam = bpy.context.scene.camera
        sun = bpy.data.objects.get('sun')
        extra = [
            ('close_entrance', (3.5, -13.0, 2.4), (0.0, -6.15, 2.6), 30),
            ('close_window', (8.0, -9.5, 2.2), (6.5, -6.0, 2.3), 35),
            ('close_cornice', (12.0, -9.0, 6.5), (10.1, -6.0, 7.3), 30),
            ('close_corner', (24.0, -10.0, 3.0), (20.0, -6.0, 4.0), 30),
            ('close_back_door', (4.0, 11.0, 2.0), (2.9, 6.0, 2.2), 30),
            ('close_ris_top', (-5.0, -10.0, 8.5), (0.0, -6.0, 7.4), 30),
            ('aerial', (-30, -40, 30), (0, 0, 4), 35),
            ('close_gutter_end', (7.0, -9.5, 9.0), (3.8, -6.6, 8.0), 35),
            ('int_window', (6.5, -2.6, 1.6), (6.5, -6.0, 1.9), 35),
            ('int_entrance', (0.6, -1.6, 1.7), (0.0, -6.0, 1.7), 30),
            ('int_nco', (-12.8, -1.2, 1.65), (-18.5, 0.5, 0.8), 24),
            ('int_wash', (12.6, 0.6, L1 + 1.7), (17.0, -3.0, L1 + 0.7), 24),
            ('int_rack', (5.5, -3.2, 1.35), (4.0, -4.5, 0.75), 35),
            ('int_dorm_w', (-4.6, 0.6, 1.65), (-11.0, -4.0, 0.9), 24),
        ]
        for name, loc, tgt, lens in extra:
            if only and name not in only:
                continue
            B.shot(cam, os.path.join(out, name + '.png'), loc, tgt, lens=lens, sun=sun)
