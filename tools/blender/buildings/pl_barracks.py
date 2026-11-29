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

    blender -b --factory-startup --python tools/blender/buildings/pl_barracks.py -- [--damaged] [--preview <dir>] [--only a,b] [--no-export]

--damaged builds pl_barracks_damaged: the same block after the shelling of September 1939 (shell holes, the
roof torn open with the battens and rafters showing, tiles fallen to the ground, most windows blown in, soot
over them, rubble along the walls and the front right (east) corner brought down by a hit). Same footprint,
front, doors and colliders' extent as the intact block, so a map can swap one for the other.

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

DM = None                           # B.Damage of the variant being built (None: the intact block)
_GUTTER_LIB = B._gutter_damaged      # the library's damaged gutter (replaced by a merged version in build())


def gone(x, y, z, m=1.0):
    """True if the plan point (x, y) at floor level z lies in (or within m of the floor hole of) the collapsed
    corner of the damaged variant: furniture, fittings and lamps are left out there."""
    return DM is not None and DM.z_break(x, y) < z + m


def sweep(b, mat, path, z0, profile, closed=False, caps=True):
    """Like B.sweep (profile [(out, dz)] extruded along a plan path with the outside on its right, mitred
    corners), but every face gets the true outward normal of its profile segment, so the horizontal steps of
    a corbelled cornice face down (soffits) or up (tops) instead of an arbitrary side. In the damaged variant
    the path is cut where the collapse took the wall."""
    if DM is not None and DM.c:
        if closed:   # start the loop at the corner nearest the collapse, so no surviving run wraps round the start
            i0 = min(range(len(path)), key=lambda i: math.hypot(path[i][0] - DM.c['x'], path[i][1] - DM.c['y']))
            path = list(path[i0:]) + list(path[:i0])
        pieces = DM.trim_path(path, z0 + profile[-1][1], closed=closed)
        end = path[0] if closed else path[-1]
        whole = len(pieces) == 1 and tuple(pieces[0][0]) == tuple(path[0]) and tuple(pieces[0][-1]) == tuple(end)
        if not whole:
            for pc in pieces:
                sweep_raw(b, mat, pc, z0, profile, False, caps)
            return
    sweep_raw(b, mat, path, z0, profile, closed, caps)


def sweep_raw(b, mat, path, z0, profile, closed=False, caps=True):
    V = B.Vector
    P = [V((p[0], p[1])) for p in path]
    n = len(P)

    def normal(i, j):
        d = (P[j] - P[i]).normalized()
        return V((d.y, -d.x))
    offs = []
    for i in range(n):
        if closed:
            n0, n1 = normal(i - 1, i), normal(i, (i + 1) % n)
        else:
            n0 = normal(max(0, i - 1), max(1, i)) if i > 0 else normal(0, 1)
            n1 = normal(i, i + 1) if i < n - 1 else normal(n - 2, n - 1)
        m = n0 + n1
        m = m / max(1e-6, m.length)
        offs.append(m * (1.0 / max(0.2, m.dot(n0))))
    rings = [[V((P[i].x + offs[i].x * o, P[i].y + offs[i].y * o, z0 + dz)) for (o, dz) in profile] for i in range(n)]
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        d = (P[j] - P[i]).normalized()
        on = V((d.y, -d.x, 0.0))
        r0, r1 = rings[i], rings[j]
        for k in range(len(profile) - 1):
            (oa, za), (ob, zb) = profile[k], profile[k + 1]
            nrm = on * (zb - za) + V((0.0, 0.0, -(ob - oa)))
            b.poly(mat, [r0[k], r1[k], r1[k + 1], r0[k + 1]], normal=nrm)
    if caps and not closed:
        for i, sgn in ((0, -1), (n - 1, 1)):
            d = (P[1] - P[0]).normalized() if i == 0 else (P[-1] - P[-2]).normalized()
            pts = rings[i] + [V((P[i].x, P[i].y, z0 + profile[-1][1])), V((P[i].x, P[i].y, z0 + profile[0][1]))]
            b.poly(mat, pts, normal=V((d.x * sgn, d.y * sgn, 0)))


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
        # soffit of the arch, from the face of the (slightly proud) rowlock band back to the frame
        b.fpoly(out, F, [(p[0], -proud, p[1]), (q[0], -proud, q[1]), (q[0], fy, q[1]), (p[0], fy, p[1])], (uc - mu, 0, zc0 - mz))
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
            b.box(frame, F, uc - 0.02, uc + 0.02, fy + 0.01, fy + 0.05, glass_z0, zin(uc), skip='-z+z-x+x')
    # rowlock arch: a band of bricks on edge, its texture turned so the bricks stand radially
    Po = arc(uc, zs, half, rise, n, extra=band)[0]
    for i in range(n):
        p, q, po, qo = P[i], P[i + 1], Po[i], Po[i + 1]
        b.fpoly(out, F, [(p[0], -proud, p[1]), (q[0], -proud, q[1]), (qo[0], -proud, qo[1]), (po[0], -proud, po[1])], (0, -1, 0), uvrot=True)
        mu, mz = (po[0] + qo[0]) / 2, (po[1] + qo[1]) / 2
        b.fpoly(out, F, [(po[0], -proud, po[1]), (qo[0], -proud, qo[1]), (qo[0], 0.0, qo[1]), (po[0], 0.0, po[1])], (mu - uc, 0, mz - zc0))
    for (p, po, sg) in ((P[0], Po[0], -1), (P[-1], Po[-1], 1)):
        b.fpoly(out, F, [(p[0], -proud, p[1]), (po[0], -proud, po[1]), (po[0], 0.0, po[1]), (p[0], 0.0, p[1])],
                (sg * math.cos(a), 0, -math.sin(a)))


def seg_window(b, F, uc, zb, zc, t, cover_z=None, w=WW, rise=RISE, fy=FY, fd=FD, fw=FW, soot_top=None, cover_d=0.85, cover_du=0.0):
    """Barracks window in a segmental-arched opening (cut by the wall as u0..u1 x zb..zc): white frame,
    two casements with a glazing bar under a transom, arched fanlight, sheet-metal outer sill, wooden inner
    sill. COVER_ point inside at cover_z (floor level) if given, cover_d in from the inner wall face. Damaged variant: panes missing or shattered,
    now and then a casement blown open, soot above (up to soot_top); nothing where the collapse took the wall."""
    u0, u1 = uc - w / 2, uc + w / 2
    if DM is not None and DM.cuts(F, u0 - 0.15, u1 + 0.15, zb, zc + 0.3, y=t / 2):
        return
    zs = zc - rise
    ztr = zs - 0.4
    yb = fy + fd
    st = None
    if DM is not None:
        rng = DM.rng
        st = dict(broken=rng.random() < DM.p['glass'], lights=['ok', 'ok', 'ok'], open=None)
        if st['broken']:
            for i in range(3):
                r = rng.random()
                st['lights'][i] = 'gone' if r < 0.7 else ('shards' if r < 0.95 else 'ok')
            if rng.random() < 0.3:
                st['open'] = int(rng.random() * 2)
                st['ang'] = math.radians(30 + 55 * rng.random())
            st['scorch'] = rng.random() < DM.p['scorch']
            # a casement whose pane is gone was often torn out of the frame altogether by the blast
            st['torn'] = [st['lights'][k] == 'gone' and st['open'] != k and rng.random() < 0.85 for k in (0, 1)]
    for (a0, a1, side) in ((u0, u0 + fw, 1), (u1 - fw, u1, -1)):
        b.fpoly(FRAME, F, [(a0, fy, zb), (a1, fy, zb), (a1, fy, zs), (a0, fy, zs)], (0, -1, 0))
        b.fpoly(FRAME, F, [(a0, yb, zb), (a1, yb, zb), (a1, yb, zs), (a0, yb, zs)], (0, 1, 0))
        xi = a1 if side > 0 else a0
        b.fpoly(FRAME, F, [(xi, fy, zb), (xi, yb, zb), (xi, yb, zs), (xi, fy, zs)], (side, 0, 0))
    b.box(FRAME, F, u0 + fw, u1 - fw, fy, yb, zb, zb + 0.08, skip='-x+x-z')
    b.box(FRAME, F, u0 + fw, u1 - fw, fy, yb, ztr - 0.035, ztr + 0.035, skip='-x+x+z')
    b.box(FRAME, F, uc - 0.035, uc + 0.035, fy, yb, zb + 0.08, ztr - 0.035, skip='-z+z')
    for k, (a0, a1) in enumerate(((u0 + fw, uc - 0.035), (uc + 0.035, u1 - fw))):
        c0, c1 = zb + 0.08, ztr - 0.035
        S = F
        if st and st.get('torn', (False, False))[k]:
            continue
        if st and st['open'] == k:
            # casement blown open: swung inward about its hinge (outer jamb)
            hx = a0 if k == 0 else a1
            ang = st['ang'] * (1 if k == 0 else -1)
            S = F.sub(hx, fy, 0.0, ang)
            a0, a1 = (0.0, a1 - a0) if k == 0 else (a0 - a1, 0.0)
            yoff = -fy
        else:
            yoff = 0.0
        b.ring(FRAME, S, a0 + 0.003, a1 - 0.003, c0 + 0.003, c1 - 0.003, 0.05, fy - 0.015 + yoff, fy + 0.02 + yoff, back=False)
        gx0, gx1, gz0, gz1 = a0 + 0.053, a1 - 0.053, c0 + 0.053, c1 - 0.053
        zm = gz0 + (gz1 - gz0) * 0.5
        b.box(FRAME, S, gx0, gx1, fy - 0.01 + yoff, fy + 0.012 + yoff, zm - 0.014, zm + 0.014, skip='-x+x+y-z')
        state = st['lights'][k] if st else 'ok'
        gy = fy + 0.005 + yoff
        if state == 'ok':
            b.fpoly(GLASS, S, [(gx0, gy, gz0), (gx1, gy, gz0), (gx1, gy, gz1), (gx0, gy, gz1)], (0, -1, 0))
        elif state == 'shards':
            B._shards(b, S, gx0, gx1, gz0, gz1, gy, DM.rng)
    fan = st['lights'][2] if st else 'ok'
    arch_head(b, F, u0, u1, zs, rise, t, fy, fd, fw, glass_z0=(ztr + 0.035) if fan != 'gone' else None, fan_bar=True)
    # outer sill (painted sheet metal) with a drip, closed underneath; inner sill board
    sx0, sx1, yo = u0 - 0.04, u1 + 0.04, -0.075
    zf = zb - 0.04 + (0.0 - yo) * 0.04 / (fy - yo)      # the sill's top where it meets the wall face
    tin = 'bld_roof_tin'
    b.fpoly(tin, F, [(sx0, yo, zb - 0.04), (sx1, yo, zb - 0.04), (sx1, fy, zb), (sx0, fy, zb)], (0, -0.3, 1))
    b.fpoly(tin, F, [(sx0, yo, zb - 0.07), (sx1, yo, zb - 0.07), (sx1, yo, zb - 0.04), (sx0, yo, zb - 0.04)], (0, -1, 0))
    b.fpoly(tin, F, [(sx0, yo, zb - 0.07), (sx1, yo, zb - 0.07), (sx1, 0.0, zb - 0.07), (sx0, 0.0, zb - 0.07)], (0, 0, -1))
    for sx, sg in ((sx0, -1), (sx1, 1)):
        b.fpoly(tin, F, [(sx, yo, zb - 0.07), (sx, 0.0, zb - 0.07), (sx, 0.0, zf), (sx, yo, zb - 0.04)], (sg, 0, 0))
    b.box(FRAME, F, u0 - 0.05, u1 + 0.05, yb, t + 0.04, zb + 0.05, zb + 0.085, skip='-y-z')
    if not st or any(x_ != 'gone' for x_ in st['lights'][:2]):
        b.col('glass', F, u0, u1, fy, yb, zb, zc)
    if st and st.get('scorch'):
        rng = DM.rng
        wd = w + 0.5 + 0.4 * rng.random()
        cu = uc + (rng.random() - 0.5) * 0.15
        ztop = zc + 1.0 + 0.8 * rng.random()
        if soot_top is not None:
            ztop = min(ztop, soot_top)
        if ztop > zc + 0.3:
            B._soot(b, F, cu - wd / 2, cu + wd / 2, zc - 0.5, ztop, -0.016, rng, notch=(u0, u1, zc))
    if cover_z is not None:
        b.cover(F, uc + cover_du, t + cover_d, cover_z)


def ext_door(b, F, uc, w, zc, t, leaves=2, leaf='bld_door', glazed=True, opens=(96, 90), rise=RISE, panels=(1, [1.0, 1.5]),
             hinge_u1=False):
    """Exterior door in a segmental-arched opening (0..zc): library door with a rectangular transom light and
    the arched fanlight above. DOOR_ marker in the doorway. hinge_u1: a single leaf hung on the u1 jamb (the
    library hangs it on u0): built in the wall frame turned half round about the doorway's middle."""
    u0, u1 = uc - w / 2, uc + w / 2
    zs = zc - rise
    fy, fd, Fd, sw = FY - 0.02, 0.1, F, 1
    if hinge_u1 and leaves == 1:
        Fd, fy, sw = F.sub(u0 + u1, t, 0.0, math.pi), t - (FY - 0.02) - fd, -1
    B.door(b, Fd, u0, u1, 0.0, zs - 0.09, t, leaves=leaves, fan=0.42, glazed=glazed, panels=panels, opens=opens if leaves == 2 else None,
           open_deg=opens[0], leaf=leaf, marker=True, fy=fy, fd=fd, damage=DM, swing=sw)
    if DM is not None and DM.cuts(F, u0 - 0.15, u1 + 0.15, 0.0, zc + 0.3, y=t / 2):
        return
    fan_ok = DM is None or DM.rng.random() > DM.p['glass']
    arch_head(b, F, u0, u1, zs, rise, t, FY - 0.02, 0.1, 0.07, glass_z0=zs if fan_ok else None)


def bunk(b, F, x, y, yaw=0.0, w=0.8, L=1.95, h=1.62):
    """Two-tier iron bunk (lozko pietrowe) with straw mattresses and pillows; head toward -y of its frame."""
    if gone(x, y, F.o.z):
        return
    S = F.sub(x, y, 0, yaw)
    p = 0.035
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = sx * (w / 2 - p / 2), sy * (L / 2 - p / 2)
            b.box('bld_iron', S, cx - p / 2, cx + p / 2, cy - p / 2, cy + p / 2, 0.0, h, skip='-z+z')
    for z in (0.36, 1.2):
        b.box('bld_iron', S, -w / 2 + p, w / 2 - p, -L / 2 + p, L / 2 - p, z - 0.05, z, skip='+z-z')
        if DM is not None and z > 1.0:
            # the damaged variant: the upper straw mattresses were dragged to the windows; the iron frame shows
            for yy in (-L / 4, L / 4):
                b.box('bld_iron', S, -w / 2 + p, w / 2 - p, yy - 0.02, yy + 0.02, z - 0.04, z - 0.01, skip='-x+x-z')
            continue
        b.box('bld_textile', S, -w / 2 + p + 0.01, w / 2 - p - 0.01, -L / 2 + p + 0.01, L / 2 - p - 0.01, z, z + 0.11, skip='-z')
        if DM is not None:
            continue    # the damaged variant: pillows and blankets were taken down to the cellars and the firing posts
        if z < 1.0:
            b.box('bld_textile', S, -w / 2 + 0.1, w / 2 - 0.1, -L / 2 + 0.07, -L / 2 + 0.42, z + 0.11, z + 0.2, skip='-z')
        else:   # upper tier: blanket folded at the foot
            b.box('bld_textile', S, -w / 2 + 0.06, w / 2 - 0.06, L / 2 - 0.5, L / 2 - 0.12, z + 0.11, z + 0.17, skip='-z-x+x')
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
    if DM is not None:
        n = 0      # the damaged variant: the rifles were issued when the regiment marched out; the rack stands empty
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
    """Library bench plus a low collider (0.25 m): a man steps onto it, and the game's navigation grid (which
    measures 0.45 m from the TERRAIN under the collider, not from the floor) stays open around it even where
    the ground under the building falls away by 0.2 m."""
    if gone(x, y, F.o.z):
        return
    B.bench(b, F, x, y, w=w, yaw=yaw)
    b.col('wood', F.sub(x, y, 0, yaw), -w / 2, w / 2, -0.17, 0.17, 0.0, 0.25)


def ammo_box(b, F, x, y, yaw=0.0, L=0.7, d=0.34, h=0.24):
    """Green-painted wooden ammunition box with a lid, iron rope handles at the ends and a low collider (0.22 m,
    under the game's 0.45 m step-over height, so the navigation cell in front of a window stays free)."""
    if gone(x, y, F.o.z):
        return
    S = F.sub(x, y, 0, yaw)
    b.box('bld_wood_paint', S, -L / 2, L / 2, -d / 2, d / 2, 0.0, h - 0.05, skip='-z')
    b.box('bld_wood_paint', S, -L / 2 - 0.01, L / 2 + 0.01, -d / 2 - 0.01, d / 2 + 0.01, h - 0.05, h, skip='-z')
    for sx in (-1, 1):
        xh = sx * (L / 2 + 0.002)
        b.fpoly('bld_iron', S, [(xh, -0.07, h - 0.11), (xh, 0.07, h - 0.11), (xh, 0.07, h - 0.09), (xh, -0.07, h - 0.09)][::sx], (sx, 0, 0))
    b.col('wood', S, -L / 2, L / 2, -d / 2, d / 2, 0.0, 0.22)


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
        if DM is not None and DM.rng.random() < 0.5:
            continue    # the damaged variant: leaf blown off or taken for a barricade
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
    if DM is not None and DM.c:
        # the damaged variant: no dado where the collapse broke the wall away
        keep = []
        for (u0, u1) in segs:
            k = max(1, int((u1 - u0) / 0.2))
            cur = None
            for i in range(k):
                c0, c1 = u0 + (u1 - u0) * i / k, u0 + (u1 - u0) * (i + 1) / k
                pc = P((c0 + c1) / 2, 0.0)
                ok = DM.z_break(pc[0], pc[1]) > z0 + DADO + 0.15
                if ok:
                    cur = (cur[0], c1) if cur else (c0, c1)
                elif cur:
                    keep.append(cur)
                    cur = None
            if cur:
                keep.append(cur)
        segs = keep
    for (u0, u1) in segs:
        b.poly('bld_wood_paint', [P(u0, z0), P(u1, z0), P(u1, zl), P(u0, zl)], normal=nrm)
        o2 = off + inward * 0.002
        b.poly('bld_iron', [P(u0, zl, o2), P(u1, zl, o2), P(u1, z0 + DADO, o2), P(u0, z0 + DADO, o2)], normal=nrm)


def pendant_lamp(b, x, y, z_ceiling, drop=0.75):
    """Enamel pendant lamp (dark green outside, white inside) on a cord from the ceiling, with a bulb."""
    V = B.Vector
    if DM is not None:
        return     # the damaged variant: the enamel shades were shot out and lie in the rubble

    top = V((x, y, z_ceiling - drop))
    b.cyl('bld_iron', V((x, y, z_ceiling)), top, 0.007, segs=3, caps=(False, False))
    n = 6
    rt = [top + V((math.cos(2 * math.pi * i / n) * 0.05, math.sin(2 * math.pi * i / n) * 0.05, 0)) for i in range(n)]
    rb = [top + V((math.cos(2 * math.pi * i / n) * 0.2, math.sin(2 * math.pi * i / n) * 0.2, -0.13)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        q = [rt[i], rt[j], rb[j], rb[i]]
        mid = (q[0] + q[1] + q[2] + q[3]) / 4
        rad = mid - top
        rad.z = 0.0
        nrm = rad.normalized() * 0.13 + V((0.0, 0.0, 0.15))    # true outward normal of the cone (opens downward)
        b.poly('bld_iron', q, normal=nrm)
        b.poly(FRAME, list(reversed(q)), normal=-nrm)
    b.cyl('bld_textile', top + V((0, 0, -0.02)), top + V((0, 0, -0.1)), 0.035, segs=3, caps=(False, True))


def part(b, x0, y0, x1, y1, z0, z1, t=0.15, doors=()):
    """B.partition (interior wall centred on the line, door openings [(u_center, width, height)]), but broken
    down by the collapse in the damaged variant (no shell holes: those are in the outer walls)."""
    a = B.Vector((x0, y0, 0))
    c = B.Vector((x1, y1, 0))
    d = (c - a).normalized()
    nrm = B.Vector((d.y, -d.x, 0))
    p0, p1 = a + nrm * (t / 2), c + nrm * (t / 2)
    ops = [Opening('door', uc - wd / 2, uc + wd / 2, z0, z0 + hd, reveal_mat=INNER, reveal_mat_in=INNER, frame_y=t / 2) for (uc, wd, hd) in doors]
    return B.wall(b, (p0.x, p0.y), (p1.x, p1.y), t, z0, z1, ops, out=INNER, inn=INNER, caps=(False, False), top=False, col='brick',
                  damage=DM, holes=0)


def idoor(b, Fw, uc, wd, hd, z0=0.0, **kw):
    """B.interior_door, left out where the collapse took the wall. Damaged variant: about half the leaves are
    gone (blown off by the blasts, or taken down for barricades), leaving the casings round an empty doorway."""
    t = kw.get('t', 0.15)
    if DM is not None and DM.cuts(Fw, uc - wd / 2 - 0.1, uc + wd / 2 + 0.1, z0, z0 + hd + 0.1, y=t / 2):
        return
    if DM is not None and DM.rng.random() < 0.5:
        u0, u1 = uc - wd / 2, uc + wd / 2
        for yy, sg in ((0.0, -1), (t, 1)):
            y0, y1 = (yy - 0.02, yy) if sg < 0 else (yy, yy + 0.02)
            b.ring('bld_door', Fw, u0 - 0.08, u1 + 0.08, z0, z0 + hd + 0.08, 0.08, y0, y1, wb=1e-4, inner=False, outer=False,
                   front=(sg < 0), back=(sg > 0))
            for xx, nx in ((u0 - 0.08, -1), (u1 + 0.08, 1)):
                b.fpoly('bld_door', Fw, [(xx, y0, z0), (xx, y1, z0), (xx, y1, z0 + hd + 0.08), (xx, y0, z0 + hd + 0.08)], (nx, 0, 0))
        return
    B.interior_door(b, Fw, uc, wd, hd, z0=z0, **kw)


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

        common = dict(out=BRICK, inn=INNER, out_from=PL_TOP, in_from=0.0, col='brick', damage=DM)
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
        soot = (L1 - 0.06, L2 - 0.06)      # the plumes end behind the string course / the main cornice
        for (lst, F, to_u, t) in ((fl, Ffl, lambda c: c - X0, T), (fr, Ffr, lambda c: c - RIS, T), (ris, Fr, lambda c: c + RIS, RT),
                                  (back, Fb, lambda c: X1 - c, T), (side, Fsr, lambda c: c - Y0, T), (side, Fsl, lambda c: Y1 - c, T)):
            gf_axes = {c for (kind, c, w, zb, zc, lv) in lst if kind == 'window' and lv == 0}
            for (kind, c, w, zb, zc, lv) in lst:
                u = to_u(c)
                if kind == 'window':
                    # COVER_ at every ground-floor window, and at the first-floor windows with no ground-floor
                    # window under them (over the main door, the yard doors and the end doors): the game's AI
                    # paths in plan only, so a first-floor point straight above a ground-floor one would just
                    # send a second man to the same ground-floor window, while these map to the doorways.
                    cz = 0.0 if lv == 0 else (L1 if c not in gf_axes else None)
                    # ground floor: 1.75 m in from the wall face (yard side 1.3 m, see below). The game's 2 m navigation cells are blocked
                    # within 1.05 m of a wall, so a point closer to the wall usually sits in a blocked cell and
                    # the planner falls back to a neighbouring cell (maybe in the next room or the street).
                    # (In the 3.8 m corridor only a 1.7 m band of cell centres is free of both walls.)
                    # First floor over the yard doors: 0.55 m, so the yard wall (not the stairwell railing
                    # 0.8 m away) is the nearest knee-high obstacle the game reads as the firing side.
                    cd = (1.3 if F is Fb else 1.75) if lv == 0 else (0.55 if F is Fb and abs(c) == 2.9 else 0.85)
                    # Hall windows: the point 0.35 m toward the middle of the hall; street windows 1.7 m from the
                    # wall between the rooms (x +-10.1, +-13.7): 0.5 m away from that wall. Both stay in front of
                    # the opening, but clear of the blocked cells along the cross walls.
                    sg = 1 if c > 0 else -1
                    du = 0.0
                    if lv == 0 and F is Fr:
                        du = -0.35 * sg
                    elif lv == 0 and (F is Ffl or F is Ffr) and abs(c) in (10.1, 13.7):
                        du = (-0.5 if abs(c) == 10.1 else 0.5) * sg
                    seg_window(b, F, u, zb, zc, t, cover_z=cz, soot_top=soot[lv], cover_d=cd, cover_du=du)
                elif kind == 'stair':
                    seg_window(b, F, u, zb, zc, t)
                elif kind == 'door':
                    main = F is Fr
                    # the yard door at the foot of the stair (x -2.9) hangs on its west jamb, its open leaf clear of
                    # the first step
                    foot = F is Fb and c == -2.9
                    ext_door(b, F, u, w, zc, t, leaves=2 if main else 1, leaf='bld_door' if main else 'bld_wood_paint',
                             glazed=main, opens=(96, 90) if main else ((92,) if foot else (100,)),
                             panels=(1, [1.0, 1.5]) if main else (2, [1.0, 1.3]), hinge_u1=foot)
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
            sweep(b, STONE, r, -0.6, prof)
        # corbelled brick string course at the first floor and the main cornice
        string = [(0.0, 0.0), (0.04, 0.0), (0.04, 0.077), (0.085, 0.077), (0.085, 0.16), (0.06, 0.2), (0.0, 0.2)]
        spath = [(-0.8, Y1), (X0, Y1), (X0, Y0), (-RIS, Y0), (-RIS, Y0 - RP), (RIS, Y0 - RP), (RIS, Y0), (X1, Y0), (X1, Y1), (0.8, Y1)]
        sweep(b, BRICK, spath, L1 - 0.2, string)
        c = CORN_P
        corn = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.077), (0.11, 0.077), (0.11, 0.154), (0.17, 0.154), (0.17, 0.231),
                (0.24, 0.231), (0.24, 0.32), (c, 0.32), (c, CORN_H - 0.03), (c - 0.03, CORN_H), (0.0, CORN_H)]
        sweep(b, BRICK, path, L2 - CORN_H, corn, closed=True)
        # frieze of dark (clinker) brick under the cornice and the string course, a few mm proud
        sweep(b, 'bld_brick_dark', path, L2 - CORN_H - 0.077, [(0.0, 0.0), (0.012, 0.0), (0.012, 0.077), (0.0, 0.077)], closed=True)
        sweep(b, 'bld_brick_dark', spath, L1 - 0.2 - 0.154, [(0.0, 0.0), (0.012, 0.0), (0.012, 0.154), (0.0, 0.154)])
        # lesenes: corners of the block and of the risalit (brick strips 6 cm proud)
        lp, lw = 0.06, 0.64
        z0, z1 = PL_TOP, L2 - CORN_H

        def lesene(xa, xb, ya, yb, za, zb, skip=''):
            """Brick strip; in the damaged variant it ends (with a top) where the collapse broke the wall."""
            if DM is not None:
                zk = min(DM.z_break(x_, y_) for x_ in (xa, xb) for y_ in (ya, yb))
                if zk < zb:
                    zb = round(zk / 0.0769) * 0.0769
                    skip = skip.replace('+z', '')
                    if zb < za + 0.1:
                        return
            b.box(BRICK, b.F, xa, xb, ya, yb, za, zb, skip=skip)
        for (cx, sx) in ((X0, 1), (X1, -1)):
            for (cy, sy) in ((Y0, 1), (Y1, -1)):
                xa, xb = sorted((cx - sx * lp, cx + sx * lw))
                ya, yb = sorted((cy, cy - sy * lp))
                lesene(xa, xb, ya, yb, z0, z1, skip='-z+z' + ('+y' if sy > 0 else '-y'))
                xa, xb = sorted((cx, cx - sx * lp))
                ya, yb = sorted((cy, cy + sy * lw))
                lesene(xa, xb, ya, yb, z0, z1, skip='-z+z' + ('+x' if sx > 0 else '-x') + ('-y' if sy > 0 else '+y'))
        for sx in (-1, 1):
            x = sx * RIS
            xa, xb = sorted((x + sx * lp, x - sx * (lw - 0.1)))
            lesene(xa, xb, Y0 - RP - lp, Y0 - RP, z0, z1, skip='-z+z+y')
            xa, xb = sorted((x, x + sx * lp))
            lesene(xa, xb, Y0 - RP, Y0, z0, z1, skip='-z+z' + ('-x' if sx > 0 else '+x'))
        # lesenes in the middle of each wing (on the line of the cross walls), front and back
        for x in (-TWX, TWX):
            lesene(x - 0.32, x + 0.32, Y0 - lp, Y0, z0, z1, skip='-z+z+y')
            lesene(x - 0.32, x + 0.32, Y1, Y1 + lp, z0, z1, skip='-z+z-y')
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
            rad = mid - top
            rad.z = 0.0
            nrm = rad.normalized() * 0.12 + B.Vector((0.0, 0.0, 0.14))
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
               regions=[(hall, 'bld_concrete'), (corr0, 'bld_concrete'), (corr1, 'bld_concrete')], bottom=INNER, edge=INNER, damage=DM)
        B.slab(b, IX0, IX1, IY0, IY1, L2, SLAB, top='bld_wood_planks', bottom=INNER, col='wood', damage=DM)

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
                    pw = part(b, xa, CWC, xb, CWC, z0, z1, t=0.38, doors=[(d[0], d[1], d[2]) for d in doors])
                else:
                    pw = part(b, xb, CWC, xa, CWC, z0, z1, t=0.38, doors=[(d[0], d[1], d[2]) for d in doors])
                for (uc, wd, hd) in doors:
                    idoor(b, pw, uc, wd, hd, z0=z0, t=0.38, open_deg=85, swing=-sx, hinge='left')
                # end cap of the corridor wall facing the hall (at the hall: never in the collapse)
                b.poly(INNER, [(sx * HWI, CWY0, z0), (sx * HWI, CWY1, z0), (sx * HWI, CWY1, z1), (sx * HWI, CWY0, z1)], normal=(-sx, 0, 0))
                # hall wall with a double door into the first room
                if sx > 0:
                    ph = part(b, HWX, IY0, HWX, CWY0, z0, z1, t=HWT, doors=[(DOOR_Y - IY0, 1.4, 2.3)])
                else:
                    ph = part(b, -HWX, CWY0, -HWX, IY0, z0, z1, t=HWT, doors=[(CWY0 - DOOR_Y, 1.4, 2.3)])
                if DM is None or not DM.cuts(ph, (DOOR_Y - IY0 if sx > 0 else CWY0 - DOOR_Y) - 0.8,
                                             (DOOR_Y - IY0 if sx > 0 else CWY0 - DOOR_Y) + 0.8, z0, z0 + 2.4, y=HWT / 2):
                    double_door(b, ph, (DOOR_Y - IY0) if sx > 0 else (CWY0 - DOOR_Y), z0=z0, t=HWT, swing=-1)
                # wall between the two rooms of the wing, door on the long axis
                if sx > 0:
                    pt = part(b, TWX, IY0, TWX, CWY0, z0, z1, t=TWT, doors=[(DOOR_Y - IY0, 1.0, 2.15)])
                    idoor(b, pt, DOOR_Y - IY0, 1.0, 2.15, z0=z0, t=TWT, open_deg=88, swing=1, hinge='right')
                else:
                    pt = part(b, -TWX, CWY0, -TWX, IY0, z0, z1, t=TWT, doors=[(CWY0 - DOOR_Y, 1.0, 2.15)])
                    idoor(b, pt, CWY0 - DOOR_Y, 1.0, 2.15, z0=z0, t=TWT, open_deg=88, swing=1, hinge='left')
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
        # closed string on the hall side of the upper flight: a plastered concrete beam 4 cm proud of the
        # spandrel, its top 6 cm above the nosing line and parallel to the pitch, its underside 0.3 m lower
        # (over the half landing it dies into the wall under the landing), so the tread ends are hidden
        # behind one clean sloping band instead of showing as a sawtooth of thin slabs
        slope = RISE_S / GOING
        ys = SY0 - 0.04

        def z_nose(x):          # nosing line of flight 2 (rises toward -x)
            return zl + RISE_S + (LAND_X - x) * slope

        xs0 = LAND_X + 0.06
        xs1 = SX0 + 0.02                                   # stops at the stairwell edge of the first floor
        zt0, zt1 = z_nose(xs0) + 0.06, min(z_nose(xs1) + 0.06, L1 - 0.005)
        xs1 = LAND_X - (zt1 - 0.06 - zl - RISE_S) / slope if zt1 < z_nose(xs1) + 0.06 else xs1
        h = 0.3
        zb0 = zt0 - h
        b.poly(side, [(xs0, ys, zb0), (xs0, ys, zt0), (xs1, ys, zt1), (xs1, ys, zt1 - h)], normal=(0, -1, 0))
        b.poly(side, [(xs0, ys, zt0), (xs0, SY0, zt0), (xs1, SY0, zt1), (xs1, ys, zt1)], normal=(0, 0, 1))
        b.poly(side, [(xs0, ys, zb0), (xs0, SY0, zb0), (xs0, SY0, zt0), (xs0, ys, zt0)], normal=(1, 0, 0))
        b.poly(side, [(xs0, ys, zb0), (xs0, SY0, zb0), (xs1, SY0, zt1 - h), (xs1, ys, zt1 - h)], normal=(0.5, 0, -1))
        b.poly(side, [(xs1, ys, zt1 - h), (xs1, ys, zt1), (xs1, SY0, zt1), (xs1, SY0, zt1 - h)], normal=(-1, 0, 0))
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
        B.balustrade(b, b.F, [(LAND_X + 0.04, SY0 + 0.04), (SX1 - 0.04, SY0 + 0.04), (SX1 - 0.04, SY1 - 0.06)], zl, rail=rail, spacing=0.3)
        B.balustrade(b, b.F, [(SX0 - 0.04, y_f1), (SX0 - 0.04, SY1 - 0.06)], L1, rail=rail, spacing=0.3)
        B.balustrade(b, b.F, [(SX0 + 0.05, SY0 - 0.04), (SX1 + 0.04, SY0 - 0.04), (SX1 + 0.04, SY1 - 0.06)], L1, rail=rail, spacing=0.3)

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
                # (at the end of the east corridor, clear of the double door and of the hall windows' floor)
                B.table(b, Fz, 3.0, 0.95, w=1.1, d=0.65)
                B.chair(b, Fz, 3.0, 1.55, yaw=math.pi)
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
            for pi_, (a0, a1) in enumerate(zip(edges[::2], edges[1::2])):
                a0, a1 = a0 + 0.08, a1 - 0.08
                k = int((a1 - a0 + 0.05) / 0.85)
                if fl == 0:
                    # ground floor: the bunks were pulled away from the street windows when the block was put
                    # in a state of defence; the floor in front of every window (the COVER_ firing positions)
                    # stays clear to 3 m into the room, so the game's navigation cells there are free
                    k = 0
                for i in range(k):
                    xc = a0 + (a1 - a0) * (i + 0.5) / k
                    bunk(b, F, X(xc), y_front + 1.0, yaw=0.0)
            if fl == 0:
                # ammunition brought up to the firing positions: boxes against the piers beside each window
                for w_ in wins:
                    for sd in (-1, 1):
                        if xa + 0.45 < w_ + sd * 1.15 < xb - 0.45:
                            ammo_box(b, F, X(w_ + sd * 1.13), y_front + 0.2, yaw=0.0)
                            if sd > 0 and DM is None:
                                ammo_box(b, F, X(w_ + sd * 1.13), y_front + 0.58, yaw=0.08 * sx)
            # bunks along the corridor wall, side to the wall (y 0.5..1.3), clear of the corridor door and the
            # stove: the lane on the door axis (DOOR_Y, doorway y -0.9..0.5) from the hall door through the
            # cross-wall door stays open on both floors
            door_x = 8.3 if kind == 'A' else 15.0
            segs = ((xa + 1.3, door_x - 0.62), (door_x + 0.62, xb - 0.85)) if kind == 'A' else                 ((xa + 0.85, door_x - 0.62), (door_x + 0.62, xb - 0.05))
            for si, (x0_, x1_) in enumerate(segs):
                if fl == 0 and kind == 'A' and si == 0:
                    # ground floor: the mess table stands against the corridor wall here (the middle of the room
                    # and the floor in front of the windows stay clear), one bench on its open side
                    xm = (x0_ + x1_) / 2
                    if not gone(X(xm), 0.9, F.o.z):
                        B.table(b, F, X(xm), y_back - 0.42, w=2.0, d=0.75)
                        bench(b, F, X(xm), y_back - 1.06, w=1.8)
                    continue
                n_ = int((x1_ - x0_ + 0.02) / 1.97)
                for i in range(n_):
                    xc = (x0_ + x1_) / 2 + (i - (n_ - 1) / 2) * 1.97
                    bunk(b, F, X(xc), y_back - 0.41, yaw=math.pi / 2)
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
            # first floor: mess table with two benches down the middle of the room
            xm = (xa + xb) / 2 + (0.0 if kind == 'A' else -0.3)
            ym = -2.1
            if fl == 1 and not gone(X(xm), ym, F.o.z):
                B.table(b, F, X(xm), ym, w=2.0, d=0.75)
                bench(b, F, X(xm), ym - 0.65, w=1.8)
                bench(b, F, X(xm), ym + 0.65, w=1.8)
        elif kind == 'office':
            # company office (kancelaria kompanii): desks, chairs, cupboards
            B.table(b, F, X(13.45), 0.88, w=1.2, d=0.7)
            B.chair(b, F, X(13.45), 0.3, yaw=0.0)
            if not gone(X(19.05), 0.55, F.o.z, 2.0):
                B.table(b, F, X(19.05), 0.55, w=1.2, d=0.7, yaw=math.pi / 2)
                B.chair(b, F, X(18.45), 0.55, yaw=-sx * math.pi / 2)
            B.wardrobe(b, F, X(16.6), y_back - 0.26, yaw=0.0, w=1.2, d=0.5, h=2.0)
            B.wardrobe(b, F, X(17.9), y_back - 0.26, yaw=0.0, w=1.2, d=0.5, h=2.0)
            B.tiled_stove(b, F, X(xa + 0.42), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)
        elif kind == 'wash':
            # washroom (umywalnia): two long zinc-lined troughs on brick piers with a water pipe and taps
            for yc in (-3.2, -1.2):
                xc, L = (xa + xb) / 2, 5.2
                if DM is not None:
                    # the outer end of a trough over the broken floor is gone: shorten it until its whole
                    # footprint (with a margin for the floor's ragged 0.3 m break line) stands on sound floor,
                    # so no pier hangs over the hole
                    def over_hole(xc_, L_):
                        n_ = int(L_ / 0.25) + 1
                        return any(gone(X(xc_ - L_ / 2 - 0.2 + (L_ + 0.4) * i / n_), yc + dy, F.o.z, 0.75)
                                   for i in range(n_ + 1) for dy in (-0.5, 0.0, 0.5))
                    while L > 1.6 and over_hole(xc, L):
                        xc, L = xc - 0.25, L - 0.5
                    if L <= 1.6:
                        continue
                washtrough(b, F, X(xc), yc, L)
            B.tiled_stove(b, F, X(xa + 0.42), y_back - 0.32, yaw=0.0, w=0.72, d=0.58, h=2.2)
        elif kind == 'nco':
            # NCOs' room: two beds against the corridor wall, wardrobe, table and chairs, stove
            for xc in (16.53, 18.5):
                B.bed(b, F, X(xc), y_back - 0.47, yaw=-sx * math.pi / 2, w=0.9, L=1.95)
            B.wardrobe(b, F, X(13.6), y_back - 0.29, yaw=0.0, w=1.2, d=0.55, h=2.0)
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
        sweep(b, BRICK, [(-RIS + 0.6, y0), (RIS - 0.6, y0)], z_end - 0.22, [(0.0, 0.0), (0.05, 0.0), (0.05, 0.1), (0.0, 0.14)])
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
        for x in (-TWX, -HWX, HWX, TWX):
            y = CWC
            # the stack stands on the attic floor over the cross-wall / corridor-wall junction, where the flues of
            # the tiled stoves below rise in the walls
            B.chimney(b, x, y, 0.64, 0.51, L2, R['z_ridge'] + 0.55)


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


def col_run(b, surface, x0, x1, y0, y1, z0, z1):
    """Collider box; in the damaged variant split along its length and left out where the collapse took it."""
    if DM is None or not DM.c:
        b.col(surface, b.F, x0, x1, y0, y1, z0, z1)
        return
    along_x = (x1 - x0) >= (y1 - y0)
    L = (x1 - x0) if along_x else (y1 - y0)
    k = max(1, int(math.ceil(L / 1.2)))
    run = None
    for i in range(k + 1):
        ok = False
        if i < k:
            a0 = (x0 if along_x else y0) + L * i / k
            a1 = (x0 if along_x else y0) + L * (i + 1) / k
            pts = [(a0, y0), (a0, y1), (a1, y0), (a1, y1)] if along_x else [(x0, a0), (x1, a0), (x0, a1), (x1, a1)]
            ok = all(DM.z_break(px, py) > z1 + 0.05 and not DM.roof_gone(px, py) for (px, py) in pts)
        if ok:
            run = (run[0], a1) if run else (a0, a1)
        elif run:
            if along_x:
                b.col(surface, b.F, run[0], run[1], y0, y1, z0, z1)
            else:
                b.col(surface, b.F, x0, x1, run[0], run[1], z0, z1)
            run = None


def roof_colliders(b, R):
    """Colliders of the roof, replacing the library's bands (whose boxes stand up to 0.18 m proud of the tiles
    at their outer edges): stepped bands 0.55 m high filling the attic, each inset so its top edge stays under
    the tile surface. Each step is taller than the game's 0.5 m step-up, so a soldier cannot walk up the hip
    roof like a stair (with 0.2 m bands he could); the eaves' overhang and the main cornice get thin boxes of their own, so a shot at the
    eaves from the street hits them instead of passing through to the wall below."""
    tp = math.tan(math.radians(PITCH))
    ex0, ex1, ey0, ey1 = X0 - OVER, X1 + OVER, Y0 - OVER, Y1 + OVER
    z_edge, z_ridge = R['z_edge'], R['z_ridge']
    top_at = R['top_at']
    cut = DM.collapse_rect() if (DM is not None and DM.c) else None
    z = L2
    while z < z_ridge - 0.05:
        zt = min(z_ridge, z + 0.55)
        ins = max(OVER, (zt - z_edge) / tp)
        box = (ex0 + ins, ex1 - ins, ey0 + ins, ey1 - ins)
        if box[1] - box[0] > 0.05 and box[3] - box[2] > 0.05:
            for (bx0, bx1, by0, by1) in (B._box_minus(box, cut) if cut else [box]):
                b.col('brick', b.F, bx0, bx1, by0, by1, z, zt)
        z = zt
    # eaves: three steps across the 0.6 m overhang, each within the roof slab (0.22 m thick)
    for k in range(3):
        d0, d1 = OVER * k / 3, OVER * (k + 1) / 3
        zt = top_at(d0) - 0.01
        zb = zt - 0.16
        # front (cut by the risalit's parapet), back, sides
        for (xa, xb) in ((ex0 + d0, -RIS), (RIS, ex1 - d0)):
            col_run(b, 'wood', xa, xb, ey0 + d0, ey0 + d1, zb, zt)
        col_run(b, 'wood', ex0 + d0, ex1 - d0, ey1 - d1, ey1 - d0, zb, zt)
        col_run(b, 'wood', ex0 + d0, ex0 + d1, ey0 + d1, ey1 - d1, zb, zt)
        col_run(b, 'wood', ex1 - d1, ex1 - d0, ey0 + d1, ey1 - d1, zb, zt)
    # main cornice (its upper, fully projecting courses)
    za, zc, pr = L2 - CORN_H + 0.231, L2, 0.24
    col_run(b, 'brick', X0 - pr, -RIS, Y0 - pr, Y0, za, zc)
    col_run(b, 'brick', RIS, X1 + pr, Y0 - pr, Y0, za, zc)
    col_run(b, 'brick', -RIS - pr, RIS + pr, Y0 - RP - pr, Y0 - RP, za, zc)
    col_run(b, 'brick', X0 - pr, X1 + pr, Y1, Y1 + pr, za, zc)
    col_run(b, 'brick', X0 - pr, X0, Y0, Y1, za, zc)
    col_run(b, 'brick', X1, X1 + pr, Y0, Y1, za, zc)


def _gutter_damaged_merged(b, D, gutters, pa, pc, gr):
    """Same as building_lib._gutter_damaged (same random draws, same pieces missing or hanging), but each
    unbroken stretch of gutter is drawn as one half-pipe instead of one per 1.6 m piece: on this 108 m eave
    that saves about 1100 triangles of the damaged variant's budget. Installed only while pl_barracks_damaged
    is built (see build())."""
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
                hang = (dirv * math.cos(ang) - B.Vector((0, 0, 1)) * math.sin(ang)).normalized()
                pipe(piv, piv + hang * (c - a).length)
                continue
            if start is None:
                start = a
        if start is not None:
            pipe(start, rc)


def _tess_loops_split(loops):
    """building_lib.tess_loops, but each outer boundary loop is tessellated on its own with the holes that
    lie inside it. Given several disjoint outer loops at once, tessellate_polygon can bridge them: in
    pl_barracks_damaged the first floor's boards (the west wing, and the east wing with its ragged
    collapse edge) got 61 m2 of extra triangles across the hall, z-fighting with the hall's concrete.
    Installed in place of the library's while the damaged variant is built."""
    def area(lp):
        return sum(lp[k - 1][0] * lp[k][1] - lp[k][0] * lp[k - 1][1] for k in range(len(lp))) / 2

    def inside(pt, lp):
        x, y = pt
        c = False
        for k in range(len(lp)):
            (x0, y0), (x1, y1) = lp[k - 1], lp[k]
            if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
                c = not c
        return c

    outers = [lp for lp in loops if area(lp) > 0]
    holes = [lp for lp in loops if area(lp) <= 0]
    if len(outers) <= 1:
        return _TESS_LOOPS_LIB(loops)
    tris = []
    for o in outers:
        own = [h for h in holes if inside(((h[0][0] + h[1][0]) / 2 + 1e-4, (h[0][1] + h[1][1]) / 2 + 1e-4), o)
               or inside(h[0], o)]
        tris += _TESS_LOOPS_LIB([o] + own)
    return tris


_TESS_LOOPS_LIB = B.tess_loops


def damage_spec():
    """Battle damage of pl_barracks_damaged (Warsaw, September 1939: the garrison blocks were shelled and
    bombed from the first week): shell holes in the brick walls (fewer than in a plastered house: 0.52 m of
    brick stops most rounds), the tiled roof torn open in several places with the battens and rafters showing,
    nearly every window blown in, soot over many of them, and the front right (east) corner brought down by a
    heavy hit: the first-floor washroom and the end of the roof are gone, the office below has a hole in its
    ceiling and a heap of masonry in the corner. The rest stays usable: the main door, the hall, the
    staircase, the corridors, every dormitory, the yard doors and the end doors."""
    D = B.Damage('heavy', seed=12, collapse=False, holes=0.5, hole_size=1.1, roof=0.3, roof_size=1.05, glass=0.93,
                 scorch=0.35, rubble=1, detail=0.1, tiles=0.1, doors=0.25, gutters=0.2, rafters=0.4)
    D.set_collapse(X1, Y0, 1.3, L2 + 0.7, 6.2, floor=0.0, inner=(TWX + TWT / 2, IX1, IY0, CWY0), out=(0.45, -0.89), wall=BRICK,
                    heap=False)
    D.levels = [0.0, L1]
    return D


def collapse_heaps(b):
    """Rubble of the collapsed corner, in place of the kit's single cone: most of the first-floor masonry,
    the washroom floor and the roof end fell into the office below (a broad heap in its front right corner),
    the rest slid down the outside of the broken front and end walls as two long, low half heaps (kept within
    a few metres of the walls, so the block's surroundings stay usable)."""
    rng = B._rng(77)
    B.heap(b, IX1 - 1.9, IY0 + 1.7, 2.1, 1.6, 1.15, rng, yaw=0.5, z0=0.005, skirt=-0.01, wall=INNER, chunks=15, timber=3, tiles=3,
           inside=True)
    B.heap(b, 17.3, Y0 - 0.02, 2.6, 1.5, 0.95, rng, yaw=math.pi, half=True, wall=BRICK, plaster=False, chunks=11, timber=2, tiles=4)
    B.heap(b, X1 + 0.02, -3.2, 2.2, 1.3, 0.85, rng, yaw=-math.pi / 2, half=True, wall=BRICK, plaster=False, chunks=9, timber=1, tiles=3)


def collider_bounds(b):
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for (surf, c, h, yaw) in b.colliders:
        ca, sa = abs(math.cos(yaw)), abs(math.sin(yaw))
        ex, ey = ca * h.x + sa * h.y, sa * h.x + ca * h.y
        x0, x1, y0, y1 = min(x0, c.x - ex), max(x1, c.x + ex), min(y0, c.y - ey), max(y1, c.y + ey)
    return x0, x1, y0, y1


def clip_colliders(b, bounds):
    """Keeps every collider inside the plan bounds of the intact block (the game takes the footprint from
    the colliders), so the damaged variant has exactly the same footprint and can be swapped in."""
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
                out.append((surf, c, B.Vector((h.x * k, h.y * k, h.z)), yaw))
            continue
        a0, a1 = max(x0, c.x - h.x), min(x1, c.x + h.x)
        b0, b1 = max(y0, c.y - h.y), min(y1, c.y + h.y)
        if a1 - a0 > 0.05 and b1 - b0 > 0.05:
            out.append((surf, B.Vector(((a0 + a1) / 2, (b0 + b1) / 2, c.z)), B.Vector(((a1 - a0) / 2, (b1 - b0) / 2, h.z)), yaw))
    b.colliders[:] = out


def build(damaged=False):
    global DM
    bounds = None
    if damaged:
        b0, _, _ = build(False)
        bx0, bx1, by0, by1 = collider_bounds(b0)
        hx, hy = max(-bx0, bx1), max(-by0, by1)      # the game's footprint is symmetric about the origin
        bounds = (-hx, hx, -hy, hy)
    DM = damage_spec() if damaged else None
    B._gutter_damaged = _gutter_damaged_merged if damaged else _GUTTER_LIB
    B.tess_loops = _tess_loops_split if damaged else _TESS_LOOPS_LIB
    b = B.Building(ID + ('_damaged' if damaged else ''), seed=21)
    br = Barracks(b)
    n0 = {m: len(v) for m, v in b.polys.items()}
    nc = len(b.colliders)
    R = B.roof(b, X0, X1, Y0, Y1, L2, kind='hip', pitch=PITCH, overhang=OVER, mat='bld_roof_tiles', proj=ROOF_PROJ,
               fascia='bld_wood_paint', downpipes=[(sx * 3.95, Y0) for sx in (-1, 1)] + [(sx * 19.15, Y0) for sx in (-1, 1)] +
               [(sx * 19.15, Y1) for sx in (-1, 1)] + [(-4.3, Y1), (4.6, Y1)], damage=DM)
    del b.colliders[nc:]
    notch_roof(b, n0, -RIS, RIS, Y0 - RP + RT)
    roof_colliders(b, R)
    wall_top, ris_top = br.build_walls(R)
    br.dressings(wall_top, ris_top)
    br.pediment(R, ris_top)
    br.floors()
    br.partitions()
    br.stair()
    br.furniture()
    br.finishes()
    br.chimneys(R)
    if DM is not None:
        DM.finish(b)
        collapse_heaps(b)
        clip_colliders(b, bounds)
    return b, br, R


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    damaged = '--damaged' in argv
    b, br, R = build(damaged)
    check_doors(b, br)
    if '--dump' in argv:
        import json
        with open(argv[argv.index('--dump') + 1], 'w') as fh:
            json.dump({'colliders': [[s, list(c), list(h), yw] for (s, c, h, yw) in b.colliders],
                       'doors': [list(p) for p in b.doors], 'covers': [list(p) for p in b.covers],
                       'door_normals': [list(d) for d in br.door_normals]}, fh)
    out_path = argv[argv.index('--out') + 1] if '--out' in argv else None
    if '--no-export' in argv:
        objs, tris = B.build_meshes(b)
        print('TRIANGLES', sum(tris.values()))
        for m, n in sorted(tris.items(), key=lambda kv: -kv[1]):
            print(f'   {m:24s} {n:6d}')
    else:
        B.export(b, path=out_path, budget=25000)
    print('COLLIDERS', len(b.colliders), 'extent', [round(v, 2) for v in collider_bounds(b)])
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
