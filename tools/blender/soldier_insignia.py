"""Insignia for the 1939 soldiers: one small texture drawn here, laid on the clothes and helmets as decals.

Germany (Heer, 1939):
- Breast eagle above the right breast pocket: machine-woven silver-grey eagle on a dark green backing.
- Collar tabs (Kragenpatten): two light-grey bars (Litzen), each with a dark green centre stripe.
- M35 helmet: the national tricolour shield (black, white, red) on the right side, the army eagle on the left
  (both were still worn in September 1939; the tricolour was ordered off in March 1940).
- M34 side cap: the eagle on the front of the crown, the black-white-red cockade on the flap.
The eagles are drawn without the swastika (the real ones hold a wreath with it): a deliberate omission.

Poland (1939):
- Rogatywka: the crowned eagle cap badge (orzełek) on the front of the band, white metal.
- (The infantry collar patches are geometry in soldier.py; wz. 31 helmets carried no insignia as a rule.)

US Army (Omaha Beach, 6 June 1944):
- Division shoulder patch on the left sleeve: the 29th Infantry Division's blue-and-grey monad, or the 1st
  Infantry Division's red "1" on an olive-drab shield (Big Red One). Separate meshes, the game shows one.
- Rank on both sleeves: one chevron (private first class), three chevrons and a rocker (staff sergeant),
  olive drab on a dark blue backing.
- M1 helmet: the 29th Division's white stripe on the back, vertical for officers, horizontal for NCOs.

Germany (Heer, 1944): the M43 blouse keeps the breast eagle and the collar Litzen; a Gefreiter's chevron on
the left sleeve and an Unteroffizier's braid (Tresse) on the collar edge. M42 helmets carry no decals.

Pacific 1943 (the soldier_pacific.glb variants):
- US Marines: the eagle, globe and anchor with "USMC" stencilled in black on the left breast pocket of the
  P41 utility jacket; private first class (one chevron) and sergeant (three chevrons) on both sleeves.
- Japanese Special Naval Landing Force: the Navy's enlisted rank patch on the upper left sleeve, a yellow fouled
  anchor on a dark navy disc (seaman first class / leading seaman), with a cherry blossom above it and a
  wreath (petty officer). The helmet's brass anchor badge is geometry in soldier.py.

British Eighth Army (El Alamein, October 1942):
- The 51st (Highland) Division's sign on both upper sleeves: the red "HD" in a red ring on dark blue.
- Rank on both sleeves, pointing down as British chevrons do: one (lance corporal) or two (corporal), khaki
  worsted on the battledress.

Afrikakorps (1942): the tropical tunic's breast eagle and Litzen woven in blue-grey on tan; the Gefreiter /
Obergefreiter chevrons and the Unteroffizier's braid as on the 1944 soldiers.

All decals share the material 'insignia' (not tinted by the game): close soldiers get one extra draw call.
The decals are left out of the distant levels of detail (too small to see there).
"""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SIZE = 256

# sRGB colours
GREEN_DARK = (0.30, 0.36, 0.31, 1.0)     # backing of the breast eagle
COLLAR_GREEN = (0.36, 0.42, 0.37, 1.0)   # collar tab cloth (matches the collar)
THREAD = (0.6, 0.62, 0.58, 1.0)          # machine-woven grey thread (subdued on the field tunic)
SILVER = (0.86, 0.86, 0.83, 1.0)         # helmet decal, Polish white-metal badge
BLACK = (0.05, 0.05, 0.05, 1.0)
WHITE = (0.93, 0.93, 0.9, 1.0)
RED = (0.74, 0.1, 0.09, 1.0)

# Atlas regions in pixels (x0, y0, x1, y1), image origin bottom-left
R_BREAST = (0, 192, 128, 256)     # 2:1
R_LITZEN = (128, 192, 192, 224)   # 2:1
R_SHIELD = (192, 192, 256, 256)   # 1:1
R_EAGLE = (0, 128, 128, 192)      # 2:1, no backing
R_PL_EAGLE = (128, 128, 192, 192)  # 1:1
R_COCKADE = (192, 128, 224, 160)  # 1:1
R_US29 = (0, 64, 64, 128)         # 1:1
R_US1 = (64, 64, 128, 128)        # 1:1
R_SSGT = (128, 64, 192, 128)      # 1:1
R_PFC = (192, 96, 256, 128)       # 2:1
R_GEFR = (208, 64, 240, 96)       # 1:1
R_WHITE = (192, 64, 208, 80)      # 1:1
R_TRESSE = (0, 48, 64, 64)        # 4:1
R_OGEFR = (64, 16, 96, 48)        # 1:1
R_UK_LCPL = (96, 16, 160, 48)     # 2:1
R_UK_CPL = (160, 0, 208, 48)      # 1:1
R_UK_HD = (208, 0, 256, 48)       # 1:1
R_DAK_BREAST = (0, 0, 64, 32)     # 2:1
R_DAK_LITZEN = (96, 48, 128, 64)  # 2:1
UK_KHAKI = (0.74, 0.67, 0.48, 1.0)       # worsted chevron
UK_BACK = (0.36, 0.29, 0.18, 1.0)        # serge backing
HD_BLUE = (0.07, 0.10, 0.28, 1.0)
HD_RED = (0.70, 0.08, 0.07, 1.0)
DAK_TAN = (0.50, 0.42, 0.28, 1.0)
DAK_THREAD = (0.56, 0.62, 0.68, 1.0)     # blue-grey (the "tropical" weave)
US_BLUE = (0.08, 0.2, 0.45, 1.0)
US_GREY = (0.6, 0.6, 0.58, 1.0)
US_OD = (0.36, 0.34, 0.24, 1.0)
US_RED = (0.66, 0.08, 0.07, 1.0)
CHEV_KHAKI = (0.62, 0.56, 0.4, 1.0)
CHEV_BLUE = (0.07, 0.08, 0.16, 1.0)
FELDGRAU = (0.42, 0.44, 0.38, 1.0)
# Pacific 1943 (free corners of the atlas)
R_EGA = (96, 0, 160, 64)          # 1:1, USMC stencil
R_SGT = (160, 0, 224, 64)         # 1:1, three chevrons
R_JP_SEA = (224, 0, 256, 32)      # 1:1, IJN seaman's anchor patch
R_JP_PO = (224, 32, 256, 64)      # 1:1, IJN petty officer's patch
STENCIL = (0.03, 0.03, 0.03, 1.0)
IJN_NAVY = (0.06, 0.07, 0.12, 1.0)
IJN_GOLD = (0.85, 0.68, 0.22, 1.0)


def _mirror(pts):
    return [(-x, y) for x, y in reversed(pts)]


# German eagle, aspect-correct units: x in [-1, 1], y in [-0.5, 0.5]; it looks to its right (viewer's left)
_DE_WING = [(0.06, 0.17), (0.35, 0.27), (0.65, 0.33), (0.93, 0.4), (0.9, 0.3), (0.78, 0.29), (0.76, 0.18), (0.62, 0.2),
            (0.59, 0.07), (0.46, 0.11), (0.43, -0.02), (0.31, 0.03), (0.27, -0.11), (0.14, -0.05), (0.06, -0.08)]
DE_EAGLE = [
    ('poly', _DE_WING),
    ('poly', _mirror(_DE_WING)),
    ('poly', [(-0.1, 0.16), (0.1, 0.16), (0.12, 0.0), (0.08, -0.22), (-0.08, -0.22), (-0.12, 0.0)]),
    ('poly', [(-0.07, -0.2), (0.07, -0.2), (0.15, -0.42), (0.05, -0.37), (0.0, -0.45), (-0.05, -0.37), (-0.15, -0.42)]),
    ('poly', [(-0.08, 0.14), (0.06, 0.14), (0.03, 0.27), (-0.08, 0.27)]),
    ('circle', (-0.04, 0.25, 0.075)),
    ('poly', [(-0.09, 0.285), (-0.19, 0.23), (-0.09, 0.2)]),
]

# Polish crowned eagle (orzeł), x and y in [-1, 1]; wings raised, head to its right
_PL_WING = [(0.12, 0.25), (0.35, 0.65), (0.62, 0.85), (0.85, 0.82), (0.88, 0.55), (0.72, 0.52), (0.82, 0.3), (0.65, 0.28),
            (0.7, 0.08), (0.52, 0.06), (0.52, -0.12), (0.35, -0.08), (0.15, -0.15)]
_PL_LEG = [(0.12, -0.28), (0.22, -0.3), (0.44, -0.6), (0.34, -0.63)]
PL_EAGLE = [
    ('poly', _PL_WING),
    ('poly', _mirror(_PL_WING)),
    ('poly', _PL_LEG),
    ('poly', _mirror(_PL_LEG)),
    ('poly', [(-0.18, 0.3), (0.18, 0.3), (0.22, -0.1), (0.12, -0.45), (-0.12, -0.45), (-0.22, -0.1)]),
    ('poly', [(-0.12, -0.4), (0.12, -0.4), (0.3, -0.85), (0.1, -0.7), (0.0, -0.9), (-0.1, -0.7), (-0.3, -0.85)]),
    ('circle', (-0.06, 0.47, 0.14)),
    ('poly', [(-0.15, 0.5), (-0.32, 0.42), (-0.15, 0.37)]),
    ('poly', [(-0.21, 0.6), (0.1, 0.6), (0.12, 0.8), (0.04, 0.7), (-0.05, 0.86), (-0.13, 0.7), (-0.22, 0.8)]),
]


def _inside(shape, x, y):
    kind, g = shape
    if kind == 'circle':
        cx, cy, r = g
        return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
    inside = False
    j = len(g) - 1
    for i in range(len(g)):
        xi, yi = g[i]
        xj, yj = g[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _bounds(shape):
    kind, g = shape
    if kind == 'circle':
        cx, cy, r = g
        return cx - r, cy - r, cx + r, cy + r
    xs, ys = [p[0] for p in g], [p[1] for p in g]
    return min(xs), min(ys), max(xs), max(ys)


def _paint(px, region, box, layers):
    """Rasterises layers [(shapes, colour or fn(x, y)), ...] (later on top) into the region, 4x4 supersampled.
    box: (xmin, ymin, xmax, ymax) of the region in shape units."""
    x0, y0, x1, y1 = region
    bx0, by0, bx1, by1 = box
    sx, sy = (bx1 - bx0) / (x1 - x0), (by1 - by0) / (y1 - y0)
    flat = [(sh, col, _bounds(sh)) for shapes, col in layers for sh in shapes]
    S = 4
    for py in range(y0, y1):
        for pxl in range(x0, x1):
            acc = [0.0, 0.0, 0.0, 0.0]
            for j in range(S):
                for i in range(S):
                    x = bx0 + (pxl - x0 + (i + 0.5) / S) * sx
                    y = by0 + (py - y0 + (j + 0.5) / S) * sy
                    for sh, col, (ax, ay, cx, cy) in reversed(flat):
                        if ax <= x <= cx and ay <= y <= cy and _inside(sh, x, y):
                            c = col(x, y) if callable(col) else col
                            for k in range(3):
                                acc[k] += c[k] * c[3]
                            acc[3] += c[3]
                            break
            n = S * S
            k = (py * SIZE + pxl) * 4
            if acc[3] > 0:
                px[k:k + 4] = [acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3], acc[3] / n]


def atlas():
    """The insignia texture (256 x 256, alpha)."""
    img = bpy.data.images.get('insignia_atlas')
    if img:
        return img
    px = [0.0] * (SIZE * SIZE * 4)
    # breast eagle on its backing (aspect 2:1)
    backing = [('poly', [(-0.98, 0.47), (0.98, 0.47), (0.92, 0.12), (0.4, -0.2), (0.22, -0.48), (-0.22, -0.48), (-0.4, -0.2), (-0.92, 0.12)])]
    _paint(px, R_BREAST, (-1, -0.5, 1, 0.5), [(backing, GREEN_DARK), (DE_EAGLE, THREAD)])
    # helmet and cap eagle, no backing
    _paint(px, R_EAGLE, (-1, -0.5, 1, 0.5), [(DE_EAGLE, SILVER)])
    # collar tab: two Litzen with dark green centre stripes on the green cloth
    tab = [('poly', [(-0.96, 0.46), (0.96, 0.46), (0.96, -0.46), (-0.96, -0.46)])]
    bars = [('poly', [(-0.8, yc + 0.12), (0.72, yc + 0.12), (0.84, yc), (0.72, yc - 0.12), (-0.8, yc - 0.12)]) for yc in (0.21, -0.21)]
    stripes = [('poly', [(-0.74, yc + 0.03), (0.7, yc + 0.03), (0.7, yc - 0.03), (-0.74, yc - 0.03)]) for yc in (0.21, -0.21)]
    _paint(px, R_LITZEN, (-1, -0.5, 1, 0.5), [(tab, COLLAR_GREEN), (bars, THREAD), (stripes, COLLAR_GREEN)])
    # national tricolour shield: diagonal black, white, red bands
    shield = [('poly', [(-0.78, 0.86), (0.78, 0.86), (0.78, 0.1), (0.62, -0.42), (0.32, -0.76), (0.0, -0.93), (-0.32, -0.76), (-0.62, -0.42), (-0.78, 0.1)])]
    edge = [('poly', [(-0.86, 0.94), (0.86, 0.94), (0.86, 0.1), (0.69, -0.46), (0.36, -0.83), (0.0, -1.0), (-0.36, -0.83), (-0.69, -0.46), (-0.86, 0.1)])]

    def tricolour(x, y):
        s = (x - y) * 0.7071
        return BLACK if s < -0.3 else WHITE if s < 0.3 else RED
    _paint(px, R_SHIELD, (-1, -1, 1, 1), [(edge, (0.55, 0.55, 0.53, 1.0)), (shield, tricolour)])
    # cockade
    _paint(px, R_COCKADE, (-1, -1, 1, 1), [([('circle', (0, 0, 0.96))], BLACK), ([('circle', (0, 0, 0.68))], WHITE), ([('circle', (0, 0, 0.4))], RED)])
    # Polish eagle badge
    _paint(px, R_PL_EAGLE, (-1, -1, 1, 1), [(PL_EAGLE, SILVER)])
    # 29th Infantry Division: a circle split by an S-curve into blue (left) and grey (right), the monad
    def monad(x, y):  # left half blue, right half grey; the blue lobe bulges into the grey above, the grey below
        if x * x + (y - 0.45) ** 2 <= 0.2025:
            return US_BLUE
        if x * x + (y + 0.45) ** 2 <= 0.2025:
            return US_GREY
        return US_BLUE if x < 0 else US_GREY
    _paint(px, R_US29, (-1, -1, 1, 1), [([('circle', (0, 0, 0.98))], US_OD), ([('circle', (0, 0, 0.9))], monad)])
    # 1st Infantry Division: red "1" on an olive-drab shield
    shield1 = [('poly', [(-0.72, 0.95), (0.72, 0.95), (0.72, -0.2), (0.45, -0.65), (0.0, -0.98), (-0.45, -0.65), (-0.72, -0.2)])]
    one = [('poly', [(-0.05, 0.72), (0.14, 0.72), (0.14, -0.55), (-0.05, -0.55), (-0.05, 0.45), (-0.2, 0.35), (-0.2, 0.52)])]
    _paint(px, R_US1, (-1, -1, 1, 1), [(shield1, US_OD), (one, US_RED)])

    def chevron(yc, w=0.86, t=0.13, drop=0.42, up=True):
        k = 1 if up else -1
        return ('poly', [(-w, yc - k * drop), (0.0, yc), (w, yc - k * drop), (w, yc - k * (drop + t)), (0.0, yc - k * t), (-w, yc - k * (drop + t))])

    def rocker(yc, w=0.86, t=0.13, rise=0.32):
        pts = []
        for i in range(9):
            a = -1 + i / 4
            pts.append((a * w, yc + rise * (a * a) - rise))
        inner = [(x, y + t) for x, y in reversed(pts)]
        return ('poly', pts + inner)
    chev3 = [chevron(0.82 - i * 0.26) for i in range(3)]
    back3 = [chevron(0.86 - i * 0.26, t=0.21, w=0.92) for i in range(3)]
    rk = [rocker(-0.58)]
    rkb = [rocker(-0.62, t=0.21, w=0.92)]
    _paint(px, R_SSGT, (-1, -1, 1, 1), [(back3 + rkb, CHEV_BLUE), (chev3 + rk, CHEV_KHAKI)])
    _paint(px, R_PFC, (-1, -0.5, 1, 0.5), [([chevron(0.32, t=0.24, w=0.94, drop=0.5)], CHEV_BLUE), ([chevron(0.27, t=0.14, w=0.88, drop=0.46)], CHEV_KHAKI)])
    # German Gefreiter: a braid chevron pointing down on a field-grey triangle
    _paint(px, R_GEFR, (-1, -1, 1, 1), [([('poly', [(-0.95, 0.9), (0.95, 0.9), (0.0, -0.85)])], FELDGRAU),
                                         ([chevron(-0.6, t=0.28, w=0.82, drop=1.2, up=False)], THREAD)])
    # Obergefreiter: two nested braid chevrons pointing down on the same field-grey triangle
    _paint(px, R_OGEFR, (-1, -1, 1, 1), [([('poly', [(-0.95, 0.9), (0.95, 0.9), (0.0, -0.85)])], FELDGRAU),
                                          ([chevron(-0.66, t=0.22, w=0.82, drop=1.2, up=False),
                                            chevron(-0.2, t=0.22, w=0.55, drop=0.8, up=False)], THREAD)])
    _paint(px, R_WHITE, (-1, -1, 1, 1), [([('poly', [(-1, -1), (1, -1), (1, 1), (-1, 1)])], WHITE)])

    def tresse(x, y):  # woven silver-grey braid with a diamond pattern
        d = (abs(((x * 6) % 1.0) - 0.5) + abs(y)) < 0.45
        return (0.78, 0.78, 0.74, 1.0) if d else (0.6, 0.6, 0.57, 1.0)
    _paint(px, R_TRESSE, (-2, -0.5, 2, 0.5), [([('poly', [(-2, -0.5), (2, -0.5), (2, 0.5), (-2, 0.5)])], tresse)])
    # USMC eagle, globe and anchor stencil over "USMC" (box -1..1): the globe a ring with two parallels, the
    # anchor's shank and stock behind it, its arms below, the eagle's spread wings on top; block letters below
    ega = [('poly', [(-0.07, 0.62), (0.07, 0.62), (0.07, -0.35), (-0.07, -0.35)]),  # shank
           ('poly', [(-0.42, -0.22), (0.42, -0.22), (0.42, -0.30), (-0.42, -0.30)]),  # arms
           ('poly', [(-0.42, -0.22), (-0.30, -0.10), (-0.48, -0.16)]), ('poly', [(0.42, -0.22), (0.30, -0.10), (0.48, -0.16)]),
           ('poly', [(-0.30, 0.50), (0.30, 0.50), (0.30, 0.44), (-0.30, 0.44)]),  # stock
           ('poly', [(-0.62, 0.74), (-0.08, 0.60), (0.0, 0.70), (0.08, 0.60), (0.62, 0.74), (0.40, 0.60), (0.0, 0.56), (-0.40, 0.60)])]  # eagle
    ring = []
    for k in range(24):
        a0, a1 = k * math.tau / 24, (k + 1) * math.tau / 24
        ring.append(('poly', [(0.36 * math.cos(a0), 0.15 + 0.36 * math.sin(a0)), (0.36 * math.cos(a1), 0.15 + 0.36 * math.sin(a1)),
                              (0.28 * math.cos(a1), 0.15 + 0.28 * math.sin(a1)), (0.28 * math.cos(a0), 0.15 + 0.28 * math.sin(a0))]))
    ring += [('poly', [(-0.30, 0.23), (0.30, 0.23), (0.30, 0.19), (-0.30, 0.19)]), ('poly', [(-0.30, 0.07), (0.30, 0.07), (0.30, 0.03), (-0.30, 0.03)])]

    def block(x0, parts):  # letter strokes in a 0.36 x 0.36 cell from (x0, -0.96)
        return [('poly', [(x0 + a, -0.96 + b), (x0 + c, -0.96 + b), (x0 + c, -0.96 + d), (x0 + a, -0.96 + d)]) for a, b, c, d in parts]
    t = 0.07
    letters = (block(-0.90, [(0, 0, t, 0.36), (0.24 - t, 0, 0.24, 0.36), (0, 0, 0.24, t)])  # U
               + block(-0.48, [(0, 0, 0.24, t), (0.24 - t, 0, 0.24, 0.18), (0, 0.15, 0.24, 0.15 + t), (0, 0.15, t, 0.36), (0, 0.36 - t, 0.24, 0.36)])  # S
               + block(-0.06, [(0, 0, t, 0.36), (0.30 - t, 0, 0.30, 0.36), (0.12, 0.12, 0.12 + t, 0.36), (0, 0.36 - t, 0.30, 0.36)])  # M
               + block(0.42, [(0, 0, t, 0.36), (0, 0, 0.24, t), (0, 0.36 - t, 0.24, 0.36)]))  # C
    _paint(px, R_EGA, (-1, -1, 1, 1), [(ega + ring + letters, STENCIL)])
    # Sergeant: three chevrons (khaki on dark blue, as the US Army's)
    _paint(px, R_SGT, (-1, -1, 1, 1), [([chevron(0.62 - i * 0.3, t=0.21, w=0.92) for i in range(3)], CHEV_BLUE), ([chevron(0.58 - i * 0.3) for i in range(3)], CHEV_KHAKI)])
    # IJN rank patches: a gold fouled anchor on a dark navy disc; the petty officer's with a cherry blossom and a wreath
    anchor = [('poly', [(-0.07, 0.55), (0.07, 0.55), (0.07, -0.45), (-0.07, -0.45)]), ('poly', [(-0.34, 0.40), (0.34, 0.40), (0.34, 0.30), (-0.34, 0.30)]),
              ('poly', [(-0.50, -0.20), (-0.40, -0.25), (0.0, -0.55), (0.40, -0.25), (0.50, -0.20), (0.36, -0.42), (0.0, -0.66), (-0.36, -0.42)]),
              ('circle', (0.0, 0.62, 0.10))]
    _paint(px, R_JP_SEA, (-1, -1, 1, 1), [([('circle', (0, 0, 0.98))], IJN_NAVY), (anchor, IJN_GOLD)])
    small = [('poly', [(x * 0.6, y * 0.6 - 0.18) for x, y in sh[1]]) if sh[0] == 'poly' else ('circle', (sh[1][0] * 0.6, sh[1][1] * 0.6 - 0.18, sh[1][2] * 0.6)) for sh in anchor]
    blossom = [('circle', (0.16 * math.cos(math.radians(90 + k * 72)), 0.58 + 0.16 * math.sin(math.radians(90 + k * 72)), 0.12)) for k in range(5)]
    wreath = [('poly', [(sgn * (0.62 + 0.1 * math.sin(a)), 0.7 * math.cos(a) - 0.05), (sgn * (0.74 + 0.1 * math.sin(a)), 0.7 * math.cos(a) - 0.05),
                        (sgn * (0.74 + 0.1 * math.sin(a + 0.3)), 0.7 * math.cos(a + 0.3) - 0.05), (sgn * (0.62 + 0.1 * math.sin(a + 0.3)), 0.7 * math.cos(a + 0.3) - 0.05)])
              for sgn in (-1, 1) for a in [0.5 + 0.3 * i for i in range(7)]]
    _paint(px, R_JP_PO, (-1, -1, 1, 1), [([('circle', (0, 0, 0.98))], IJN_NAVY), (small + blossom + wreath, IJN_GOLD)])
    # British chevrons point down: one (lance corporal), two (corporal), khaki worsted on a serge backing
    _paint(px, R_UK_LCPL, (-1, -0.5, 1, 0.5), [([chevron(-0.30, t=0.30, w=0.96, drop=0.62, up=False)], UK_BACK),
                                               ([chevron(-0.36, t=0.18, w=0.88, drop=0.56, up=False)], UK_KHAKI)])
    _paint(px, R_UK_CPL, (-1, -1, 1, 1), [([chevron(-0.70, t=0.30, w=0.96, drop=0.62, up=False), chevron(-0.22, t=0.30, w=0.96, drop=0.62, up=False)], UK_BACK),
                                          ([chevron(-0.76, t=0.18, w=0.88, drop=0.56, up=False), chevron(-0.28, t=0.18, w=0.88, drop=0.56, up=False)], UK_KHAKI)])
    # 51st (Highland) Division: the red HD in a red ring on dark blue
    letters = [('poly', [(-0.56, -0.42), (-0.44, -0.42), (-0.44, 0.42), (-0.56, 0.42)]),  # H
               ('poly', [(-0.16, -0.42), (-0.04, -0.42), (-0.04, 0.42), (-0.16, 0.42)]),
               ('poly', [(-0.44, -0.06), (-0.16, -0.06), (-0.16, 0.06), (-0.44, 0.06)]),
               ('poly', [(0.06, -0.42), (0.18, -0.42), (0.18, 0.42), (0.06, 0.42)])]
    dbow = [(0.18 + 0.40 * math.cos(math.radians(a)) * 0.95, 0.42 * math.sin(math.radians(a))) for a in range(-90, 91, 15)]
    dbow_in = [(0.18 + 0.28 * math.cos(math.radians(a)) * 0.95, 0.30 * math.sin(math.radians(a))) for a in range(90, -91, -15)]
    _paint(px, R_UK_HD, (-1, -1, 1, 1), [([('circle', (0, 0, 0.98))], HD_RED), ([('circle', (0, 0, 0.84))], HD_BLUE),
                                         ([('poly', dbow + [(0.18, 0.42), (0.18, -0.42)])], HD_RED), ([('poly', dbow_in)], HD_BLUE),
                                         (letters, HD_RED)])
    # Afrikakorps: the breast eagle and Litzen in blue-grey on tan
    _paint(px, R_DAK_BREAST, (-1, -0.5, 1, 0.5), [(backing, DAK_TAN), (DE_EAGLE, DAK_THREAD)])
    _paint(px, R_DAK_LITZEN, (-1, -0.5, 1, 0.5), [(tab, DAK_TAN), (bars, DAK_THREAD), (stripes, DAK_TAN)])
    img = bpy.data.images.new('insignia_atlas', SIZE, SIZE, alpha=True)
    img.pixels = px
    img.pack()
    return img


def material():
    m = bpy.data.materials.get('insignia')
    if m:
        return m
    m = bpy.data.materials.new('insignia')
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = 0.75
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = atlas()
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    rnd = nt.nodes.new('ShaderNodeMath')  # alpha clip: the glTF exporter writes alphaMode MASK
    rnd.operation = 'ROUND'
    nt.links.new(t.outputs['Alpha'], rnd.inputs[0])
    nt.links.new(rnd.outputs[0], b.inputs['Alpha'])
    for attr, val in (('blend_method', 'CLIP'), ('surface_render_method', 'DITHERED')):
        try:
            setattr(m, attr, val)
        except (AttributeError, TypeError):
            pass
    return m


def _uv(region):
    x0, y0, x1, y1 = region
    return x0 / SIZE, y0 / SIZE, x1 / SIZE, y1 / SIZE


def decal(name, objs, origin, direction, w, h, region, up=Vector((0, 0, 1)), offset=0.0012, n=6):
    """A textured patch laid on the surface of objs: a grid in the plane facing `direction` (from the viewer
    toward the surface) round the ray from `origin`, every vertex projected onto the surface and lifted by
    `offset` along the surface normal, so it follows the curve of the cloth or helmet."""
    deps = bpy.context.evaluated_depsgraph_get()
    trees = []
    for o in objs:
        tb = bmesh.new()
        tb.from_object(o, deps)
        tb.transform(o.matrix_world)
        trees.append(BVHTree.FromBMesh(tb))
        tb.free()
    d = direction.normalized()
    right = d.cross(up).normalized()
    upv = right.cross(d).normalized()
    u0, v0, u1, v1 = _uv(region)

    def cast(p):
        best = None
        for tr in trees:
            hit = tr.ray_cast(p, d)
            if hit[0] is not None and (best is None or hit[3] < best[3]):
                best = hit
        return best
    centre = cast(origin)
    c_dist = centre[3] if centre else 0.1
    c_nrm = (centre[1] if centre[1].dot(d) < 0 else -centre[1]) if centre else -d
    verts, uvs = [], []
    for j in range(n + 1):
        for i in range(n + 1):
            s, t = i / n * 2 - 1, j / n * 2 - 1
            p = origin + right * (s * w / 2) + upv * (t * h / 2)
            best = cast(p)
            if best is None or abs(best[3] - c_dist) > 0.02:
                v = p + d * c_dist + c_nrm * offset  # off the edge of the part: stay in the centre's plane
            else:
                nrm = best[1] if best[1].dot(d) < 0 else -best[1]
                v = best[0] + nrm * offset
            verts.append(v)
            uvs.append((u0 + (s + 1) / 2 * (u1 - u0), v0 + (t + 1) / 2 * (v1 - v0)))
    faces = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            uvl.data[li].uv = uvs[me.loops[li].vertex_index]
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(material())
    return ob


def uniform_insignia(tunic, collar, J):
    """German breast eagle and collar tabs; returns [(object, 'skin')]."""
    parts = []
    cz = J['chest'].z
    eagle = decal('de_breast_eagle', [tunic], Vector((-0.085, J['chest'].y - 0.4, cz + 0.188)), Vector((0, 1, 0)), 0.092, 0.046, R_BREAST)
    parts.append((eagle, 'skin'))
    neck_z = J['neck'].z - 0.03
    for x in (-1, 1):
        d = Vector((-x * 0.5, 1, 0))
        o = Vector((x * 0.04, J['neck'].y - 0.08, neck_z + 0.022)) - d.normalized() * 0.3
        tab = decal(f'de_collar_tab{x}', [collar], o, d, 0.046, 0.023, R_LITZEN, offset=0.0009)
        parts.append((tab, 'skin'))
    return parts


def helmet_decals(hel, hy):
    """Tricolour shield (right side) and eagle (left side) on the M35; returns [(object, 'head')]."""
    shell = next(o for o, _ in hel if o.name == 'helmet_m35')
    z, y = 1.716, hy - 0.012
    shield = decal('helmet_m35_shield', [shell], Vector((-0.35, y, z)), Vector((1, 0, 0)), 0.04, 0.042, R_SHIELD)
    eagle = decal('helmet_m35_eagle', [shell], Vector((0.35, y, z)), Vector((-1, 0, 0)), 0.066, 0.033, R_EAGLE)
    return [(shield, 'head'), (eagle, 'head')]


def cap_badges(cp, hy, band_z, rb_z):
    """M34: eagle on the crown front, cockade on the flap. Rogatywka: the eagle on the band. [(object, 'head')]"""
    m34 = next(o for o, _ in cp if o.name == 'cap_de')
    flap = next(o for o, _ in cp if o.name == 'cap_de_flap')
    rog = next(o for o, _ in cp if o.name == 'cap_pl')
    out = []
    out.append((decal('cap_de_eagle', [m34], Vector((0, hy - 0.4, band_z + 0.042)), Vector((0, 1, 0)), 0.05, 0.025, R_EAGLE, offset=0.001), 'head'))
    out.append((decal('cap_de_cockade', [flap], Vector((0, hy - 0.4, band_z + 0.011)), Vector((0, 1, 0)), 0.014, 0.014, R_COCKADE, offset=0.001, n=3), 'head'))
    out.append((decal('cap_pl_eagle', [rog], Vector((0, hy - 0.4, rb_z + 0.018)), Vector((0, 1, 0)), 0.032, 0.032, R_PL_EAGLE, offset=0.0015), 'head'))
    return out


def uniform_insignia_de44(tunic, collar, J):
    """M43 blouse: breast eagle and Litzen as on the M36 (returned as [(object, 'skin')]) and the rank pieces
    the game switches per soldier: {'gefr' / 'ogefr': [(object, 'sleeve')], 'uffz': [(object, 'skin')]}."""
    parts = uniform_insignia(tunic, collar, J)
    for o, _ in parts:
        o.name = 'de44_' + o.name[3:]
    sh, el = J['shoulder.L'], J['elbow.L']
    mid = sh.lerp(el, 0.45)
    gefr = decal('de44_rank_gefr', [tunic], Vector((mid.x + 0.4, mid.y, mid.z)), Vector((-1, 0, 0)), 0.06, 0.06, R_GEFR, offset=0.0012)
    ogefr = decal('de44_rank_ogefr', [tunic], Vector((mid.x + 0.4, mid.y, mid.z)), Vector((-1, 0, 0)), 0.06, 0.06, R_OGEFR, offset=0.0012)
    neck_z = J['neck'].z - 0.03
    uffz = []
    for x in (-1, 1):
        d = Vector((-x * 0.5, 1, 0))
        o = Vector((x * 0.045, J['neck'].y - 0.08, neck_z + 0.008)) - d.normalized() * 0.3
        uffz.append((decal(f'de44_rank_uffz{x}', [collar], o, d, 0.07, 0.01, R_TRESSE, offset=0.0011, n=4), 'skin'))
    return parts, {'gefr': [(gefr, 'sleeve')], 'ogefr': [(ogefr, 'sleeve')], 'uffz': uffz}


def us_insignia(tunic, J):
    """Division patches (left shoulder) and rank chevrons (both sleeves): {'patch29', 'patch1', 'pfc', 'ssgt':
    [(object, 'sleeve')]}, each shown or hidden by the game."""
    out = {}
    sh, el = J['shoulder.L'], J['elbow.L']
    top = sh.lerp(el, 0.2)
    for key, reg, h in (('patch29', R_US29, 0.062), ('patch1', R_US1, 0.066)):
        out[key] = [(decal(f'us_{key}', [tunic], Vector((top.x + 0.4, top.y, top.z - 0.015)), Vector((-1, 0, 0)), h * (0.9 if key == 'patch1' else 1.0), h, reg, offset=0.0012), 'sleeve')]
    for key, reg, w, h, f in (('pfc', R_PFC, 0.075, 0.0375, 0.42), ('ssgt', R_SSGT, 0.075, 0.075, 0.5)):
        items = []
        for s, x in (('L', 1), ('R', -1)):
            a, b = J[f'shoulder.{s}'], J[f'elbow.{s}']
            m = a.lerp(b, f)
            items.append((decal(f'us_rank_{key}{s}', [tunic], Vector((m.x + x * 0.4, m.y, m.z)), Vector((-x, 0, 0)), w, h, reg, offset=0.0012), 'sleeve'))
        out[key] = items
    return out


def m1_stripes(shell, hy):
    """29th Division helmet markings on the back of the M1: vertical white stripe (officers), horizontal (NCOs)."""
    v = decal('helmet_m1_off', [shell], Vector((0, hy + 0.4, 1.715)), Vector((0, -1, 0)), 0.02, 0.075, R_WHITE, offset=0.0012)
    h = decal('helmet_m1_nco', [shell], Vector((0, hy + 0.4, 1.70)), Vector((0, -1, 0)), 0.08, 0.02, R_WHITE, offset=0.0012)
    return v, h


def usmc_ega(pocket, J):
    """The USMC stencil on the left breast pocket of the P41 utility jacket: [(object, 'skin')]."""
    cz = J['chest'].z
    return [(decal('usmc_ega', [pocket], Vector((0.085, J['chest'].y - 0.4, cz + 0.07)), Vector((0, 1, 0)), 0.06, 0.06, R_EGA, offset=0.0010), 'skin')]


def usmc_ranks(tunic, J):
    """Marine chevrons on both sleeves: {'pfc': one chevron, 'sgt': three}, [(object, 'sleeve')] each."""
    out = {}
    for key, reg, w, h, f in (('pfc', R_PFC, 0.075, 0.0375, 0.42), ('sgt', R_SGT, 0.075, 0.075, 0.48)):
        items = []
        for s, x in (('L', 1), ('R', -1)):
            a, b = J[f'shoulder.{s}'], J[f'elbow.{s}']
            m = a.lerp(b, f)
            items.append((decal(f'usmc_rank_{key}{s}', [tunic], Vector((m.x + x * 0.4, m.y, m.z)), Vector((-x, 0, 0)), w, h, reg, offset=0.0012), 'sleeve'))
        out[key] = items
    return out


def jp_ranks(tunic, J):
    """IJN enlisted rank patch on the upper left sleeve: {'sea': seaman first class / leading seaman, 'po': petty
    officer}, [(object, 'sleeve')] each."""
    sh, el = J['shoulder.L'], J['elbow.L']
    m = sh.lerp(el, 0.4)
    return {key: [(decal(f'jp_rank_{key}', [tunic], Vector((m.x + 0.4, m.y, m.z)), Vector((-1, 0, 0)), 0.05, 0.05, reg, offset=0.0012), 'sleeve')]
            for key, reg in (('sea', R_JP_SEA), ('po', R_JP_PO))}


def uk_insignia(tunic, J):
    """British: the 51st (Highland) Division's sign on both upper sleeves and the rank chevrons on both sleeves:
    {'patch_hd', 'lcpl', 'cpl': [(object, 'sleeve')]}, each shown or hidden by the game."""
    out = {'patch_hd': [], 'lcpl': [], 'cpl': []}
    for s, x in (('L', 1), ('R', -1)):
        a, b = J[f'shoulder.{s}'], J[f'elbow.{s}']
        top = a.lerp(b, 0.16)
        out['patch_hd'].append((decal(f'uk_patch_hd{s}', [tunic], Vector((top.x + x * 0.4, top.y, top.z - 0.012)), Vector((-x, 0, 0)), 0.05, 0.05, R_UK_HD, offset=0.0012), 'sleeve'))
        m = a.lerp(b, 0.5)
        out['lcpl'].append((decal(f'uk_rank_lcpl{s}', [tunic], Vector((m.x + x * 0.4, m.y, m.z)), Vector((-x, 0, 0)), 0.075, 0.0375, R_UK_LCPL, offset=0.0012), 'sleeve'))
        out['cpl'].append((decal(f'uk_rank_cpl{s}', [tunic], Vector((m.x + x * 0.4, m.y, m.z - 0.01)), Vector((-x, 0, 0)), 0.075, 0.075, R_UK_CPL, offset=0.0012), 'sleeve'))
    return out


def uniform_insignia_dak(tunic, collar, J):
    """Tropical tunic: blue-grey on tan breast eagle and Litzen ([(object, 'skin')]) and the rank pieces as on the 1944
    blouse ({'gefr' / 'ogefr': [(object, 'sleeve')], 'uffz': [(object, 'skin')]})."""
    parts, ranks = uniform_insignia_de44(tunic, collar, J)
    for o, _ in parts:
        o.name = 'dak_' + o.name[5:]
        lo = 'R_DAK_BREAST' if 'eagle' in o.name else 'R_DAK_LITZEN'
        src = R_BREAST if lo == 'R_DAK_BREAST' else R_LITZEN
        dst = R_DAK_BREAST if lo == 'R_DAK_BREAST' else R_DAK_LITZEN
        su0, sv0, su1, sv1 = _uv(src)
        du0, dv0, du1, dv1 = _uv(dst)
        uvl = o.data.uv_layers['UVMap']
        for d in uvl.data:
            u = (d.uv[0] - su0) / (su1 - su0)
            v = (d.uv[1] - sv0) / (sv1 - sv0)
            d.uv = (du0 + u * (du1 - du0), dv0 + v * (dv1 - dv0))
    out = {}
    for k, items in ranks.items():
        for o, _ in items:
            o.name = 'dak_' + o.name[5:]
        out[k] = items
    return parts, out
