"""Building kit for the game (contract: docs/ASSET_PIPELINE.md, section "Buildings").

Usage from a building script (tools/blender/buildings/<id>.py):

    import building_lib as B
    b = B.Building('pl_townhouse')             # resets the scene
    sh = b.shell(B.Shell(...))                 # walls with openings, floors, stairs, roof (from a small spec)
    ...                                        # extras: furniture, signs, porches, balconies
    b.export()                                 # public/models/buildings/<id>.glb + triangle count

Run the library itself to (re)generate the shared texture library and a swatch sheet:

    blender -b --factory-startup --python tools/blender/building_lib.py -- textures [--force] [names...]
    blender -b --factory-startup --python tools/blender/building_lib.py -- swatches <out.png>

Frame (Blender): metres, Z up, origin at the ground-floor floor level in the middle of the footprint, the
street facade (main door) faces -Y. glTF export with export_yup maps (x, y, z) -> (x, z, -y), so the
front faces +Z in the game's building frame.

Materials
---------
One shared library (MATERIALS below). Every building uses these names and nothing else, because the game
merges all meshes with the same material name across a map into one batch and keeps the first loaded
material of each name. The textures are generated procedurally (numpy, periodic noise, fixed seeds, so
every run gives the same images), saved once as JPEG in public/models/buildings/tex/ and referenced by
URI from every building glb (the glb itself only carries geometry), so a map downloads each texture once.
UVs are world-space (building frame) planar projections per face: U runs horizontally along the face,
V up the face (up-slope on roofs), scaled by the material's `period` (metres per texture repeat).

Kit API (all lengths in metres, building frame unless a frame F is given)
-------------------------------------------------------------------------
Building(id, seed)                      scene reset + accumulators (b.poly/fpoly/box/obox/cyl/prism/ring/
                                        panel_grid/region for raw geometry, b.col/door_marker/cover for data)
Frame(origin, yaw)                      placement frame; walls return theirs (x along the wall, y inward)
shell(b, spec)                          rectangular building from a small spec (see its docstring): walls
                                        with openings and fittings, plinth, string courses, quoins, cornice,
                                        floors with stair holes, roof (gable/hip/mansard/mansard_hip/shed),
                                        gables, chimneys, log-house corners, damaged variant
wall / partition / interior_door        walls with openings (grid cut, reveals, colliders), inner walls
window / door / shop_window / shopfront / lintel / text
stairs / balustrade / slab / steps / balcony / chimney / roof / sweep (CORNICE, STRING profiles)
table / chair / bed / wardrobe / tiled_stove / kitchen_range / counter / shelves / bench / rubble
export(b, path=None, budget=None)       meshes per material + empties -> glb, prints triangle counts
previews(b, outdir, size=(w, d, h), interiors=[(name, loc, target)], levels=[...], only={...})

Game data (empties)
-------------------
COL_<surface>_<n>  cube empty, scale = half extents, yaw only. Generated from the same spec as the visible
                   geometry: wall pieces around openings, glass in windows, floor slabs around stair
                   holes, every stair step, balustrades, roof (stepped bands), chimneys, furniture.
DOOR_<n>           middle of each ground-floor doorway to the outside, at floor level (nav grid stays open).
COVER_<n>          firing positions inside at windows, at floor level.
"""
import math
import os
import struct
import sys
import json

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = r'C:\Claude\Random\ww2'  # DEV-ONLY
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'buildings')
TEX_DIR = os.path.join(OUT_DIR, 'tex')
TEX_URI = 'tex/'


# ================================================================================================
# 1. Procedural tiling textures (numpy). All functions return arrays indexed [row, col] with row 0 at
#    the BOTTOM of the image (v = 0), which is Blender's pixel order. Everything is periodic.
# ================================================================================================
def _rng(seed):
    return np.random.default_rng(seed)


def _hash(a, seed=0):
    """Deterministic pseudo-random 0..1 per integer id (array)."""
    x = (np.asarray(a, dtype=np.int64) * 374761393 + seed * 668265263) & 0xFFFFFFFF
    x = ((x ^ (x >> 13)) * 1274126177) & 0xFFFFFFFF
    x = x ^ (x >> 16)
    return (x & 0xFFFFFF).astype(np.float32) / float(0xFFFFFF)


def _grid(n):
    """Pixel-centre coordinates u, v in [0, 1) (v up)."""
    c = (np.arange(n, dtype=np.float32) + 0.5) / n
    u, v = np.meshgrid(c, c)
    return u, v


def noise_at(u, v, cx, cy, seed):
    """Periodic value noise (quintic) at texture coords u, v (any shape, wrapped to [0,1)) on a cx*cy
    lattice. 0..1."""
    g = _rng(seed).random((cy, cx)).astype(np.float32)
    x = np.mod(u, 1.0) * cx
    y = np.mod(v, 1.0) * cy
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    fx = x - x0
    fy = y - y0
    x0 %= cx
    y0 %= cy
    x1 = (x0 + 1) % cx
    y1 = (y0 + 1) % cy
    sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    a = g[y0, x0]
    b = g[y0, x1]
    c = g[y1, x0]
    d = g[y1, x1]
    top = a + (b - a) * sx
    bot = c + (d - c) * sx
    return top + (bot - top) * sy


def fbm(u, v, cells, octaves, seed, aniso=(1, 1), gain=0.5):
    """Fractal sum of periodic value noise, normalised to about 0..1 (mean 0.5)."""
    tot = np.zeros_like(u)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        k = 2 ** o
        tot += amp * noise_at(u, v, max(1, int(cells * aniso[0] * k)), max(1, int(cells * aniso[1] * k)), seed + 17 * o)
        norm += amp
        amp *= gain
    return tot / norm


def worley(u, v, gx, gy, seed, jitter=0.9):
    """Periodic cellular noise on a jittered gx*gy grid. Returns (F1, F2, cell id) with distances in cell
    units."""
    rng = _rng(seed)
    jx = (0.5 + (rng.random((gy, gx)) - 0.5) * jitter).astype(np.float32)
    jy = (0.5 + (rng.random((gy, gx)) - 0.5) * jitter).astype(np.float32)
    x = np.mod(u, 1.0) * gx
    y = np.mod(v, 1.0) * gy
    ci = np.floor(x).astype(np.int32)
    cj = np.floor(y).astype(np.int32)
    f1 = np.full(u.shape, 9.0, np.float32)
    f2 = np.full(u.shape, 9.0, np.float32)
    cid = np.zeros(u.shape, np.int32)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            ni = (ci + di) % gx
            nj = (cj + dj) % gy
            px = ci + di + jx[nj, ni]
            py = cj + dj + jy[nj, ni]
            d = np.sqrt((x - px) ** 2 + (y - py) ** 2)
            closer = d < f1
            f2 = np.where(closer, f1, np.minimum(f2, d))
            cid = np.where(closer, nj * gx + ni, cid)
            f1 = np.where(closer, d, f1)
    return f1, f2, cid


def blur(a, sigma_px):
    """Periodic Gaussian blur (FFT)."""
    n0, n1 = a.shape
    f0 = np.fft.fftfreq(n0)[:, None]
    f1 = np.fft.fftfreq(n1)[None, :]
    k = np.exp(-2 * (math.pi ** 2) * (sigma_px ** 2) * (f0 ** 2 + f1 ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k)).astype(np.float32)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    if t.ndim == 2 and np.ndim(a) >= 2 and np.shape(a)[-1] == 3:
        t = t[..., None]
    elif t.ndim == 2 and np.ndim(b) >= 2 and np.shape(b)[-1] == 3:
        t = t[..., None]
    return np.asarray(a, dtype=np.float32) * (1 - t) + np.asarray(b, dtype=np.float32) * t


def rgb(h):
    """'#rrggbb' -> sRGB float triple."""
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32)


def tint(col, k):
    """Scale an sRGB colour array (..., 3) by k (..., ) per pixel."""
    return col * np.asarray(k, np.float32)[..., None]


def normal_map(h, period, strength=1.0):
    """Tangent-space normal map (OpenGL, +Y = +V) from a height field in metres."""
    n = h.shape[0]
    px = period / n
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) / (2 * px)
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) / (2 * px)
    nx, ny, nz = -dx * strength, -dy * strength, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / ln * 0.5 + 0.5, ny / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], axis=-1).astype(np.float32)


# ---- shared pattern helpers --------------------------------------------------------------------
def flemish(um, vm, course=0.0769, module=0.40, stretcher=0.27, joint=0.011):
    """Flemish bond in metres (u, v): each course alternates stretcher (25 cm) and header (12 cm);
    every other course is shifted by half a module so each header sits on the middle of a stretcher.
    Returns (edge distance in m (<0 = mortar), brick id, is_header, local x, local y)."""
    c = np.floor(vm / course).astype(np.int32)
    ly = vm - c * course
    uu = um + (c % 2) * (module / 2)
    m = np.floor(uu / module).astype(np.int32)
    p = uu - m * module
    header = p >= stretcher
    lx = np.where(header, p - stretcher, p)
    ln = np.where(header, module - stretcher, stretcher)
    ex = np.minimum(lx - joint / 2, ln - joint / 2 - lx)
    ey = np.minimum(ly - joint / 2, course - joint / 2 - ly)
    edge = np.minimum(ex, ey)
    bid = (c * 4099 + m * 2 + header.astype(np.int32)).astype(np.int64)
    return edge, bid, header, lx, ly


def brick_field(um, vm, uu, vv, seed, base='#8c3b29', var=1.0, dark_headers=0.0, mortar='#b3a994', period=2.0):
    """Colour, height (m) and roughness of red brickwork in Flemish bond. um, vm: metres; uu, vv:
    texture coordinates 0..1 (for periodic noise)."""
    edge, bid, header, lx, ly = flemish(um, vm)
    r0 = _hash(bid, seed)
    r1 = _hash(bid, seed + 1)
    r2 = _hash(bid, seed + 2)
    b = rgb(base)
    col = np.empty(um.shape + (3,), np.float32)
    k = 0.82 + 0.34 * r0 * var
    col[:] = b
    col = tint(col, k)
    # hue drift: some bricks more orange, some more purple-brown
    col[..., 0] *= 1 + (r1 - 0.5) * 0.16 * var
    col[..., 1] *= 1 + (r1 - 0.5) * 0.22 * var
    col[..., 2] *= 1 + (r2 - 0.5) * 0.2 * var
    over = (r2 > 0.975) | (header & (r0 < dark_headers))
    col = np.where(over[..., None], tint(col, 0.68) * np.array([0.92, 0.95, 1.05], np.float32), col)
    # surface: sandy grain, fire marks, chipped arrises
    grain = fbm(uu, vv, 64, 4, seed + 5)
    fine = noise_at(uu, vv, 512, 512, seed + 6)
    blot = fbm(uu, vv, 40, 3, seed + 9)
    col = tint(col, 0.86 + 0.2 * grain + 0.1 * (fine - 0.5) + 0.12 * (blot - 0.5))
    # slightly darker, burnt arrises
    col = tint(col, 1 - 0.12 * (1 - smooth(0.0, 0.006, edge)))
    chip = fbm(uu, vv, 24, 3, seed + 7)
    edge2 = edge - (chip - 0.45) * 0.006
    m = rgb(mortar)
    mcol = tint(np.broadcast_to(m, col.shape).copy(), 0.85 + 0.25 * fbm(uu, vv, 48, 3, seed + 8))
    mmask = smooth(0.0, 0.0018, edge2)
    out = mix(mcol, col, mmask)
    h = -0.007 * (1 - smooth(-0.001, 0.0025, edge2)) + 0.0012 * (grain - 0.5) + 0.0004 * (fine - 0.5)
    rough = 0.8 + 0.1 * grain
    rough = np.where(mmask < 0.5, 0.93, rough)
    return out, h.astype(np.float32), rough.astype(np.float32), mmask


def blobs(uu, vv, count, rmin, rmax, seed, warp=0.35):
    """Periodic irregular blob mask (0..1 inside) of `count` patches, radii in texture units."""
    rng = _rng(seed)
    w = fbm(uu, vv, 8, 4, seed + 1)
    w2 = fbm(uu, vv, 8, 4, seed + 2)
    out = np.zeros_like(uu)
    for _ in range(count):
        cx, cy = rng.random(), rng.random()
        r = rmin + (rmax - rmin) * rng.random()
        ax = 0.7 + 0.6 * rng.random()
        du = (uu - cx + 0.5) % 1.0 - 0.5
        dv = (vv - cy + 0.5) % 1.0 - 0.5
        du = du + (w - 0.5) * r * warp * 2
        dv = dv + (w2 - 0.5) * r * warp * 2
        d = np.sqrt((du * ax) ** 2 + (dv / ax) ** 2) / r
        out = np.maximum(out, 1 - d)
    return np.clip(out, 0, 1)


# ---- materials ---------------------------------------------------------------------------------
def tex_brick(n, period, seed, dark=False):
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    if dark:
        col, h, rough, _ = brick_field(um, vm, uu, vv, seed, base='#5e2c22', var=1.1, dark_headers=0.35, mortar='#8f877a')
        soot = fbm(uu, vv, 3, 4, seed + 30)
        col = tint(col, 0.8 + 0.3 * soot)
    else:
        col, h, rough, _ = brick_field(um, vm, uu, vv, seed, base='#8e3d2a', var=1.0, dark_headers=0.06)
        dirt = fbm(uu, vv, 4, 4, seed + 30)
        col = tint(col, 0.86 + 0.24 * dirt)
    return col, h, rough


PLASTER = {
    'ochre': '#c9a25e',
    'cream': '#ddd0ad',
    'grey': '#a9a69d',
    'white': '#e4e0d4',
}


def tex_plaster(n, period, seed, color):
    uu, vv = _grid(n)
    base = rgb(color)
    col = np.empty(uu.shape + (3,), np.float32)
    col[:] = base
    mott = fbm(uu, vv, 4, 5, seed)
    trowel = fbm(uu, vv, 10, 3, seed + 1, aniso=(1.6, 1))
    grain = noise_at(uu, vv, 700, 700, seed + 2)
    grain2 = fbm(uu, vv, 160, 2, seed + 3)
    col = tint(col, 0.9 + 0.16 * mott + 0.05 * (trowel - 0.5) + 0.06 * (grain - 0.5) + 0.05 * (grain2 - 0.5))
    # rain streaks (long vertical), dirt patches and a faint greenish damp tone
    streak = fbm(uu, vv, 4, 4, seed + 4, aniso=(3, 0.5), gain=0.45)
    streak = smooth(0.55, 0.8, streak)
    dirt = smooth(0.42, 0.82, fbm(uu, vv, 3, 5, seed + 5))
    stain = np.clip(0.45 * streak + 0.6 * dirt, 0, 1)
    dirty = tint(col, 0.8) * np.array([0.96, 0.97, 0.93], np.float32)
    col = mix(col, dirty, stain * 0.5)
    # old repairs: patches of slightly different (fresher or greyer) plaster
    rep = smooth(0.62, 0.68, fbm(uu, vv, 5, 4, seed + 10))
    col = mix(col, tint(col, 1.05) * np.array([1.0, 0.99, 0.97], np.float32), rep * 0.5)
    # spalls: plaster fallen off, base coat visible at the rim and brick in the middle
    sp = blobs(uu, vv, 1, 0.02, 0.03, seed + 6, warp=0.55)
    rim = smooth(0.0, 0.08, sp)
    core = smooth(0.18, 0.3, sp)
    um, vm = uu * period, vv * period
    bcol, bh, br, _ = brick_field(um, vm, uu, vv, seed + 7, base='#8a4130', var=0.8, mortar='#a59a86')
    coat = tint(np.broadcast_to(rgb('#8f8a80'), col.shape).copy(), 0.8 + 0.35 * fbm(uu, vv, 90, 3, seed + 8))
    col = mix(col, coat, rim)
    col = mix(col, bcol, core)
    # darker halo just around the spall (dirt collects at the broken edge)
    halo = smooth(0.0, 0.05, sp) * (1 - rim)
    col = tint(col, 1 - 0.15 * halo)
    h = 0.0006 * (trowel - 0.5) + 0.00025 * (grain - 0.5) + 0.0003 * (grain2 - 0.5)
    h = h - 0.009 * rim - 0.006 * core + core * bh + rim * (1 - core) * 0.002 * (fbm(uu, vv, 90, 3, seed + 9) - 0.5)
    rough = 0.9 + 0.06 * (grain2 - 0.5)
    rough = mix(rough, br, core)
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_stone(n, period, seed):
    """Squared granite / fieldstone ashlar of a plinth: courses 22-35 cm, blocks 30-80 cm."""
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    rng = _rng(seed)
    heights = []
    tot = 0.0
    while tot < period - 0.4:
        hh = 0.22 + 0.13 * rng.random()
        heights.append(hh)
        tot += hh
    heights.append(period - tot)
    edges_v = np.cumsum([0.0] + heights)
    row = np.clip(np.searchsorted(edges_v, vm, side='right') - 1, 0, len(heights) - 1)
    ly = vm - edges_v[row]
    rh = np.array(heights, np.float32)[row]
    # per row: block lengths summing to the period, with a random start offset
    edge = np.zeros_like(um)
    bid = np.zeros(um.shape, np.int64)
    lx_all = np.zeros_like(um)
    ln_all = np.ones_like(um)
    for r in range(len(heights)):
        lens = []
        t = 0.0
        while t < period - 0.9:
            ln = 0.32 + 0.48 * rng.random()
            lens.append(ln)
            t += ln
        rest = period - t
        if rest < 0.3:
            lens[-1] += rest
        else:
            lens.append(rest)
        off = rng.random() * period
        cut = np.cumsum([0.0] + lens)
        sel = row == r
        uo = np.mod(um[sel] + off, period)
        k = np.clip(np.searchsorted(cut, uo, side='right') - 1, 0, len(lens) - 1)
        lx = uo - cut[k]
        ln = np.array(lens, np.float32)[k]
        lx_all[sel] = lx
        ln_all[sel] = ln
        bid[sel] = r * 101 + k
    j = 0.014
    ex = np.minimum(lx_all - j / 2, ln_all - j / 2 - lx_all)
    ey = np.minimum(ly - j / 2, rh - j / 2 - ly)
    edge = np.minimum(ex, ey)
    rough_edge = fbm(uu, vv, 20, 4, seed + 3)
    edge = edge - (rough_edge - 0.5) * 0.02
    r0 = _hash(bid, seed)
    r1 = _hash(bid, seed + 1)
    base = mix(rgb('#8a8680'), rgb('#9a8a7c'), r1[..., None])
    col = tint(np.broadcast_to(base, um.shape + (3,)).copy(), 0.72 + 0.4 * r0)
    speck = noise_at(uu, vv, 600, 600, seed + 4)
    speck2 = noise_at(uu, vv, 900, 900, seed + 5)
    col = tint(col, 1 + 0.25 * (smooth(0.66, 0.82, speck) * 0.6 - smooth(0.7, 0.86, speck2) * 0.7))
    mot = fbm(uu, vv, 8, 4, seed + 6)
    col = tint(col, 0.85 + 0.3 * mot)
    mor = tint(np.broadcast_to(rgb('#a29a8c'), col.shape).copy(), 0.8 + 0.3 * fbm(uu, vv, 40, 3, seed + 7))
    m = smooth(0.0, 0.004, edge)
    col = mix(mor, col, m)
    # pitched (domed) faces
    dome = np.clip(edge / 0.06, 0, 1) ** 0.5
    col = tint(col, 0.75 + 0.25 * dome)
    bump = fbm(uu, vv, 24, 5, seed + 8)
    h = 0.012 * dome * (0.7 + 0.6 * bump) - 0.006 * (1 - m)
    dirt = smooth(0.5, 0.8, fbm(uu, vv, 4, 4, seed + 9))
    col = tint(col, 1 - 0.25 * dirt)
    rough = 0.82 + 0.12 * bump
    return col, h.astype(np.float32), rough.astype(np.float32)


def _shingle_rows(uu, vv, period, rows, tiles_per_row, bulge, seed, stagger=True, widths=None):
    """Overlapping roof units (tiles/shingles) in rows; the row above covers the one below. Returns the
    visible unit's row, index, local coords and its id. v is up-slope; the exposed bottom end of each
    unit (tip) is at row * gauge, rounded down by `bulge` at the middle when bulge > 0."""
    g = period / rows
    um, vm = uu * period, vv * period
    out = {}

    def unit(k):
        k = k.astype(np.int32)
        kk = np.mod(k, rows)
        if widths is None:
            w = period / tiles_per_row
            off = (kk % 2) * w / 2 if stagger else 0.0
            uo = np.mod(um - off, period)
            i = np.floor(uo / w).astype(np.int32)
            uc = off + (i + 0.5) * w
            t = (np.mod(um - uc + period / 2, period) - period / 2) / (w / 2)
            wid = np.full(um.shape, w, np.float32)
        else:
            # irregular widths per row (shingles): widths[row] = list of widths summing to period, plus offset
            i = np.zeros(um.shape, np.int32)
            t = np.zeros_like(um)
            wid = np.ones_like(um)
            for r in range(rows):
                ws, off = widths[r]
                cut = np.cumsum([0.0] + ws)
                sel = kk == r
                uo = np.mod(um[sel] - off, period)
                ii = np.clip(np.searchsorted(cut, uo, side='right') - 1, 0, len(ws) - 1)
                wd = np.array(ws, np.float32)[ii]
                i[sel] = ii
                wid[sel] = wd
                t[sel] = (uo - cut[ii] - wd / 2) / (wd / 2)
        tip = k * g - bulge * (1 - np.clip(t, -1, 1) ** 2)
        return kk, i, t, tip, wid

    k = np.floor((vm + bulge) / g)
    kk, i, t, tip, wid = unit(k)
    below = vm < tip
    k2 = np.where(below, k - 1, k)
    kk, i, t, tip, wid = unit(k2)
    # distance above the tip (exposed length) and to the covering row's tip
    above = vm - tip
    kn, iN, tN, tipN, _ = unit(k2 + 1)
    under = tipN - vm  # distance below the next row's tip
    out.update(row=kk, idx=i, t=t, above=above, under=under, wid=wid, gauge=g, id=(kk * 977 + i).astype(np.int64))
    return out


def tex_roof_tiles(n, period, seed):
    """Karpiowka (beaver-tail) clay tiles, 18 cm wide, staggered rows (scale pattern), rounded ends."""
    uu, vv = _grid(n)
    per = int(round(period / 0.18))
    rows = 2 * int(round(period / 0.27))
    s = _shingle_rows(uu, vv, period, rows, per, bulge=0.038, seed=seed)
    tid = s['id']
    r0, r1, r2 = _hash(tid, seed), _hash(tid, seed + 1), _hash(tid, seed + 2)
    base = mix(rgb('#90432f'), rgb('#7c3d2b'), r1[..., None])
    col = tint(base * np.ones(uu.shape + (3,), np.float32), 0.9 + 0.13 * r0)
    col = np.where((r2 > 0.985)[..., None], tint(col, 0.88), col)
    # large soft patches (weathering, replaced tiles) so the repeat does not read as a lattice
    col = tint(col, 0.9 + 0.2 * fbm(uu, vv, 2, 4, seed + 9))
    grain = fbm(uu, vv, 80, 3, seed + 3)
    col = tint(col, 0.9 + 0.2 * grain)
    # weathering: dirt washes down from the covering tile, lichen spots
    g = s['gauge']
    wet = smooth(0.0, g * 0.9, s['above'])
    col = tint(col, 1 - 0.12 * wet)
    lich = smooth(0.7, 0.82, fbm(uu, vv, 18, 4, seed + 4)) * smooth(0.45, 0.75, fbm(uu, vv, 3, 3, seed + 5))
    col = mix(col, rgb('#6f6a4c'), lich * 0.45)
    col = col * np.array([0.95, 0.93, 0.95], np.float32)
    soot = fbm(uu, vv, 3, 4, seed + 6)
    col = tint(col, 0.86 + 0.22 * soot)
    # shadow line under the next tile's tip and the gap between neighbours
    shade = 1 - smooth(0.0, 0.018, s['under'])
    side = smooth(0.9, 0.99, np.abs(s['t']))
    col = tint(col, 1 - 0.32 * shade - 0.35 * side)
    # height: each tile lies tilted (raised at its tip), drops at the tip edge
    th = 0.013
    h = th * (1 - np.clip(s['above'] / (g + 0.04), 0, 1)) * 0.9 + 0.0006 * (grain - 0.5)
    h = h - 0.004 * side - 0.003 * smooth(0.0, 0.006, -(s['above'] - 0.003)) * 0
    h = h + 0.0015 * (r0 - 0.5)
    rough = 0.78 + 0.12 * grain + 0.1 * lich
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_shingle(n, period, seed):
    """Split wood shingles (gont), 8-15 cm wide, 20 cm exposure, weathered silver-grey."""
    uu, vv = _grid(n)
    rows = 5
    rng = _rng(seed)
    widths = []
    for r in range(rows):
        ws, t = [], 0.0
        while t < period - 0.2:
            w = 0.08 + 0.07 * rng.random()
            ws.append(w)
            t += w
        ws.append(period - t)
        widths.append((ws, rng.random() * period))
    s = _shingle_rows(uu, vv, period, rows, 0, bulge=0.0, seed=seed, widths=widths)
    tid = s['id']
    r0, r1 = _hash(tid, seed), _hash(tid, seed + 1)
    base = mix(rgb('#8a8174'), rgb('#6e5e4c'), r1[..., None])
    col = tint(base * np.ones(uu.shape + (3,), np.float32), 0.86 + 0.2 * r0)
    gr = fbm(uu + r0[..., None][..., 0] * 0.37, vv, 90, 4, seed + 2, aniso=(1, 0.06))
    col = tint(col, 0.8 + 0.35 * gr)
    lich = smooth(0.68, 0.82, fbm(uu, vv, 14, 4, seed + 3))
    col = mix(col, rgb('#6f7458'), lich * 0.6)
    g = s['gauge']
    shade = 1 - smooth(0.0, 0.02, s['under'])
    side = smooth(0.86, 0.98, np.abs(s['t']))
    col = tint(col, 1 - 0.5 * shade - 0.55 * side)
    h = 0.012 * (1 - np.clip(s['above'] / g, 0, 1)) + 0.0015 * (gr - 0.5) - 0.004 * side
    rough = 0.86 + 0.1 * gr
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_tin(n, period, seed):
    """Painted sheet-steel roofing: standing seams every 50 cm (along the slope), staggered cross welts,
    red-brown oxide paint, chalked and rust-streaked."""
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    pw = 0.5
    p = np.mod(um, pw)
    d = np.minimum(p, pw - p)
    seam = np.exp(-(d / 0.009) ** 2)
    panel = np.floor(um / pw).astype(np.int32)
    offs = _hash(panel, seed) * 1.0
    cv = np.mod(vm + offs, 1.0)
    cross = np.exp(-((np.minimum(cv, 1.0 - cv)) / 0.004) ** 2)
    base = rgb('#6b3426')
    mot = fbm(uu, vv, 6, 5, seed + 1)
    col = tint(base * np.ones(uu.shape + (3,), np.float32), 0.85 + 0.3 * mot + 0.06 * (_hash(panel, seed + 3)[..., None][..., 0] - 0.5))
    chalk = smooth(0.4, 0.8, fbm(uu, vv, 5, 4, seed + 2))
    col = mix(col, rgb('#8a6458'), chalk * 0.35)
    streak = smooth(0.6, 0.85, fbm(uu, vv, 8, 4, seed + 4, aniso=(10, 0.5))) * (0.4 + 0.6 * np.exp(-(d / 0.06) ** 2))
    col = mix(col, rgb('#7a4a22'), streak * 0.7)
    col = tint(col, 1 + 0.18 * seam - 0.25 * cross)
    h = 0.022 * seam + 0.0015 * cross + 0.0008 * (mot - 0.5) + 0.0006 * np.sin(um / pw * math.pi * 2) ** 2
    rough = 0.62 + 0.15 * chalk + 0.1 * streak
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_thatch(n, period, seed):
    """Rye-straw thatch (strzecha): fibres along the slope, combed courses every ~28 cm, aged grey-brown
    with moss."""
    uu, vv = _grid(n)
    vm = vv * period
    course = period / 7
    k = np.floor(vm / course)
    wav = (fbm(uu, vv, 6, 3, seed) - 0.5) * 0.05
    lv = np.mod(vm + wav, course)
    wu = (fbm(uu, vv, 10, 3, seed + 6) - 0.5) * 0.02
    f1 = fbm(uu + wu, vv, 300, 3, seed + 1, aniso=(1, 0.03))
    f2 = fbm(uu - wu, vv, 150, 3, seed + 2, aniso=(1, 0.06))
    c1, c2, cid = worley(uu + wu, vv, 60, 9, seed + 7)
    bundle = smooth(0.0, 0.25, c2 - c1)
    fib = 0.5 * f1 + 0.3 * f2 + 0.2 * _hash(cid, seed + 8)
    base = mix(rgb('#6f6048'), rgb('#9b8659'), smooth(0.3, 0.7, fib)[..., None])
    mot = fbm(uu, vv, 4, 5, seed + 3)
    col = tint(base, 0.78 + 0.35 * mot)
    moss = smooth(0.6, 0.78, fbm(uu, vv, 6, 5, seed + 4))
    col = mix(col, rgb('#545a36'), moss * 0.65)
    step = lv / course
    col = tint(col, (0.72 + 0.32 * step) * (0.8 + 0.2 * bundle))
    h = 0.05 * step + 0.02 * (fib - 0.5) + 0.01 * (mot - 0.5) + 0.01 * bundle
    rough = np.full(uu.shape, 0.95, np.float32)
    return col, h.astype(np.float32), rough


def _grain(uu, vv, seed, along='u', scale=1.0):
    """Wood grain noise stretched along u or v."""
    a = (1, 0.03) if along == 'v' else (0.03, 1)
    g1 = fbm(uu, vv, int(90 * scale), 4, seed, aniso=a)
    w = fbm(uu, vv, 6, 3, seed + 1)
    if along == 'v':
        rings = np.sin((uu * 140 * scale + w * 6.0) * math.pi * 2) * 0.5 + 0.5
    else:
        rings = np.sin((vv * 140 * scale + w * 6.0) * math.pi * 2) * 0.5 + 0.5
    return g1, rings


def tex_logs(n, period, seed):
    """Hewn log wall (sciana z bali): 5 logs of 20 cm per metre, rounded edges, clay/moss chinking,
    checks along the grain, dark weathered spruce/pine."""
    uu, vv = _grid(n)
    vm = vv * period
    logs = 5
    lh = period / logs
    k = np.floor(vm / lh).astype(np.int32)
    ly = (vm - k * lh) / lh
    prof = np.sqrt(np.clip(1 - ((ly - 0.5) / 0.47) ** 2, 0, 1))
    flat = np.clip(prof * 1.6, 0, 1)
    r0 = _hash(k, seed)
    g1, rings = _grain(uu + r0 * 0.13, vv, seed + 2, along='u')
    fib = fbm(uu, vv, 200, 3, seed + 6, aniso=(0.04, 1))
    base = mix(rgb('#5d4a3a'), rgb('#7a6a5a'), r0[..., None])
    col = tint(np.broadcast_to(base, uu.shape + (3,)).copy(), 0.7 + 0.25 * g1 + 0.04 * rings + 0.22 * (fib - 0.5))
    grey = smooth(0.4, 0.75, fbm(uu, vv, 5, 4, seed + 3))
    col = mix(col, rgb('#7d7770'), grey * 0.45)
    check = smooth(0.78, 0.86, fbm(uu, vv, 3, 4, seed + 4, aniso=(2, 30)))
    col = tint(col, 1 - 0.6 * check * flat)
    chink = 1 - smooth(0.0, 0.25, prof)
    ccol = tint(np.broadcast_to(rgb('#8f8270'), col.shape).copy(), 0.75 + 0.4 * fbm(uu, vv, 40, 3, seed + 5))
    col = mix(col, ccol, chink)
    col = tint(col, 0.7 + 0.3 * flat + 0.0 * chink)
    h = 0.035 * flat + 0.002 * (g1 - 0.5) - 0.004 * check * flat
    rough = 0.85 + 0.1 * g1
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_planks(n, period, seed):
    """Weathered vertical boards (barns, sheds): 16-28 cm, open joints, nails, knots."""
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    rng = _rng(seed)
    ws, t = [], 0.0
    while t < period - 0.3:
        w = 0.16 + 0.12 * rng.random()
        ws.append(w)
        t += w
    ws.append(period - t)
    cut = np.cumsum([0.0] + ws)
    k = np.clip(np.searchsorted(cut, um, side='right') - 1, 0, len(ws) - 1)
    lx = um - cut[k]
    wd = np.array(ws, np.float32)[k]
    ex = np.minimum(lx, wd - lx)
    r0, r1 = _hash(k, seed), _hash(k, seed + 1)
    g1, rings = _grain(uu, vv + r1[..., None][..., 0] * 0.3, seed + 2, along='v')
    base = mix(rgb('#6e6152'), rgb('#8c8172'), r0[..., None])
    col = tint(np.broadcast_to(base, uu.shape + (3,)).copy(), 0.7 + 0.32 * g1 + 0.1 * rings)
    f1, f2, cid = worley(uu, vv, 9, 6, seed + 3)
    knot = (1 - smooth(0.05, 0.14, f1)) * (_hash(cid, seed + 4) > 0.7)
    col = tint(col, 1 - 0.55 * knot)
    gap = 1 - smooth(0.004, 0.009, ex)
    col = tint(col, 1 - 0.85 * gap)
    # board ends at a random height in some boards
    ends = np.where(r1 > 0.6, np.abs(np.mod(vm - r1 * period, period) - period / 2) > period / 2 - 0.006, False)
    col = np.where(ends[..., None], tint(col, 0.3), col)
    nails = np.zeros_like(uu)
    for nv in (0.35, 1.35):
        dv = np.abs(vm - nv)
        du = np.abs(lx - wd / 2)
        nails = np.maximum(nails, 1 - smooth(0.004, 0.007, np.sqrt(dv ** 2 + du ** 2)))
    col = mix(col, rgb('#3a3430'), nails)
    dirt = smooth(0.45, 0.8, fbm(uu, vv, 4, 4, seed + 5))
    col = tint(col, 1 - 0.2 * dirt)
    h = -0.008 * gap + 0.0015 * (g1 - 0.5) + 0.0006 * rings - 0.002 * knot - 0.004 * ends
    rough = 0.86 + 0.1 * g1
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_paint(n, period, seed, color, peel=0.25, brush=0.06, wood='#6f665c'):
    """Painted joinery: brushed oil paint over wood grain (vertical), worn and slightly peeling."""
    uu, vv = _grid(n)
    g1, rings = _grain(uu, vv, seed, along='v')
    br = fbm(uu, vv, 40, 3, seed + 1, aniso=(1, 0.05))
    col = tint(np.broadcast_to(rgb(color), uu.shape + (3,)).copy(), 0.9 + brush * 2 * (br - 0.5) + 0.03 * (g1 - 0.5))
    mot = fbm(uu, vv, 4, 4, seed + 2)
    col = tint(col, 0.9 + 0.18 * mot)
    pl = smooth(1 - peel * 0.25, 1 - peel * 0.18, fbm(uu, vv, 14, 5, seed + 3)) if peel > 0 else np.zeros_like(uu)
    wcol = tint(np.broadcast_to(rgb(wood), col.shape).copy(), 0.8 + 0.4 * g1)
    col = mix(col, wcol, pl)
    h = 0.0004 * (br - 0.5) + 0.0003 * (g1 - 0.5) - 0.0006 * pl
    rough = 0.5 + 0.12 * mot + 0.3 * pl
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_door(n, period, seed):
    """Dark stained, varnished oak-like boards (doors, furniture, handrails), vertical grain."""
    uu, vv = _grid(n)
    g1, rings = _grain(uu, vv, seed, along='v', scale=1.4)
    w = fbm(uu, vv, 3, 3, seed + 3)
    col = tint(np.broadcast_to(rgb('#5a3820'), uu.shape + (3,)).copy(), 0.72 + 0.36 * g1 + 0.18 * rings + 0.1 * (w - 0.5))
    pores = smooth(0.72, 0.86, noise_at(uu, vv, 300, 12, seed + 4))
    col = tint(col, 1 - 0.25 * pores)
    h = 0.0003 * rings - 0.0003 * pores
    rough = 0.42 + 0.14 * g1
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_floor(n, period, seed):
    """Pine floor boards, 14.3 cm wide (14 per 2 m), waxed and worn, staggered butt joints."""
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    nb = 14
    bw = period / nb
    k = np.floor(um / bw).astype(np.int32)
    lx = um - k * bw
    r0, r1 = _hash(k, seed), _hash(k, seed + 1)
    jv = np.mod(vm - r1 * period, period)
    seg = (jv > period / 2).astype(np.int32)
    r2 = _hash(k * 3 + seg, seed + 2)
    g1, rings = _grain(uu + r2[..., None][..., 0] * 0.1, vv, seed + 3, along='v', scale=1.2)
    base = mix(rgb('#7a5636'), rgb('#5e3e25'), r2[..., None])
    col = tint(np.broadcast_to(base, uu.shape + (3,)).copy(), 0.75 + 0.3 * g1 + 0.18 * rings)
    wear = smooth(0.45, 0.75, fbm(uu, vv, 3, 4, seed + 4))
    col = mix(col, tint(col, 1.12) * np.array([1.0, 0.98, 0.95], np.float32), wear * 0.5)
    gap = 1 - smooth(0.0015, 0.004, np.minimum(lx, bw - lx))
    endj = 1 - smooth(0.0015, 0.004, np.minimum(np.abs(jv - period / 2), np.minimum(jv, period - jv)))
    col = tint(col, 1 - 0.7 * np.maximum(gap, endj))
    nails = np.zeros_like(uu)
    for nv in (0.2, 0.8, 1.4):
        d = np.sqrt((np.minimum(lx - 0.025, bw - 0.025 - lx)) ** 2 + (vm - nv - r0 * 0.1) ** 2)
        nails = np.maximum(nails, 1 - smooth(0.002, 0.004, d))
    col = mix(col, rgb('#2a2522'), nails * 0.8)
    h = -0.003 * np.maximum(gap, endj) + 0.0004 * rings + 0.0006 * (g1 - 0.5)
    rough = 0.55 + 0.15 * g1 - 0.15 * wear
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_interior(n, period, seed):
    """Lime-washed interior walls and ceilings."""
    uu, vv = _grid(n)
    mot = fbm(uu, vv, 3, 5, seed)
    br = fbm(uu, vv, 30, 3, seed + 1, aniso=(1, 0.4))
    grain = noise_at(uu, vv, 400, 400, seed + 2)
    col = tint(np.broadcast_to(rgb('#c2b9a2'), uu.shape + (3,)).copy(), 0.95 + 0.05 * mot + 0.03 * (br - 0.5) + 0.03 * (grain - 0.5))
    dirt = smooth(0.6, 0.9, fbm(uu, vv, 3, 4, seed + 3))
    col = tint(col, 1 - 0.05 * dirt)
    h = 0.0006 * (br - 0.5) + 0.0002 * (grain - 0.5)
    rough = np.full(uu.shape, 0.92, np.float32)
    return col, h.astype(np.float32), rough


def tex_concrete(n, period, seed):
    """Cast concrete: horizontal board-formwork marks every 15 cm, pores, stains."""
    uu, vv = _grid(n)
    vm = vv * period
    nb = int(round(period / 0.15))
    bh = period / nb
    k = np.floor(vm / bh).astype(np.int32)
    ly = vm - k * bh
    r0 = _hash(k, seed)
    mot = fbm(uu, vv, 4, 5, seed + 1)
    g1 = fbm(uu, vv + r0[..., None][..., 0], 60, 3, seed + 2, aniso=(1, 0.08))
    col = tint(np.broadcast_to(rgb('#8f8d86'), uu.shape + (3,)).copy(), 0.82 + 0.25 * mot + 0.06 * (g1 - 0.5) + 0.06 * (r0 - 0.5))
    f1, _, _ = worley(uu, vv, 120, 120, seed + 3)
    pore = (1 - smooth(0.06, 0.14, f1)) * (noise_at(uu, vv, 120, 120, seed + 4) > 0.6)
    col = tint(col, 1 - 0.4 * pore)
    line = 1 - smooth(0.0, 0.003, np.minimum(ly, bh - ly))
    col = tint(col, 1 - 0.12 * line)
    stain = smooth(0.55, 0.8, fbm(uu, vv, 6, 4, seed + 5, aniso=(4, 0.6)))
    col = mix(col, tint(col, 0.7), stain * 0.6)
    h = 0.0008 * (g1 - 0.5) - 0.002 * pore - 0.0006 * line + 0.0015 * (mot - 0.5)
    rough = 0.88 + 0.06 * mot
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_stove(n, period, seed):
    """Glazed stove tiles (kafle) 22 x 22 cm with a moulded frame, cream glaze, thin dark joints."""
    uu, vv = _grid(n)
    um, vm = uu * period, vv * period
    tw = period / 3
    i = np.floor(um / tw).astype(np.int32)
    j = np.floor(vm / tw).astype(np.int32)
    lx, ly = um - i * tw, vm - j * tw
    e = np.minimum(np.minimum(lx, tw - lx), np.minimum(ly, tw - ly))
    r0 = _hash(i * 31 + j, seed)
    col = tint(np.broadcast_to(rgb('#e2d9c2'), uu.shape + (3,)).copy(), 0.9 + 0.12 * r0)
    frame = smooth(0.012, 0.02, e) * (1 - smooth(0.03, 0.04, e))
    joint = 1 - smooth(0.0015, 0.003, e)
    col = tint(col, 1 - 0.12 * frame - 0.75 * joint)
    craz = smooth(0.8, 0.86, fbm(uu, vv, 50, 3, seed + 1))
    col = tint(col, 1 - 0.08 * craz)
    h = 0.004 * frame + 0.002 * smooth(0.03, 0.06, e) - 0.003 * joint
    rough = 0.15 + 0.6 * joint + 0.05 * craz
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_textile(n, period, seed):
    """Unbleached linen (bedding, curtains, sacks)."""
    uu, vv = _grid(n)
    wu = np.sin(uu * n * 0.5 * math.pi) ** 2
    wv = np.sin(vv * n * 0.5 * math.pi) ** 2
    weave = 0.5 * wu + 0.5 * wv
    mot = fbm(uu, vv, 5, 4, seed)
    col = tint(np.broadcast_to(rgb('#d2cbb8'), uu.shape + (3,)).copy(), 0.88 + 0.08 * weave + 0.12 * mot)
    h = 0.0004 * weave + 0.002 * (fbm(uu, vv, 6, 3, seed + 1) - 0.5)
    rough = np.full(uu.shape, 0.93, np.float32)
    return col, h.astype(np.float32), rough


def tex_iron(n, period, seed):
    """Black-painted wrought iron, slightly rusty."""
    uu, vv = _grid(n)
    mot = fbm(uu, vv, 8, 5, seed)
    rust = smooth(0.7, 0.85, fbm(uu, vv, 12, 4, seed + 1))
    col = tint(np.broadcast_to(rgb('#252422'), uu.shape + (3,)).copy(), 0.8 + 0.4 * mot)
    col = mix(col, rgb('#4e3424'), rust * 0.5)
    h = 0.0004 * (mot - 0.5) + 0.0005 * rust
    rough = 0.55 + 0.3 * rust
    return col, h.astype(np.float32), rough.astype(np.float32)


# ---- battle damage materials (rubble, charred timber, soot) --------------------------------------
def tex_rubble(n, period, seed):
    """Brick-and-plaster rubble seen from above (heaps, spills under shell holes): broken bricks, lumps of
    mortar and lime plaster, crushed-brick grit, a few charred splinters, all dulled by lime and brick dust,
    dark voids between the larger pieces. Three sizes of fragments (warped Worley cells, so the pieces
    have broken, not polygonal, outlines), the larger ones lying on the smaller."""
    uu, vv = _grid(n)
    d1 = fbm(uu, vv, 24, 4, seed + 1)
    d2 = noise_at(uu, vv, 700, 700, seed + 2)
    redish = smooth(0.35, 0.75, fbm(uu, vv, 5, 4, seed + 3))
    base = mix(rgb('#7c7264'), rgb('#7f5244'), (redish * 0.6)[..., None])
    col = tint(base * np.ones(uu.shape + (3,), np.float32), 0.75 + 0.3 * d1 + 0.25 * (d2 - 0.5))
    h = 0.003 * (d1 - 0.5) + 0.0015 * (d2 - 0.5)
    rough = np.full(uu.shape, 0.95, np.float32)
    wu = (fbm(uu, vv, 40, 3, seed + 50) - 0.5)
    wv = (fbm(uu, vv, 40, 3, seed + 51) - 0.5)
    for (g, hmax, cover, sd) in ((70, 0.007, 0.55, 10), (30, 0.016, 0.45, 20), (13, 0.035, 0.36, 30)):
        f1, f2, cid = worley(uu + wu * 0.6 / g, vv + wv * 0.6 / g, g, g, seed + sd)
        r0, r1, r2, r3 = (_hash(cid, seed + sd + k) for k in range(1, 5))
        present = (r0 < cover).astype(np.float32)
        edge = f2 - f1
        m = smooth(0.06, 0.2 + 0.15 * r3, edge + 0.08 * (d2 - 0.5)) * present
        brick = mix(rgb('#7a3628'), rgb('#9c5438'), r2[..., None])
        plaster = mix(rgb('#b8ad94'), rgb('#bfae84'), r2[..., None])
        mortar = mix(rgb('#8c877d'), rgb('#a39b8b'), r2[..., None])
        char = mix(rgb('#2a2522'), rgb('#453b33'), r2[..., None])
        c = np.where((r1 < 0.6)[..., None], brick, np.where((r1 < 0.76)[..., None], plaster,
                     np.where((r1 < 0.95)[..., None], mortar, char)))
        fine = fbm(uu, vv, int(g * 6), 2, seed + sd + 7)
        c = tint(c, (0.7 + 0.38 * (1 - np.clip(f1, 0, 1) * 0.8)) * (0.86 + 0.28 * fine))
        # lime and brick dust settled on the pieces
        dusted = smooth(0.35, 0.75, fbm(uu, vv, 10, 3, seed + sd + 8))
        c = mix(c, rgb('#958a7b'), (0.18 + 0.32 * dusted)[..., None] * np.ones((1, 1, 1), np.float32))
        fh = hmax * (0.55 + 0.45 * r3) * (1 - 0.55 * np.clip(f1, 0, 1.2) ** 2) + h * 0.3
        top = m * (fh > h - 0.002)
        col = mix(col, c, top)
        h = np.where(top > 0.5, np.maximum(h, fh), h)
        rough = np.where(top > 0.5, np.where(r1 < 0.95, 0.9, 0.7), rough)
    # cavities between the pieces stay dark (ambient occlusion from the height field)
    ao = smooth(-0.014, 0.006, h - blur(h, n / 120))
    col = tint(col, 0.5 + 0.5 * ao)
    dust = smooth(0.5, 0.8, fbm(uu, vv, 6, 4, seed + 40))
    col = mix(col, rgb('#8f8577'), dust * 0.3)
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_charred(n, period, seed):
    """Charred timber: alligatored char (cracked into blocks across the grain), black with a satin sheen,
    grey ash in the cracks, patches where the brown wood underneath was not burnt through."""
    uu, vv = _grid(n)
    g1, rings = _grain(uu, vv, seed, along='u')
    f1, f2, cid = worley(uu, vv, 40, 24, seed + 1, jitter=0.7)
    crack = 1 - smooth(0.02, 0.1, f2 - f1)
    r0 = _hash(cid, seed + 2)
    base = mix(rgb('#141110'), rgb('#302a26'), r0[..., None])
    col = tint(base * np.ones(uu.shape + (3,), np.float32), 0.8 + 0.35 * g1 + 0.25 * (1 - f1))
    unburnt = smooth(0.7, 0.8, fbm(uu, vv, 6, 4, seed + 3))
    wood = tint(mix(rgb('#4b3322'), rgb('#6a4a30'), g1[..., None]) * np.ones(uu.shape + (3,), np.float32), 0.75 + 0.3 * rings)
    col = mix(col, wood, unburnt * 0.85)
    ash = smooth(0.0, 1.0, crack) * (1 - unburnt)
    col = mix(col, rgb('#6c6760'), ash * 0.35)
    col = tint(col, 1 - 0.55 * smooth(0.6, 1.0, crack) * (1 - unburnt))
    h = (0.004 * (1 - np.clip(f1, 0, 1)) - 0.006 * crack) * (1 - unburnt) + 0.0012 * (g1 - 0.5)
    rough = 0.62 + 0.25 * crack + 0.2 * unburnt - 0.12 * (1 - np.clip(f1, 0, 1)) * (1 - unburnt)
    return col, h.astype(np.float32), rough.astype(np.float32)


def tex_soot(n, period, seed):
    """Soot plumes (scorch marks above burnt-out windows and shell holes): a 2 x 2 atlas of four plumes,
    each mapped once onto its patch (explicit UVs; the patch bottom is the opening head, its middle 55 %
    the opening width). Returns colour, height, roughness and ALPHA: the material is alpha-tested, so the
    soft edge is a stipple whose density follows the soot density (reads as a fade from a distance)."""
    m = n // 2
    col = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)
    for k in range(4):
        x, y = _grid(m)
        s = seed + 31 * k
        w1 = fbm(x, y, 3, 4, s)
        w2 = fbm(x, y, 6, 4, s + 1)
        xs = x + (w1 - 0.5) * (0.16 + 0.1 * (k % 2)) * y
        hw = 0.28 + 0.2 * y ** 0.7
        d = np.abs(xs - 0.5) / hw
        streak = fbm(x, y, 10, 3, s + 2, aniso=(1, 0.2))
        reach = 0.78 + 0.2 * streak
        prof = np.clip(1 - y / reach, 0, 1) ** 1.25
        across = 1 - smooth(0.3, 1.1, d + 0.35 * (w2 - 0.5))
        dens = prof * across * (0.75 + 0.5 * streak)
        dens = dens * smooth(0.0, 0.03, y) * smooth(0.0, 0.05, 1 - y) * smooth(0.0, 0.05, x) * smooth(0.0, 0.05, 1 - x)
        g1 = noise_at(x, y, 320, 320, s + 4)
        g2 = noise_at(x, y, 70, 70, s + 6)
        a = smooth(0.47, 0.53, dens * 3.0 + 0.36 * (g1 - 0.5) + 0.2 * (g2 - 0.5))
        c = mix(rgb('#7a6e61'), rgb('#121010'), (smooth(0.08, 0.6, dens) ** 0.7)[..., None])
        c = tint(c, 0.9 + 0.2 * fbm(x, y, 30, 2, s + 5))
        r0, c0 = (k // 2) * m, (k % 2) * m
        col[r0:r0 + m, c0:c0 + m] = c
        alpha[r0:r0 + m, c0:c0 + m] = a
    h = np.zeros((n, n), np.float32)
    rough = np.full((n, n), 0.97, np.float32)
    return col, h, rough, alpha


# name: generator, size (px), period (m per repeat), metallic, normal strength
MATERIALS = {
    'bld_brick_red': (lambda n, p: tex_brick(n, p, 11), 1024, 2.0, 0.0, 1.0),
    'bld_brick_dark': (lambda n, p: tex_brick(n, p, 12, dark=True), 1024, 2.0, 0.0, 1.0),
    'bld_plaster_ochre': (lambda n, p: tex_plaster(n, p, 21, PLASTER['ochre']), 1024, 4.0, 0.0, 1.0),
    'bld_plaster_cream': (lambda n, p: tex_plaster(n, p, 22, PLASTER['cream']), 1024, 4.0, 0.0, 1.0),
    'bld_plaster_grey': (lambda n, p: tex_plaster(n, p, 23, PLASTER['grey']), 1024, 4.0, 0.0, 1.0),
    'bld_plaster_white': (lambda n, p: tex_plaster(n, p, 24, PLASTER['white']), 1024, 4.0, 0.0, 1.0),
    'bld_stone_plinth': (lambda n, p: tex_stone(n, p, 31), 1024, 2.0, 0.0, 1.0),
    'bld_roof_tiles': (lambda n, p: tex_roof_tiles(n, p, 41), 1024, 2.16, 0.0, 1.0),
    'bld_roof_tin': (lambda n, p: tex_tin(n, p, 42), 1024, 2.0, 0.0, 1.0),
    'bld_roof_shingle': (lambda n, p: tex_shingle(n, p, 43), 1024, 1.0, 0.0, 1.0),
    'bld_thatch': (lambda n, p: tex_thatch(n, p, 44), 1024, 2.0, 0.0, 0.6),
    'bld_wood_logs': (lambda n, p: tex_logs(n, p, 51), 1024, 1.0, 0.0, 1.0),
    'bld_wood_planks': (lambda n, p: tex_planks(n, p, 52), 1024, 2.0, 0.0, 1.0),
    'bld_wood_paint': (lambda n, p: tex_paint(n, p, 53, '#2f4a35', peel=0.35), 512, 1.0, 0.0, 1.0),
    'bld_window_frame': (lambda n, p: tex_paint(n, p, 54, '#d8d3c4', peel=0.2, brush=0.05, wood='#7a7166'), 512, 1.0, 0.0, 1.0),
    'bld_door': (lambda n, p: tex_door(n, p, 55), 512, 1.0, 0.0, 1.0),
    'bld_floor_boards': (lambda n, p: tex_floor(n, p, 56), 1024, 2.0, 0.0, 1.0),
    'bld_interior_plaster': (lambda n, p: tex_interior(n, p, 61), 512, 2.0, 0.0, 1.0),
    'bld_concrete': (lambda n, p: tex_concrete(n, p, 62), 1024, 2.0, 0.0, 1.0),
    # additions to the base list (furniture, stoves, ironwork)
    'bld_stove_tiles': (lambda n, p: tex_stove(n, p, 71), 512, 0.66, 0.0, 1.0),
    'bld_textile': (lambda n, p: tex_textile(n, p, 72), 512, 0.5, 0.0, 1.0),
    'bld_iron': (lambda n, p: tex_iron(n, p, 73), 256, 1.0, 0.35, 1.0),
    # battle damage (Damage, rubble heaps, debris props): rubble surface, charred timber, soot plumes
    'bld_rubble': (lambda n, p: tex_rubble(n, p, 81), 1024, 1.5, 0.0, 1.0),
    'bld_wood_charred': (lambda n, p: tex_charred(n, p, 82), 512, 1.0, 0.0, 1.0),
    'bld_soot': (lambda n, p: tex_soot(n, p, 83), 1024, 1.0, 0.0, 0.0),
}
# materials whose colour texture carries an alpha mask (PNG, glTF alphaMode MASK): decals with explicit UVs
ALPHA_MATERIALS = {'bld_soot'}
GLASS = 'glass'
# collision surface per material (for walls built of it)
SURFACE = {
    'bld_brick_red': 'brick', 'bld_brick_dark': 'brick', 'bld_plaster_ochre': 'brick', 'bld_plaster_cream': 'brick',
    'bld_plaster_grey': 'brick', 'bld_plaster_white': 'brick', 'bld_stone_plinth': 'concrete', 'bld_concrete': 'concrete',
    'bld_wood_logs': 'wood', 'bld_wood_planks': 'wood', 'bld_wood_paint': 'wood', 'bld_door': 'wood',
    'bld_window_frame': 'wood', 'bld_floor_boards': 'wood', 'bld_interior_plaster': 'brick', 'bld_roof_tiles': 'brick',
    'bld_roof_tin': 'steel', 'bld_roof_shingle': 'wood', 'bld_thatch': 'wood', 'bld_iron': 'steel', GLASS: 'glass',
    'bld_rubble': 'brick', 'bld_wood_charred': 'wood',
}


def period(name):
    return MATERIALS[name][2] if name in MATERIALS else 1.0


def tex_paths(name):
    out = {k: os.path.join(TEX_DIR, f'{name}_{k}.jpg') for k in ('c', 'n', 'r')}
    if name in ALPHA_MATERIALS:
        out['c'] = os.path.join(TEX_DIR, f'{name}_c.png')
    return out


def _save_png_rgba(arr, alpha, path):
    """arr: (n, n, 3), alpha: (n, n), floats 0..1, row 0 at the bottom. Atomic write."""
    n0, n1 = arr.shape[:2]
    img = bpy.data.images.new('_tmp_save_png', n1, n0, alpha=True)
    rgba = np.ones((n0, n1, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    rgba[..., 3] = np.clip(alpha, 0, 1)
    img.alpha_mode = 'STRAIGHT'
    img.pixels.foreach_set(rgba.ravel())
    img.file_format = 'PNG'
    tmp = path + f'.{os.getpid()}.tmp.png'
    img.filepath_raw = tmp
    img.save(filepath=tmp)
    bpy.data.images.remove(img)
    os.replace(tmp, path)


def _save_jpeg(arr, path, quality=90):
    """arr: (n, n, 3) float 0..1, row 0 at the bottom. Atomic write (other scripts may run at once)."""
    n0, n1 = arr.shape[:2]
    img = bpy.data.images.new('_tmp_save', n1, n0, alpha=False)
    rgba = np.ones((n0, n1, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.file_format = 'JPEG'
    tmp = path + f'.{os.getpid()}.tmp.jpg'
    img.filepath_raw = tmp
    img.save(filepath=tmp, quality=quality)
    bpy.data.images.remove(img)
    os.replace(tmp, path)


def generate_texture(name, force=False):
    """Generates (if missing or force) the colour, normal and metal-roughness JPEGs of one material."""
    paths = tex_paths(name)
    if not force and all(os.path.exists(p) for p in paths.values()):
        return paths
    gen, size, per, metal, nstr = MATERIALS[name]
    os.makedirs(TEX_DIR, exist_ok=True)
    res = gen(size, per)
    col, h, rough = res[:3]
    nrm = normal_map(h, per, nstr)
    # glTF metallicRoughness: G = roughness, B = metallic (R unused, kept at 1)
    r = np.ones(h.shape + (3,), np.float32)
    r[..., 1] = np.clip(rough, 0.04, 1.0)
    r[..., 2] = metal
    if size > 256:
        r = r.reshape(size // 2, 2, size // 2, 2, 3).mean(axis=(1, 3))
    if len(res) > 3:
        _save_png_rgba(col, res[3], paths['c'])
    else:
        _save_jpeg(col, paths['c'], 90)
    _save_jpeg(nrm, paths['n'], 92)
    _save_jpeg(r, paths['r'], 88)
    print('TEXTURE', name, size, 'px', per, 'm')
    return paths


# ================================================================================================
# 2. Blender materials (image based, for previews; the export rewires them to the shared JPEGs)
# ================================================================================================
def _nodes(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return nt, bsdf


def _load_image(path, colorspace):
    key = os.path.basename(path)
    img = bpy.data.images.get(key)
    if img is None:
        img = bpy.data.images.load(path, check_existing=True)
        img.name = key
    img.colorspace_settings.name = colorspace
    return img


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    if name == GLASS:
        bsdf.inputs['Base Color'].default_value = (0.06, 0.075, 0.08, 1)
        bsdf.inputs['Roughness'].default_value = 0.05
        bsdf.inputs['Alpha'].default_value = 0.3
        try:
            mat.surface_render_method = 'BLENDED'
        except Exception:  # noqa: BLE001
            pass
        mat.use_backface_culling = False
        return mat
    paths = generate_texture(name)
    uv = nt.nodes.new('ShaderNodeUVMap')
    tc = nt.nodes.new('ShaderNodeTexImage')
    tc.image = _load_image(paths['c'], 'sRGB')
    tn = nt.nodes.new('ShaderNodeTexImage')
    tn.image = _load_image(paths['n'], 'Non-Color')
    tr = nt.nodes.new('ShaderNodeTexImage')
    tr.image = _load_image(paths['r'], 'Non-Color')
    for t in (tc, tn, tr):
        nt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    if name in ALPHA_MATERIALS:
        # alpha test at 0.5 (glTF MASK), as the game draws it
        gt = nt.nodes.new('ShaderNodeMath')
        gt.operation = 'GREATER_THAN'
        gt.inputs[1].default_value = 0.5
        nt.links.new(tc.outputs['Alpha'], gt.inputs[0])
        nt.links.new(gt.outputs[0], bsdf.inputs['Alpha'])
        try:
            mat.surface_render_method = 'DITHERED'
        except Exception:  # noqa: BLE001
            pass
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    mat.use_backface_culling = True
    return mat


# ================================================================================================
# 3. Geometry: frames, polygon soup per material, colliders
# ================================================================================================
EPS = 1e-6


class Frame:
    """Placement frame: origin plus a yaw about Z. Local x = along, y = across (x turned +90 deg), z up.
    Every builder works in a frame; a wall's frame has x along the wall (outer face line) and y pointing
    INTO the building (y = 0 outer face, y = t inner face)."""

    def __init__(self, origin=(0, 0, 0), yaw=0.0):
        self.o = Vector((origin[0], origin[1], origin[2] if len(origin) > 2 else 0.0))
        self.yaw = yaw
        c, s = math.cos(yaw), math.sin(yaw)
        self.ux = Vector((c, s, 0.0))
        self.uy = Vector((-s, c, 0.0))

    def p(self, x, y, z):
        return self.o + self.ux * x + self.uy * y + Vector((0.0, 0.0, z))

    def sub(self, x, y, z=0.0, yaw=0.0):
        return Frame(self.p(x, y, z), self.yaw + yaw)

    def dir(self, x, y, z):
        return self.ux * x + self.uy * y + Vector((0.0, 0.0, z))


ROOT_FRAME = Frame()


def _newell(pts):
    n = Vector((0.0, 0.0, 0.0))
    for i, a in enumerate(pts):
        b = pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


def clip_poly(poly, a, b, c):
    """Sutherland-Hodgman: keep the part of a 2D polygon with a*x + b*y <= c."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        fp = a * p[0] + b * p[1] - c
        fq = a * q[0] + b * q[1] - c
        if fp <= 1e-9:
            out.append(p)
        if (fp < -1e-9 and fq > 1e-9) or (fp > 1e-9 and fq < -1e-9):
            t = fp / (fp - fq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def merge_rects(cells):
    """cells: set of (i, j) solid grid cells -> list of (i0, i1, j0, j1) rectangles (exclusive ends),
    merged first along j (columns) then along i."""
    cols = {}
    for (i, j) in cells:
        cols.setdefault(i, []).append(j)
    strips = []
    for i, js in cols.items():
        js.sort()
        start = prev = js[0]
        for j in js[1:] + [None]:
            if j is not None and j == prev + 1:
                prev = j
                continue
            strips.append((i, start, prev + 1))
            if j is not None:
                start = prev = j
    strips.sort(key=lambda s: (s[1], s[2], s[0]))
    rects = []
    for (i, j0, j1) in strips:
        if rects and rects[-1][2] == j0 and rects[-1][3] == j1 and rects[-1][1] == i:
            r = rects[-1]
            rects[-1] = (r[0], i + 1, j0, j1)
        else:
            rects.append((i, i + 1, j0, j1))
    return rects


def region_loops(xs, zs, cells):
    """Boundary loops (lists of (x, z)) of a set of grid cells, colinear points removed."""
    edges = set()
    for (i, j) in cells:
        a, b2, c, d = (i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)
        for e in ((a, b2), (b2, c), (c, d), (d, a)):
            r = (e[1], e[0])
            if r in edges:
                edges.remove(r)
            else:
                edges.add(e)
    nxt = {}
    for (p0, q0) in edges:
        nxt.setdefault(p0, []).append(q0)
    used = set()
    loops = []
    for e in sorted(edges):
        if e in used:
            continue
        start, cur = e
        used.add(e)
        loop = [start]
        guard = 0
        while cur != start and guard < 100000:
            guard += 1
            loop.append(cur)
            cands = [q for q in nxt.get(cur, []) if (cur, q) not in used]
            if not cands:
                break
            q = cands[0]
            used.add((cur, q))
            cur = q
        pts = [(xs[i], zs[j]) for (i, j) in loop]
        # drop colinear points
        clean = []
        n = len(pts)
        for k in range(n):
            a, b2, c = pts[k - 1], pts[k], pts[(k + 1) % n]
            cross = (b2[0] - a[0]) * (c[1] - b2[1]) - (b2[1] - a[1]) * (c[0] - b2[0])
            if abs(cross) > 1e-9:
                clean.append(b2)
        if len(clean) >= 3:
            loops.append(clean)
    return loops


def tess_loops(loops):
    """Triangles [(p, q, r)] (2D points) filling the loops with even-odd rule (holes)."""
    from mathutils.geometry import tessellate_polygon
    flat = [pt for lp in loops for pt in lp]
    tris = tessellate_polygon([[Vector((x, z, 0.0)) for (x, z) in lp] for lp in loops])
    return [(flat[a], flat[b2], flat[c]) for (a, b2, c) in tris]


class Building:
    """Accumulates the geometry (polygons per library material) and the game empties of one building."""

    def __init__(self, bid, seed=1):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scn = bpy.context.scene
        scn.unit_settings.system = 'METRIC'
        self.id = bid
        self.polys = {}
        self.uvpolys = {}        # polygons with explicit UVs (decals, loose pieces): mat -> [(pts, uvs)]
        self.colliders = []      # (surface, centre Vector, half Vector, yaw)
        self.doors = []          # Vector
        self.covers = []         # Vector
        rng = _rng(seed + 991)
        self.uv_off = (float(rng.random() * 8), float(rng.random() * 8))
        self.F = ROOT_FRAME

    # ---- primitives ----------------------------------------------------------------------------
    def poly(self, mat, pts, uvrot=False, normal=None):
        """A planar polygon (world/building-frame points). If `normal` is given the winding is fixed to
        face that way. uvrot turns the texture 90 degrees (e.g. a soldier course over an opening)."""
        pts = [Vector(p) for p in pts]
        if len(pts) < 3:
            return
        n = _newell(pts)
        if n.length < 1e-10:
            return
        if normal is not None and n.dot(Vector(normal)) < 0:
            pts.reverse()
        self.polys.setdefault(mat, []).append((pts, uvrot))

    def uvpoly(self, mat, pts, uvs, normal=None):
        """A planar polygon with explicit texture coordinates (one per point, in texture repeats)."""
        pts = [Vector(p) for p in pts]
        if len(pts) < 3:
            return
        n = _newell(pts)
        if n.length < 1e-10:
            return
        uvs = list(uvs)
        if normal is not None and n.dot(Vector(normal)) < 0:
            pts.reverse()
            uvs.reverse()
        self.uvpolys.setdefault(mat, []).append((pts, uvs))

    def fpoly(self, mat, F, pts, normal_local=None, uvrot=False):
        """Polygon in frame coordinates."""
        nrm = F.dir(*normal_local) if normal_local is not None else None
        self.poly(mat, [F.p(*p) for p in pts], uvrot=uvrot, normal=nrm)

    def box(self, mat, F, x0, x1, y0, y1, z0, z1, skip='', uvrot=False):
        """Axis-aligned box in frame F. skip: faces to leave out, any of '-x +x -y +y -z +z'."""
        if x1 - x0 < EPS or y1 - y0 < EPS or z1 - z0 < EPS:
            return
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
            self.fpoly(mat, F, pts, nl, uvrot=uvrot)

    def obox(self, mat, center, size, rot):
        """Box of `size` (x, y, z) at `center` rotated by the matrix (3x3) `rot` (visual only)."""
        c = Vector(center)
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        ax = [rot.col[0] * hx, rot.col[1] * hy, rot.col[2] * hz]
        for i in range(3):
            for s in (-1, 1):
                a, b = [k for k in range(3) if k != i]
                n = ax[i] * s
                pts = [c + n + ax[a] * sa + ax[b] * sb for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                self.poly(mat, pts, normal=n)

    def cyl(self, mat, p0, p1, r, segs=8, caps=(True, True), arc=None, inside=False):
        """Cylinder (or partial cylinder: arc=(a0, a1) radians, measured from 'up') between two points."""
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        L = d.length
        if L < EPS:
            return
        ax = d / L
        up = Vector((0, 0, 1)) if abs(ax.z) < 0.95 else Vector((1, 0, 0))
        e1 = (up - ax * up.dot(ax)).normalized()
        e2 = ax.cross(e1)
        a0, a1 = arc if arc else (0.0, 2 * math.pi)
        n = segs
        ring = []
        for i in range(n + (1 if arc else 0)):
            a = a0 + (a1 - a0) * i / n
            ring.append(e1 * math.cos(a) * r + e2 * math.sin(a) * r)
        m = len(ring) if arc else n
        for i in range(m - (1 if arc else 0)):
            j = (i + 1) % len(ring)
            q = [p0 + ring[i], p0 + ring[j], p1 + ring[j], p1 + ring[i]]
            mid = (ring[i] + ring[j]) * 0.5
            self.poly(mat, q, normal=(-mid if inside else mid))
        if not arc:
            if caps[0]:
                self.poly(mat, [p0 + v for v in ring], normal=-ax)
            if caps[1]:
                self.poly(mat, [p1 + v for v in ring], normal=ax)

    def prism(self, mat, F, pts2d, z0, z1, top=True, bottom=False, sides=True):
        """Vertical extrusion of a convex or concave 2D polygon (frame x, y) from z0 to z1."""
        if sides:
            for i, a in enumerate(pts2d):
                b = pts2d[(i + 1) % len(pts2d)]
                dx, dy = b[0] - a[0], b[1] - a[1]
                self.fpoly(mat, F, [(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)])
        if top:
            self.fpoly(mat, F, [(x, y, z1) for x, y in pts2d], (0, 0, 1))
        if bottom:
            self.fpoly(mat, F, [(x, y, z0) for x, y in pts2d], (0, 0, -1))

    def ring(self, mat, F, x0, x1, z0, z1, w, y0, y1, outer=False, front=True, back=True, inner=True, wb=None):
        """Rectangular frame (window/door frame, sash, surround) in the x-z plane of F, from y0 to y1.
        w: member width (wb: bottom member width). outer: also the outside faces."""
        wb = w if wb is None else wb
        ix0, ix1, iz0, iz1 = x0 + w, x1 - w, z0 + wb, z1 - w
        bars = [(x0, x1, z0, iz0), (x0, x1, iz1, z1), (x0, ix0, iz0, iz1), (ix1, x1, iz0, iz1)]
        for (a0, a1, b0, b1) in bars:
            if front:
                self.fpoly(mat, F, [(a0, y0, b0), (a1, y0, b0), (a1, y0, b1), (a0, y0, b1)], (0, -1, 0))
            if back:
                self.fpoly(mat, F, [(a0, y1, b0), (a1, y1, b0), (a1, y1, b1), (a0, y1, b1)], (0, 1, 0))
        if inner:
            self.fpoly(mat, F, [(ix0, y0, iz0), (ix1, y0, iz0), (ix1, y1, iz0), (ix0, y1, iz0)], (0, 0, 1))
            self.fpoly(mat, F, [(ix0, y0, iz1), (ix1, y0, iz1), (ix1, y1, iz1), (ix0, y1, iz1)], (0, 0, -1))
            self.fpoly(mat, F, [(ix0, y0, iz0), (ix0, y1, iz0), (ix0, y1, iz1), (ix0, y0, iz1)], (1, 0, 0))
            self.fpoly(mat, F, [(ix1, y0, iz0), (ix1, y1, iz0), (ix1, y1, iz1), (ix1, y0, iz1)], (-1, 0, 0))
        if outer:
            self.box(mat, F, x0, x1, y0, y1, z0, z1, skip='-y+y')

    def panel_grid(self, mat, F, x0, x1, z0, z1, y0, y1, cols, rows, border, rail, fills=None, inset=0.012, back=True):
        """Panelled leaf (door, shutter, wainscot): stiles and rails of full thickness y0..y1 around
        cols x rows openings; each opening is filled with a recessed panel (default), 'glass' or None."""
        xs = [x0, x0 + border]
        cw = (x1 - x0 - 2 * border - (cols - 1) * rail) / cols
        for c in range(cols):
            xs += [xs[-1] + cw] + ([xs[-1] + cw + rail] if c < cols - 1 else [])
        xs.append(x1)
        if isinstance(rows, (list, tuple)):
            heights = rows
            rows = len(rows)
        else:
            heights = [1.0] * rows
        tot = sum(heights)
        avail = z1 - z0 - 2 * border - (rows - 1) * rail
        zs = [z0, z0 + border]
        for r in range(rows):
            zs += [zs[-1] + avail * heights[r] / tot] + ([zs[-1] + avail * heights[r] / tot + rail] if r < rows - 1 else [])
        zs.append(z1)
        holes = {(2 * c + 1, 2 * r + 1) for c in range(cols) for r in range(rows)}
        cells = {(i, j) for i in range(len(xs) - 1) for j in range(len(zs) - 1) if (i, j) not in holes}
        self.region(mat, F, xs, zs, cells, y0, -1)
        if back:
            self.region(mat, F, xs, zs, cells, y1, 1)
        if not back:
            self.fpoly(mat, F, [(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 1, 0))
        # outer edges
        self.box(mat, F, x0, x1, y0, y1, z0, z1, skip='-y+y')
        ym = (y0 + y1) / 2
        for c in range(cols):
            for r in range(rows):
                a0, a1, b0, b1 = xs[2 * c + 1], xs[2 * c + 2], zs[2 * r + 1], zs[2 * r + 2]
                kind = fills[r][c] if fills else 'panel'
                if kind == 'glass':
                    self.fpoly(GLASS, F, [(a0, ym, b0), (a1, ym, b0), (a1, ym, b1), (a0, ym, b1)], (0, -1, 0))
                    py0, py1 = ym - 0.004, ym + 0.004
                else:
                    py0, py1 = y0 + inset, (y1 - inset) if back else y1
                    if kind == 'panel':
                        self.fpoly(mat, F, [(a0, py0, b0), (a1, py0, b0), (a1, py0, b1), (a0, py0, b1)], (0, -1, 0))
                        if back:
                            self.fpoly(mat, F, [(a0, py1, b0), (a1, py1, b0), (a1, py1, b1), (a0, py1, b1)], (0, 1, 0))
                    else:
                        py0, py1 = y0, y1
                # reveal of the opening on both faces
                for (q0, q1) in ((y0, py0), (py1, y1)):
                    if q1 - q0 < EPS:
                        continue
                    self.fpoly(mat, F, [(a0, q0, b0), (a1, q0, b0), (a1, q1, b0), (a0, q1, b0)], (0, 0, 1))
                    self.fpoly(mat, F, [(a0, q0, b1), (a1, q0, b1), (a1, q1, b1), (a0, q1, b1)], (0, 0, -1))
                    self.fpoly(mat, F, [(a0, q0, b0), (a0, q1, b0), (a0, q1, b1), (a0, q0, b1)], (1, 0, 0))
                    self.fpoly(mat, F, [(a1, q0, b0), (a1, q1, b0), (a1, q1, b1), (a1, q0, b1)], (-1, 0, 0))
        return xs, zs

    def region(self, mat, F, xs, zs, cells, y, normal_y, plane='xz'):
        """Fills the union of grid cells (x along xs, z along zs) at depth y of frame F with as few
        triangles as possible (no T-junctions). plane 'xy': cells in x-y at height y (floors)."""
        for (p0, p1, p2) in tess_loops(region_loops(xs, zs, cells)):
            if plane == 'xz':
                pts = [(p0[0], y, p0[1]), (p1[0], y, p1[1]), (p2[0], y, p2[1])]
                self.fpoly(mat, F, pts, (0, normal_y, 0))
            else:
                pts = [(p0[0], p0[1], y), (p1[0], p1[1], y), (p2[0], p2[1], y)]
                self.fpoly(mat, F, pts, (0, 0, normal_y))

    # ---- game data -----------------------------------------------------------------------------
    def col(self, surface, F, x0, x1, y0, y1, z0, z1):
        """Collision box (frame coordinates). Yaw is the frame's; multiples of 90 deg become yaw 0."""
        if x1 - x0 < EPS or y1 - y0 < EPS or z1 - z0 < EPS:
            return
        c = F.p((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
        hx, hy, hz = (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2
        yaw = F.yaw % (2 * math.pi)
        q = round(yaw / (math.pi / 2))
        if abs(yaw - q * math.pi / 2) < 1e-4:
            if q % 2 == 1:
                hx, hy = hy, hx
            yaw = 0.0
        self.colliders.append((surface, c, Vector((hx, hy, hz)), yaw))

    def door_marker(self, F, x, y, z=0.0):
        self.doors.append(F.p(x, y, z))

    def cover(self, F, x, y, z=0.0):
        self.covers.append(F.p(x, y, z))


# ================================================================================================
# 4. Building elements
# ================================================================================================
class Opening:
    """An opening in a wall, in wall coordinates: u0..u1 along the wall, zb..zt in height.
    kind: 'window' | 'door' | 'shop' | 'gate' | 'hole' | 'plain'. Extra keys are passed to the fitting."""

    def __init__(self, kind, u0, u1, zb, zt, **kw):
        self.kind, self.u0, self.u1, self.zb, self.zt = kind, u0, u1, zb, zt
        self.kw = kw

    def get(self, k, d=None):
        return self.kw.get(k, d)


def wall(b, p0, p1, t, z0, z1, openings=(), out='bld_plaster_ochre', inn='bld_interior_plaster', caps=(True, True),
         top=True, col='brick', clip=(), out_from=None, in_from=None, reveal=None, inner=True, outer=True, spalls=0.0,
         damage=None, holes=None):
    """A straight wall. p0 -> p1 is the OUTER face line (outside on the right when walking p0 -> p1, i.e.
    walk the footprint counter-clockwise seen from above). t: thickness (inward). Openings are cut
    through (grid decomposition, no hidden faces), with reveals split at `reveal` depth (outer part in
    `out`, inner part in `inn`; default: each opening's frame depth). clip: half-planes (a, b, c) in
    (u, z) keeping a*u + b*z <= c (gables). out_from / in_from: skip the outer / inner face below this
    height (hidden behind a plinth band or below the floor). spalls: patches of fallen plaster showing the brick per 10 m2 of outer face (geometry, so they
    do not repeat with the texture). damage: a Damage (battle damage: shell holes, the collapse cut,
    scars); holes overrides its number of shell holes for this wall (int, or a list of (u, z, w, h)).
    Returns the wall frame."""
    p0 = Vector((p0[0], p0[1], 0.0))
    p1 = Vector((p1[0], p1[1], 0.0))
    d = p1 - p0
    L = d.length
    F = Frame(p0, math.atan2(d.y, d.x))
    ops = [o for o in openings]
    D = Damage.of(damage)
    dholes, dband = [], []
    if D is not None:
        cops, dband = _damage_collapse_ops(D, F, L, z0, z1, t, out)
        ops += cops
        if outer and t >= 0.04 and holes != 0:
            zlo = max(z0, out_from if out_from is not None else z0)
            dholes = _damage_wall_holes(D, F, L, z0, z1, t, ops, clip, zlo, out, holes)
            ops += [hl['op'] for hl in dholes]
        if outer and not clip:
            if not hasattr(D, '_walls'):
                D._walls = []
            D._walls.append((F, L))
    us = sorted({0.0, L, *[max(0.0, min(L, o.u0)) for o in ops], *[max(0.0, min(L, o.u1)) for o in ops]})
    zset = {z0, z1, *[o.zb for o in ops], *[o.zt for o in ops]}
    for z in (out_from, in_from):
        if z is not None and z0 < z < z1:
            zset.add(z)
    zs = sorted(z for z in zset if z0 - EPS <= z <= z1 + EPS)

    def inside(u, z):
        return any(o.u0 < u < o.u1 and o.zb < z < o.zt for o in ops)

    def clipped(rect):
        poly = rect
        for (a, bb, c) in clip:
            poly = clip_poly(poly, a, bb, c)
            if len(poly) < 3:
                return []
        return poly

    solid = set()
    oc, ic = set(), set()
    for i in range(len(us) - 1):
        for j in range(len(zs) - 1):
            um, zm = (us[i] + us[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
            if us[i + 1] - us[i] < EPS or zs[j + 1] - zs[j] < EPS or inside(um, zm):
                continue
            solid.add((i, j))
            if outer and (out_from is None or zm > out_from):
                oc.add((i, j))
            if inner and inn and (in_from is None or zm > in_from):
                ic.add((i, j))
            if not clip:
                continue
            rect = [(us[i], zs[j]), (us[i + 1], zs[j]), (us[i + 1], zs[j + 1]), (us[i], zs[j + 1])]
            pts = clipped(rect)
            if not pts:
                continue
            if (i, j) in oc:
                b.fpoly(out, F, [(u, 0.0, z) for u, z in pts], (0, -1, 0))
            if (i, j) in ic:
                b.fpoly(inn, F, [(u, t, z) for u, z in pts], (0, 1, 0))
    if not clip:
        if oc:
            b.region(out, F, us, zs, oc, 0.0, -1)
        if ic:
            b.region(inn, F, us, zs, ic, t, 1)
    # reveals: every solid cell edge that borders an opening cell (works for unions of overlapping
    # openings, e.g. ragged shell holes), split at the frame depth into outer and inner material
    def op_at(i, j):
        if i < 0 or j < 0 or i >= len(us) - 1 or j >= len(zs) - 1:
            return None
        um, zm = (us[i] + us[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
        for o in ops:
            if o.u0 < um < o.u1 and o.zb < zm < o.zt:
                return o
        return None

    for (i, j) in solid:
        for (di, dj) in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            o = op_at(i + di, j + dj)
            if o is None or o.get('filled'):
                continue
            rs = max(0.0, min(t, o.get('reveal', reveal if reveal is not None else o.get('frame_y', t / 2))))
            rmat_o = o.get('reveal_mat', out)
            rmat_i = o.get('reveal_mat_in', inn or out)
            a0, a1, c0, c1 = us[i], us[i + 1], zs[j], zs[j + 1]
            for (y0, y1, m) in ((0.0, rs, rmat_o), (rs, t, rmat_i)):
                if y1 - y0 < EPS:
                    continue
                if di == -1:
                    b.fpoly(m, F, [(a0, y0, c0), (a0, y1, c0), (a0, y1, c1), (a0, y0, c1)], (-1, 0, 0))
                elif di == 1:
                    b.fpoly(m, F, [(a1, y0, c0), (a1, y1, c0), (a1, y1, c1), (a1, y0, c1)], (1, 0, 0))
                elif dj == -1:
                    b.fpoly(m, F, [(a0, y0, c0), (a1, y0, c0), (a1, y1, c0), (a0, y1, c0)], (0, 0, -1))
                else:
                    b.fpoly(o.get('sill_mat', m), F, [(a0, y0, c1), (a1, y0, c1), (a1, y1, c1), (a0, y1, c1)], (0, 0, 1))
    # ends and top
    if not clip:
        # a wall broken down at its end (collapse) has its end face only up to the break
        za = min([o.zb for o in ops if o.get('collapse') and o.u0 <= EPS < o.u1] + [z1])
        zc_ = min([o.zb for o in ops if o.get('collapse') and o.u0 < L - EPS <= o.u1] + [z1])
        if caps[0] and za > z0 + EPS:
            b.fpoly(out, F, [(0, 0, z0), (0, t, z0), (0, t, za), (0, 0, za)], (-1, 0, 0))
        if caps[1] and zc_ > z0 + EPS:
            b.fpoly(out, F, [(L, 0, z0), (L, t, z0), (L, t, zc_), (L, 0, zc_)], (1, 0, 0))
        if top:
            cuts = sorted((max(0.0, o.u0), min(L, o.u1)) for o in ops if o.zt >= z1 - EPS and o.zb < z1)
            u = 0.0
            for (c0, c1) in cuts + [(L, L)]:
                if c0 - u > EPS:
                    b.fpoly(out, F, [(u, 0, z1), (c0, 0, z1), (c0, t, z1), (u, t, z1)], (0, 0, 1))
                u = max(u, c1)
    elif top:
        outline = clipped([(0.0, z0), (L, z0), (L, z1), (0.0, z1)])
        cutters = [(o.u0, o.u1) for o in ops if o.get('collapse')]
        for k, a in enumerate(outline):
            q = outline[(k + 1) % len(outline)]
            on = any(abs(aa * a[0] + bb * a[1] - c) < 1e-6 and abs(aa * q[0] + bb * q[1] - c) < 1e-6 for (aa, bb, c) in clip)
            if not on:
                continue
            if not cutters:
                b.fpoly(out, F, [(a[0], 0, a[1]), (q[0], 0, q[1]), (q[0], t, q[1]), (a[0], t, a[1])])
                continue
            # leave out the parts over a collapse
            du = q[0] - a[0]
            ts = [0.0, 1.0] + [(cu - a[0]) / du for (c0_, c1_) in cutters for cu in (c0_, c1_) if abs(du) > 1e-9 and 0 < (cu - a[0]) / du < 1]
            ts = sorted(set(ts))
            for t0_, t1_ in zip(ts, ts[1:]):
                um = a[0] + du * (t0_ + t1_) / 2
                if any(c0_ < um < c1_ for (c0_, c1_) in cutters):
                    continue
                pa_ = (a[0] + du * t0_, a[1] + (q[1] - a[1]) * t0_)
                pq_ = (a[0] + du * t1_, a[1] + (q[1] - a[1]) * t1_)
                b.fpoly(out, F, [(pa_[0], 0, pa_[1]), (pq_[0], 0, pq_[1]), (pq_[0], t, pq_[1]), (pa_[0], t, pa_[1])])
    zlo_ = max(z0, out_from if out_from is not None else z0)
    if spalls and outer and out.startswith('bld_plaster'):
        _spalls(b, F, L, zlo_, z1, ops, clip, spalls)
    if D is not None:
        for hl in dholes:
            inner_ok = bool(inner and inn and (in_from is None or hl['R'][2] > in_from))
            top_z = z1
            if clip:
                top_z = min([(c - a * hl['u']) / bb for (a, bb, c) in clip if bb > 1e-6] + [z1])
            _damage_draw_hole(b, D, F, hl, t, out, inn, col if not clip else None, inner_ok, top_z)
            D.add_spill('hole', F=F, u=hl['u'], z=hl['z'], w=hl['w'], h=hl['h'], t=t, wall=out)
        if outer and out.startswith('bld_plaster'):
            _pocks(b, D, F, L, zlo_, z1, ops, clip, dholes, D.p['pocks'], D.p['spalls'])
            if dband:
                _collapse_band(b, D, F, dband, zlo_, clip)
    # colliders (unclipped walls only; gables are covered by the roof bands)
    if col and not clip:
        for (i0, i1, j0, j1) in merge_rects(solid):
            b.col(col, F, us[i0], us[i1], 0.0, t, zs[j0], zs[j1])
    F.length = L
    F.t = t
    F.z0, F.z1 = z0, z1
    return F


def _spalls(b, F, L, z0, z1, ops, clip, density, brick='bld_brick_red', coat='bld_plaster_grey'):
    """Irregular patches where the plaster has fallen off: grey base coat with the brick showing in the
    middle, a few mm proud of the wall face, placed clear of openings and wall edges."""
    seed = int(abs(F.o.x * 73.1 + F.o.y * 31.7 + F.yaw * 11.3 + z0 * 5.0) * 1000) % 100000
    rng = _rng(seed)
    n = int(L * (z1 - z0) / 10.0 * density + rng.random())
    tries = 0
    while n > 0 and tries < 80:
        tries += 1
        rx, rz = 0.18 + 0.32 * rng.random(), 0.12 + 0.2 * rng.random()
        u = rx + 0.3 + rng.random() * max(0.01, L - 2 * rx - 0.6)
        z = z0 + rz + 0.25 + rng.random() * max(0.01, z1 - z0 - 2 * rz - 0.5)
        if any(o.u0 - rx - 0.15 < u < o.u1 + rx + 0.15 and o.zb - rz - 0.15 < z < o.zt + rz + 0.15 for o in ops):
            continue
        if clip and any(a * u + bb * (z + rz) > c - 0.2 for (a, bb, c) in clip):
            continue
        k = 9
        jit = [0.75 + 0.45 * rng.random() for _ in range(k)]
        ring = [(u + math.cos(2 * math.pi * i / k) * rx * jit[i], z + math.sin(2 * math.pi * i / k) * rz * jit[i]) for i in range(k)]
        b.fpoly(coat, F, [(x, -0.004, y) for (x, y) in ring], (0, -1, 0))
        inner_pts = [(u + (x - u) * 0.72, z + (y - z) * 0.7) for (x, y) in ring]
        b.fpoly(brick, F, [(x, -0.007, y) for (x, y) in inner_pts], (0, -1, 0))
        n -= 1


def lintel(b, F, u0, u1, zt, mat='bld_brick_red', h=0.25, ext=0.12, proud=0.012):
    """Lintel over an opening on the outer face: for brick materials a soldier course (texture turned 90
    degrees so the bricks stand on end), otherwise a plain stone or concrete beam."""
    soldier = mat.startswith('bld_brick')
    b.box(mat, F, u0 - ext, u1 + ext, -proud, 0.0, zt, zt + h, skip='+y', uvrot=soldier)


def window(b, F, u0, u1, zb, zt, t, style='cross', fy=0.12, fd=0.075, frame='bld_window_frame', surround=None,
           head=None, shutters=None, sill='bld_roof_tin', inner_sill='bld_window_frame', double=False, cover_z=None,
           transom=0.3, bars=1, col=True, mullion=True, glass=True, lintel_mat=None, damage=None):
    """Fits a window into an opening of wall frame F (u0..u1, zb..zt). style: 'cross' (two casements and
    two transom lights - the typical Polish town window), 'casement2' (two casements), 'single', 'fixed'
    (one fixed pane, attics). surround: material of a plaster band around the opening (opaska);
    head: material of a small cornice above it; shutters: material of two opened shutter leaves;
    double: inner second window (okno skrzynkowe). cover_z: storey floor level for a COVER_ point.
    damage: a Damage - broken or missing panes (shards left in the putty), a sash blown open, shutter
    leaves torn off, a soot plume above; nothing at all where the collapse took the wall."""
    D = Damage.of(damage)
    if D is not None and D.cuts(F, u0 - 0.1, u1 + 0.1, zb, zt + 0.15, y=t / 2):
        return
    w = 0.062
    b.ring(frame, F, u0, u1, zb, zt, w, fy, fy + fd, wb=0.09)
    ix0, ix1, iz0, iz1 = u0 + w, u1 - w, zb + 0.09, zt - w
    mw, tw = 0.07, 0.075
    xm = (u0 + u1) / 2
    lights = []
    if style in ('cross', 'casement2', 'single'):
        ztr = iz1 - max(0.24, (iz1 - iz0) * transom) if style == 'cross' else None
        if style == 'cross':
            b.box(frame, F, ix0, ix1, fy, fy + fd, ztr - tw / 2, ztr + tw / 2, skip='-x+x')
        split = style in ('cross', 'casement2') and mullion
        if split:
            b.box(frame, F, xm - mw / 2, xm + mw / 2, fy, fy + fd, iz0, (ztr - tw / 2) if style == 'cross' else iz1, skip='-z+z')
            if style == 'cross':
                b.box(frame, F, xm - mw / 2, xm + mw / 2, fy, fy + fd, ztr + tw / 2, iz1, skip='-z+z')
        zlo1 = (ztr - tw / 2) if style == 'cross' else iz1
        xs = [(ix0, xm - mw / 2), (xm + mw / 2, ix1)] if split else [(ix0, ix1)]
        for (a0, a1) in xs:
            lights.append((a0, a1, iz0, zlo1, True))
            if style == 'cross':
                lights.append((a0, a1, ztr + tw / 2, iz1, False))
    else:
        lights.append((ix0, ix1, iz0, iz1, False))
    sw = 0.05
    st = _window_state(D, style, len(lights)) if D is not None else None
    ci = -1
    for li, (a0, a1, c0, c1, casement) in enumerate(lights):
        ls = st['lights'][li] if st else 'ok'
        if casement and style != 'fixed':
            ci += 1
        if (style == 'fixed' or not casement) and not glass:
            continue
        if style == 'fixed' or not casement:
            if ls == 'ok':
                b.fpoly(GLASS, F, [(a0, fy + 0.03, c0), (a1, fy + 0.03, c0), (a1, fy + 0.03, c1), (a0, fy + 0.03, c1)], (0, -1, 0))
            elif ls == 'shards':
                _shards(b, F, a0, a1, c0, c1, fy + 0.03, D.rng)
            continue
        s0, s1 = fy - 0.012, fy + 0.045
        G, ox, oy = F, 0.0, 0.0
        if st and st['open'] == ci:
            # sash blown open on its hinges (outward)
            if ci == 0:
                G, ox, oy = F.sub(a0, s0, 0.0, -st['ang']), -a0, -s0
            else:
                G, ox, oy = F.sub(a1, s0, 0.0, st['ang']), -a1, -s0
        b.ring(frame, G, a0 + 0.004 + ox, a1 - 0.004 + ox, c0 + 0.004, c1 - 0.004, sw, s0 + oy, s1 + oy)
        gx0, gx1, gz0, gz1 = a0 + 0.004 + sw, a1 - 0.004 - sw, c0 + 0.004 + sw, c1 - 0.004 - sw
        zcs = []
        if casement and bars:
            for k in range(bars):
                zc = gz0 + (gz1 - gz0) * (k + 1) / (bars + 1)
                zcs.append(zc)
                b.box(frame, G, gx0 + ox, gx1 + ox, s0 + 0.012 + oy, s1 - 0.012 + oy, zc - 0.014, zc + 0.014, skip='-x+x')
        gy = fy + 0.018
        if glass and st is None:
            b.fpoly(GLASS, F, [(gx0, gy, gz0), (gx1, gy, gz0), (gx1, gy, gz1), (gx0, gy, gz1)], (0, -1, 0))
        elif glass:
            # each small pane between the glazing bars on its own: intact, shattered or gone
            edges_z = [gz0] + [z for zc in zcs for z in (zc - 0.014, zc + 0.014)] + [gz1]
            for q in range(0, len(edges_z), 2):
                pz0, pz1 = edges_z[q], edges_z[q + 1]
                ps = ls if ls != 'shards' else ('shards' if D.rng.random() < 0.7 else 'gone')
                if ps == 'ok':
                    b.fpoly(GLASS, G, [(gx0 + ox, gy + oy, pz0), (gx1 + ox, gy + oy, pz0), (gx1 + ox, gy + oy, pz1), (gx0 + ox, gy + oy, pz1)], (0, -1, 0))
                elif ps == 'shards':
                    _shards(b, G, gx0 + ox, gx1 + ox, pz0, pz1, gy + oy, D.rng)
    if double:
        # inner window of a box window: frame, mullion and two glazed casements near the inner face
        y0 = t - 0.13
        b.ring(frame, F, u0, u1, zb, zt, 0.05, y0, y0 + 0.05, wb=0.09, front=False)
        b.box(frame, F, xm - 0.03, xm + 0.03, y0, y0 + 0.05, zb + 0.09, zt - 0.05, skip='-z+z-y')
        for (a0, a1) in ((u0 + 0.05, xm - 0.03), (xm + 0.03, u1 - 0.05)):
            if st and st['broken'] and not st['inner']:
                if D.rng.random() < 0.6:
                    _shards(b, F, a0, a1, zb + 0.09, zt - 0.05, y0 + 0.025, D.rng)
                continue
            b.fpoly(GLASS, F, [(a0, y0 + 0.025, zb + 0.09), (a1, y0 + 0.025, zb + 0.09), (a1, y0 + 0.025, zt - 0.05), (a0, y0 + 0.025, zt - 0.05)], (0, 1, 0))
    # outer sill (sheet metal) sloping outward, with a drip
    if sill:
        sx0, sx1 = u0 - 0.03, u1 + 0.03
        yo = -0.07 if not surround else -0.085
        b.fpoly(sill, F, [(sx0, yo, zb - 0.035), (sx1, yo, zb - 0.035), (sx1, fy + 0.01, zb + 0.002), (sx0, fy + 0.01, zb + 0.002)], (0, -0.3, 1))
        b.fpoly(sill, F, [(sx0, yo, zb - 0.065), (sx1, yo, zb - 0.065), (sx1, yo, zb - 0.035), (sx0, yo, zb - 0.035)], (0, -1, 0))
        b.fpoly(sill, F, [(sx0, yo, zb - 0.065), (sx1, yo, zb - 0.065), (sx1, yo + 0.012, zb - 0.065), (sx0, yo + 0.012, zb - 0.065)], (0, 0, -1))
        for sx, sgn in ((sx0, -1), (sx1, 1)):
            b.fpoly(sill, F, [(sx, yo, zb - 0.065), (sx, 0.0, zb - 0.065), (sx, 0.0, zb - 0.02), (sx, yo, zb - 0.035)], (sgn, 0, 0))
    if inner_sill:
        b.box(inner_sill, F, u0 - 0.04, u1 + 0.04, fy + fd, t + 0.035, zb + 0.055, zb + 0.09, skip='-y-z-x+x')
    if surround:
        sb, sd = 0.14, 0.025
        b.ring(surround, F, u0 - sb, u1 + sb, zb - 0.12, zt + sb, sb, -sd, 0.0, outer=True, back=False, wb=0.12)
        # the inner faces of the band continue the reveal
    if head:
        hz = zt + 0.14
        b.box(head, F, u0 - 0.24, u1 + 0.24, -0.05, 0.0, hz, hz + 0.05, skip='+y')
        b.box(head, F, u0 - 0.29, u1 + 0.29, -0.1, 0.0, hz + 0.05, hz + 0.13, skip='+y')
    if shutters:
        lw = (u1 - u0) / 2 + 0.015
        yb = -0.03 if surround else 0.0
        for k_, (h0, h1) in enumerate(((u0 - lw - (0.15 if surround else 0.0), u0 - (0.15 if surround else 0.0)), (u1 + (0.15 if surround else 0.0), u1 + lw + (0.15 if surround else 0.0)))):
            if st and not st['shutters'][k_]:
                # torn off: lies on the ground below a ground-floor window
                if zb < 1.6:
                    pg = F.p((h0 + h1) / 2 + (D.rng.random() - 0.5) * 0.6, -0.6 - 0.8 * D.rng.random(), 0.0)
                    D.add_spill('piece', what='leaf', x=pg.x, y=pg.y, yaw=F.yaw + (D.rng.random() - 0.5) * 1.5, w=h1 - h0,
                                h=zt - zb, th=0.04, mat=shutters)
                continue
            b.panel_grid(shutters, F, h0, h1, zb - 0.02, zt, yb - 0.04, yb, 1, [1.0, 1.25], 0.075, 0.09, inset=0.008, back=False)
    if lintel_mat:
        lintel(b, F, u0, u1, zt, lintel_mat)
    has_glass = glass and (st is None or any(x_ != 'gone' for x_ in st['lights']))
    if col and has_glass:
        b.col('glass', F, u0, u1, fy, fy + fd, zb, zt)
    if st and st['scorch'] and getattr(F, 'z1', None) is not None and zt < F.z1 - 0.35:
        rng = D.rng
        wd = (u1 - u0) + 0.5 + 0.4 * rng.random()
        cu = (u0 + u1) / 2 + (rng.random() - 0.5) * 0.15
        ztop = min(F.z1 - 0.06, zt + 1.1 + 0.9 * rng.random())
        _soot(b, F, cu - wd / 2, cu + wd / 2, zt - 0.3, ztop, -0.03 if (surround or head) else -0.009, rng, notch=(u0, u1, zt))
    if cover_z is not None:
        b.cover(F, (u0 + u1) / 2, t + 0.55, cover_z)


def door(b, F, u0, u1, zb, zt, t, leaves=1, fan=0.0, open_deg=92.0, fy=0.1, fd=0.1, frame='bld_window_frame',
         leaf='bld_door', glazed=False, panels=(2, [1.0, 1.6]), swing=1, handle='bld_iron', leaf_col=False,
         marker=False, fan_bars=2, opens=None, damage=None):
    """Door in an opening of wall frame F: frame (jambs and head), optional fanlight (fan = its height),
    one or two panelled leaves standing open by open_deg (swing=+1 into the building (+y), -1 out).
    glazed: upper panels glazed. marker: DOOR_ empty in the middle of the doorway (ground floor, outside
    doors only). opens: per-leaf opening angles overriding open_deg. damage: a Damage - leaves blown off
    (lying on the ground), glazing broken; nothing but the marker where the collapse took the wall."""
    D = Damage.of(damage)
    if D is not None and D.cuts(F, u0 - 0.1, u1 + 0.1, zb, zt + 0.15, y=t / 2):
        if marker:
            b.door_marker(F, (u0 + u1) / 2, t / 2, zb)
        return
    w = 0.07
    b.ring(frame, F, u0, u1, zb, zt + 0.09, w, fy, fy + fd, wb=-0.09 + 1e-4, inner=False)
    b.box(frame, F, u0 + w, u1 - w, fy, fy + fd, zt - w, zt, skip='-x+x+z')
    b.fpoly(frame, F, [(u0 + w, fy, zb), (u0 + w, fy + fd, zb), (u0 + w, fy + fd, zt - w), (u0 + w, fy, zt - w)], (1, 0, 0))
    b.fpoly(frame, F, [(u1 - w, fy, zb), (u1 - w, fy + fd, zb), (u1 - w, fy + fd, zt - w), (u1 - w, fy, zt - w)], (-1, 0, 0))
    ztop = zt - w
    if fan > 0:
        zd = ztop - fan
        b.box(frame, F, u0 + w, u1 - w, fy, fy + fd, zd - 0.07, zd, skip='-x+x')
        gy = fy + fd / 2
        if D is None or D.rng.random() > D.p['glass']:
            b.fpoly(GLASS, F, [(u0 + w, gy, zd), (u1 - w, gy, zd), (u1 - w, gy, ztop), (u0 + w, gy, ztop)], (0, -1, 0))
        elif D.rng.random() < 0.6:
            _shards(b, F, u0 + w, u1 - w, zd, ztop, gy, D.rng)
        for k in range(fan_bars):
            xb = u0 + w + (u1 - u0 - 2 * w) * (k + 1) / (fan_bars + 1)
            b.box(frame, F, xb - 0.018, xb + 0.018, gy - 0.02, gy + 0.02, zd, ztop, skip='-z+z')
        ztop = zd - 0.07
    lw = (u1 - u0 - 2 * w) / leaves - 0.004
    th = 0.048
    hinge_y = fy + fd if swing > 0 else fy
    for k in range(leaves):
        if D is not None and D.rng.random() < D.p['doors']:
            # blown off its hinges: the leaf lies on the ground in front of the door
            pg = F.p((u0 + u1) / 2 + (D.rng.random() - 0.5) * 0.8, -1.0 - 0.9 * D.rng.random(), 0.0)
            D.add_spill('piece', what='leaf', x=pg.x, y=pg.y, yaw=F.yaw + (D.rng.random() - 0.5) * 1.2, w=lw, h=ztop - zb, th=0.048, mat=leaf)
            continue
        ang = math.radians((opens[k] if opens else open_deg))
        if k == 0:
            hx = u0 + w + 0.002
            LF = F.sub(hx, hinge_y, 0, swing * ang)
            x0, x1 = 0.0, lw
            ys = (-th, 0.0) if swing > 0 else (0.0, th)
        else:
            hx = u1 - w - 0.002
            LF = F.sub(hx, hinge_y, 0, math.pi - swing * ang)
            x0, x1 = 0.0, lw
            ys = (0.0, th) if swing > 0 else (-th, 0.0)
        cols, rows = panels
        nrows = len(rows) if isinstance(rows, (list, tuple)) else rows
        fills = [['panel'] * cols for _ in range(nrows)]
        if glazed:
            fills[-1] = ['glass'] * cols
            if D is not None and D.rng.random() < D.p['glass']:
                fills[-1] = [None] * cols
        b.panel_grid(leaf, LF, x0, x1, zb + 0.005, ztop - 0.004, ys[0], ys[1], cols, rows, 0.11, 0.1, fills=fills)
        if handle:
            hxp = x1 - 0.07
            for yy, sg in ((ys[0], -1), (ys[1], 1)):
                b.box(handle, LF, hxp - 0.12, hxp, yy + (0.01 if sg > 0 else -0.05), yy + (0.05 if sg > 0 else -0.01), zb + 1.04, zb + 1.07, skip='+x')
        if leaf_col:
            b.col('wood', LF, x0, x1, ys[0], ys[1], zb, ztop)
    if marker:
        b.door_marker(F, (u0 + u1) / 2, t / 2, zb)


def shopfront(b, F, x0, x1, z_top, openings, mat='bld_wood_paint', sign=None, letters='bld_window_frame', depth=0.09):
    """Wooden shopfront (portal) on a facade: pilasters at both ends and between the openings, a fascia
    (sign board) from the opening tops to z_top with a moulded cornice, stallriser panels under shop
    windows. openings: list of (u0, u1, kind, zb). sign: text on the fascia."""
    tops = max(o[4] for o in openings)
    # pilasters
    edges = sorted({x0, x1} | {u for (u0, u1, k, zb, zt) in openings for u in (u0, u1)})
    pil = []
    pil.append((x0, min(u0 for (u0, *_r) in openings)))
    srt = sorted(openings)
    for a, c in zip(srt, srt[1:]):
        pil.append((a[1], c[0]))
    pil.append((max(u1 for (_u, u1, *_r) in openings), x1))
    for (a0, a1) in pil:
        if a1 - a0 < 0.05:
            continue
        b.box(mat, F, a0, a1, -depth, 0.0, 0.0, tops, skip='+y')
        b.box(mat, F, a0 + 0.04, a1 - 0.04, -depth - 0.02, -depth, 0.35, tops - 0.2, skip='+y')
        b.box(mat, F, a0 - 0.02, a1 + 0.02, -depth - 0.03, 0.0, 0.0, 0.3, skip='+y-z')
    # fascia and cornice
    b.box(mat, F, x0, x1, -depth, 0.0, tops, z_top - 0.12, skip='+y')
    b.box(mat, F, x0 - 0.04, x1 + 0.04, -depth - 0.04, 0.0, tops - 0.04, tops + 0.03, skip='+y')
    b.box(mat, F, x0 - 0.06, x1 + 0.06, -depth - 0.08, 0.0, z_top - 0.12, z_top - 0.05, skip='+y')
    b.box(mat, F, x0 - 0.1, x1 + 0.1, -depth - 0.14, 0.0, z_top - 0.05, z_top, skip='+y')
    b.box('bld_roof_tin', F, x0 - 0.1, x1 + 0.1, -depth - 0.15, 0.0, z_top, z_top + 0.012, skip='+y')
    # stallrisers under the shop windows
    for (u0, u1, kind, zb, zt) in openings:
        if kind == 'shop':
            b.panel_grid(mat, F, u0, u1, 0.0, zb, -depth + 0.03, 0.0, 3, 1, 0.07, 0.07, inset=0.012, back=False)
    if sign:
        text(b, F, sign, (x0 + x1) / 2, (tops + z_top - 0.12) / 2, -depth - 0.002, letters, size=min(0.36, (z_top - 0.12 - tops) * 0.7))


def text(b, F, s, xc, zc, y, mat, size=0.3, width=None):
    """Flat letters (font from Blender, no extrusion) on a facade plane y (frame F), centred at xc, zc."""
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = s
    cu.size = size
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.resolution_u = 2
    cu.fill_mode = 'BOTH'
    ob = bpy.data.objects.new('txt', cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = ob.evaluated_get(dg).to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for f in bm.faces:
        pts = [(xc + v.co.x, y, zc + v.co.y) for v in f.verts]
        b.fpoly(mat, F, pts, (0, -1, 0))
    bm.free()
    ob.evaluated_get(dg).to_mesh_clear()
    bpy.data.objects.remove(ob)


def slab(b, x0, x1, y0, y1, z_top, thick, holes=(), top='bld_floor_boards', regions=(), bottom='bld_interior_plaster',
         edge='bld_interior_plaster', col='wood', F=None, damage=None):
    """Floor/ceiling slab over the rectangle (frame coords) with rectangular holes (stairwells).
    regions: [((x0, x1, y0, y1), material)] for the top surface (first match wins, default `top`).
    damage: a Damage with a collapse - the slab is broken away where the collapse passes (colliders too),
    with boards and joists sticking out and a section hanging down."""
    F = F or b.F
    D = Damage.of(damage)
    if D is not None and D.c and z_top > 0.3:
        cx, cy = D.c['x'], D.c['y']
        hit = False
        for (qx, qy) in ((min(x1, max(x0, cx)), min(y1, max(y0, cy))), (x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            p_ = F.p(qx, qy, z_top)
            if D.z_break(p_.x, p_.y) < z_top + 0.25:
                hit = True
        if hit:
            _damaged_slab(b, D, x0, x1, y0, y1, z_top, thick, holes, top, regions, bottom, edge, col, F)
            return
    xs = sorted({x0, x1, *[h[0] for h in holes], *[h[1] for h in holes], *[r[0][0] for r in regions], *[r[0][1] for r in regions]})
    ys = sorted({y0, y1, *[h[2] for h in holes], *[h[3] for h in holes], *[r[0][2] for r in regions], *[r[0][3] for r in regions]})
    xs = [x for x in xs if x0 - EPS <= x <= x1 + EPS]
    ys = [y for y in ys if y0 - EPS <= y <= y1 + EPS]
    zb = z_top - thick
    solid = set()
    bymat = {}
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            xm, ym = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(h[0] < xm < h[1] and h[2] < ym < h[3] for h in holes):
                continue
            solid.add((i, j))
            m = next((mm for (r, mm) in regions if r[0] <= xm <= r[1] and r[2] <= ym <= r[3]), top)
            if m:
                bymat.setdefault(m, set()).add((i, j))
    for m, cells in bymat.items():
        b.region(m, F, xs, ys, cells, z_top, 1, plane='xy')
    if bottom and solid:
        b.region(bottom, F, xs, ys, solid, zb, -1, plane='xy')
    for h in holes:
        hx0, hx1, hy0, hy1 = h[:4]
        if hx0 > x0 + EPS:
            b.fpoly(edge, F, [(hx0, hy0, zb), (hx0, hy1, zb), (hx0, hy1, z_top), (hx0, hy0, z_top)], (1, 0, 0))
        if hx1 < x1 - EPS:
            b.fpoly(edge, F, [(hx1, hy0, zb), (hx1, hy1, zb), (hx1, hy1, z_top), (hx1, hy0, z_top)], (-1, 0, 0))
        if hy0 > y0 + EPS:
            b.fpoly(edge, F, [(hx0, hy0, zb), (hx1, hy0, zb), (hx1, hy0, z_top), (hx0, hy0, z_top)], (0, 1, 0))
        if hy1 < y1 - EPS:
            b.fpoly(edge, F, [(hx0, hy1, zb), (hx1, hy1, zb), (hx1, hy1, z_top), (hx0, hy1, z_top)], (0, -1, 0))
    if col:
        # merge along x first (transpose the grid for merge_rects)
        for (j0, j1, i0, i1) in merge_rects({(j, i) for (i, j) in solid}):
            b.col(col, F, xs[i0], xs[i1], ys[j0], ys[j1], zb, z_top)


def stairs(b, F, x0, width, y0, n, rise, going, z0, tread='bld_floor_boards', side='bld_wood_paint', rail='bld_door',
           open_side='+x', nosing=0.025, col='wood', newel_top=True, balusters=3):
    """Straight flight in frame F rising toward +y: n risers of `rise` (0.18-0.2 m), treads of `going`,
    first riser at y0, across x0..x0+width. The flight is closed underneath (spandrel panel on the open
    side). Handrail and balusters on the open side ('+x' / '-x' / None). Colliders: every step (solid
    to the floor) and a balustrade box per step on the open side."""
    x1 = x0 + width
    xo = x1 if open_side == '+x' else x0
    sgn = 1 if open_side == '+x' else -1
    for k in range(1, n):
        ya, yb = y0 + (k - 1) * going, y0 + k * going
        za, zt = z0 + (k - 1) * rise, z0 + k * rise
        b.fpoly(tread, F, [(x0, ya, za), (x1, ya, za), (x1, ya, zt - 0.03), (x0, ya, zt - 0.03)], (0, -1, 0))
        b.box(tread, F, x0, x1 + (0.02 if open_side == '+x' else 0), ya - nosing, yb, zt - 0.035, zt, skip='-x+y-z' if open_side == '+x' else '-x+x+y-z')
        if open_side:
            b.fpoly(side, F, [(xo, ya, z0), (xo, yb, z0), (xo, yb, zt - 0.035), (xo, ya, zt - 0.035)], (sgn, 0, 0))
        if col:
            b.col(col, F, x0, x1, ya, yb, z0, zt)
    # last riser up to the landing
    ya = y0 + (n - 1) * going
    b.fpoly(tread, F, [(x0, ya, z0 + (n - 1) * rise), (x1, ya, z0 + (n - 1) * rise), (x1, ya, z0 + n * rise), (x0, ya, z0 + n * rise)], (0, -1, 0))
    if open_side and rail:
        hr = 0.9
        xr = xo - sgn * 0.03
        p_start = Vector(F.p(xr, y0 + going * 0.5, z0 + rise + hr))
        p_end = Vector(F.p(xr, y0 + (n - 1.5) * going, z0 + (n - 1) * rise + hr))
        d = p_end - p_start
        rot = d.to_track_quat('X', 'Z').to_matrix()
        b.obox(rail, (p_start + p_end) / 2, (d.length + 0.1, 0.055, 0.07), rot)
        for k in range(1, n, balusters):
            yc = y0 + (k - 0.5) * going
            zt = z0 + k * rise
            zr = z0 + rise + hr + (yc - (y0 + going * 0.5)) * rise / going
            b.box(rail, F, xr - 0.016, xr + 0.016, yc - 0.016, yc + 0.016, zt, zr - 0.03, skip='-z+z')
        b.box(rail, F, xr - 0.045, xr + 0.045, y0 - 0.06, y0 + 0.03, z0, z0 + rise + hr + 0.12)
        b.box(rail, F, xr - 0.05, xr + 0.05, y0 - 0.065, y0 + 0.035, z0 + rise + hr + 0.12, z0 + rise + hr + 0.16)
        if col:
            for k in range(1, n):
                ya, yb = y0 + (k - 1) * going, y0 + k * going
                zt = z0 + k * rise
                b.col('wood', F, min(xr, xo) - 0.03, max(xr, xo) + 0.0, ya, yb, zt, zt + 0.95)


def balustrade(b, F, pts, z, h=0.95, rail='bld_door', spacing=0.2, col=True):
    """Wooden balustrade along a polyline (frame x, y) at floor height z: handrail, bottom rail,
    balusters, posts at the ends. Collider per segment."""
    for a, c in zip(pts, pts[1:]):
        a, c = Vector((a[0], a[1], 0)), Vector((c[0], c[1], 0))
        d = c - a
        L = d.length
        S = F.sub(a.x, a.y, 0, math.atan2(d.y, d.x))
        S = Frame(S.o, F.yaw + math.atan2(d.y, d.x))
        b.box(rail, S, 0, L, -0.035, 0.035, z + h - 0.06, z + h)
        b.box(rail, S, 0, L, -0.025, 0.025, z + 0.06, z + 0.11, skip='-x+x')
        k = max(1, int(L / spacing))
        for i in range(1, k):
            x = L * i / k
            b.box(rail, S, x - 0.015, x + 0.015, -0.015, 0.015, z + 0.11, z + h - 0.06, skip='-z+z')
        for x in (0.0, L):
            b.box(rail, S, x - 0.045, x + 0.045, -0.045, 0.045, z, z + h + 0.05)
        if col:
            b.col('wood', S, 0, L, -0.04, 0.04, z, z + h)


def sweep(b, mat, path, z0, profile, closed=False, caps=True):
    """Extrudes a profile [(out, dz), ...] (out = offset outward from the path, bottom to top) along a
    2D polyline in the building frame. The path runs with the OUTSIDE on its right (footprint walked
    counter-clockwise). Mitred corners. Used for cornices, string courses, plinth chamfers."""
    P = [Vector((p[0], p[1])) for p in path]
    n = len(P)

    def normal(i, j):
        d = (P[j] - P[i]).normalized()
        return Vector((d.y, -d.x))

    offs = []
    for i in range(n):
        if closed:
            n0, n1 = normal(i - 1, i), normal(i, (i + 1) % n)
        else:
            n0 = normal(max(0, i - 1), max(1, i)) if i > 0 else normal(0, 1)
            n1 = normal(i, i + 1) if i < n - 1 else normal(n - 2, n - 1)
        m = (n0 + n1)
        m = m / max(1e-6, m.length)
        k = 1.0 / max(0.2, m.dot(n0))
        offs.append(m * k)
    rings = []
    for i in range(n):
        rings.append([Vector((P[i].x + offs[i].x * o, P[i].y + offs[i].y * o, z0 + dz)) for (o, dz) in profile])
    segs = n if closed else n - 1
    for i in range(segs):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(len(profile) - 1):
            q = [r0[k], r1[k], r1[k + 1], r0[k + 1]]
            nrm = _newell(q)
            d = (P[(i + 1) % n] - P[i]).normalized()
            out_n = Vector((d.y, -d.x, 0))
            # orient: faces point away from the wall/path (outward or up/down)
            mid = (q[0] + q[1] + q[2] + q[3]) / 4
            base = Vector(((P[i].x + P[(i + 1) % n].x) / 2, (P[i].y + P[(i + 1) % n].y) / 2, mid.z))
            ref = (mid - base)
            if ref.length < 1e-6:
                ref = out_n
            b.poly(mat, q, normal=(nrm if nrm.dot(ref) > 0 else -nrm))
    if caps and not closed:
        for i, sgn in ((0, -1), (n - 1, 1)):
            d = (P[1] - P[0]).normalized() if i == 0 else (P[-1] - P[-2]).normalized()
            pts = rings[i] + [Vector((P[i].x, P[i].y, z0 + profile[-1][1])), Vector((P[i].x, P[i].y, z0 + profile[0][1]))]
            b.poly(mat, pts, normal=Vector((d.x * sgn, d.y * sgn, 0)))


CORNICE = [(0.0, 0.0), (0.05, 0.0), (0.05, 0.06), (0.11, 0.11), (0.2, 0.22), (0.3, 0.3), (0.3, 0.4), (0.0, 0.4)]
STRING = [(0.0, 0.0), (0.035, 0.02), (0.05, 0.06), (0.05, 0.13), (0.0, 0.16)]


# ---- roofs -------------------------------------------------------------------------------------
def roof(b, x0, x1, y0, y1, z_wall, kind='gable', pitch=42.0, overhang=0.45, verge=0.3, thick=0.18, mat='bld_roof_tiles',
         under='bld_wood_planks', fascia='bld_wood_paint', proj=0.3, gutters='bld_roof_tin', ridge_mat=None,
         mansard=(68.0, 0.55), col='brick', downpipes=None, band=0.35, damage=None, parapet=0.9):
    """Roof over the outer footprint x0..x1, y0..y1 whose walls end at z_wall (the cornice top, which
    projects `proj` from the walls: the roof underside clears it). kind: 'gable' (ridge along x, eaves
    front and back, gables at the sides), 'hip', 'mansard' (gable type with a steep lower and a flat
    upper slope; mansard=(lower pitch, lower slope's horizontal depth)), 'mansard_hip', 'shed' (one slope
    falling to the front), 'flat' (deck behind parapet walls `parapet` m high). Builds slabs with thickness (tiles on top, boarded soffit under, fascia at the
    eaves), ridge and hip tiles, gutters and downpipes, roof colliders (stepped bands). Returns a dict
    with 'clip' (gable wall clip planes per side), 'z_ridge', 'top(x, y)' (roof surface height),
    'wall_top' (eave wall height at the outer face). damage: a Damage (or the old dict(seed, holes)) - holes
    torn along the tile courses with battens and rafters showing (some broken), slipped and fallen tiles,
    hanging gutters, broken downpipes, the collapsed corner cut away (colliders too)."""
    DM = Damage.of(damage)
    if kind == 'flat':
        # tar-paper deck just above the top ceiling, hidden behind parapet walls (shell raises the
        # walls by `parapet`); falls to the back for drainage
        zt = z_wall + 0.15
        b.fpoly(mat, b.F, [(x0, y0, zt + 0.06), (x1, y0, zt + 0.06), (x1, y1, zt), (x0, y1, zt)], (0, 0, 1))
        if col:
            b.col(col, b.F, x0, x1, y0, y1, z_wall, zt + 0.03)
        return {'clip': {}, 'z_ridge': zt, 'z_edge': zt, 'wall_top': z_wall + parapet, 'top_at': lambda d: zt,
                'prof': [(0.0, 0.0), (1.0, 0.0)], 'eave_y': (y0, y1)}
    if mat == 'bld_thatch' and fascia == 'bld_wood_paint':
        fascia = 'bld_thatch'
    tp = math.tan(math.radians(pitch))
    W, D = x1 - x0, y1 - y0
    zc = proj * tp + thick / math.cos(math.radians(pitch))
    z_plate = z_wall + zc           # roof surface above the wall's outer face line
    dy = D / 2 + overhang           # horizontal run from the eave edge to the ridge (gable types)
    if kind in ('mansard', 'mansard_hip'):
        p1, a = math.tan(math.radians(mansard[0])), mansard[1]
        prof = [(0.0, 0.0), (overhang + a, (overhang + a) * p1), (dy, (overhang + a) * p1 + (dy - overhang - a) * tp)]
        z_edge = z_plate - overhang * p1
        cth = [thick / math.cos(math.atan(p1)), thick / math.cos(math.radians(pitch))]
    elif kind == 'shed':
        prof = [(0.0, 0.0), (D + 2 * overhang, (D + 2 * overhang) * tp)]
        z_edge = z_plate - overhang * tp
        cth = [thick / math.cos(math.radians(pitch))]
    else:
        prof = [(0.0, 0.0), (dy, dy * tp)]
        z_edge = z_plate - overhang * tp
        cth = [thick / math.cos(math.radians(pitch))]
    if kind in ('hip', 'mansard_hip'):
        dx_h = min(W, D) / 2 + overhang
        prof = [(i, h) for (i, h) in prof if i <= dx_h + 1e-6]
    ex0, ex1, ey0, ey1 = x0 - overhang, x1 + overhang, y0 - overhang, y1 + overhang
    gx0, gx1 = x0 - verge, x1 + verge
    z_ridge = z_edge + prof[-1][1]

    def slab_poly(top_pts, vthick, edge_flags, m_top=mat):
        """top_pts: polygon on the roof surface; edges flagged 'eave'/'verge' get a fascia face."""
        b.poly(m_top, top_pts, normal=_newell(top_pts) if _newell(top_pts).z > 0 else -_newell(top_pts))
        bot = [p - Vector((0, 0, vthick)) for p in top_pts]
        if under:
            nb = _newell(bot)
            b.poly(under, bot, normal=nb if nb.z < 0 else -nb)
        for k, flag in enumerate(edge_flags):
            if not flag:
                continue
            a, c = top_pts[k], top_pts[(k + 1) % len(top_pts)]
            q = [a, c, c - Vector((0, 0, vthick)), a - Vector((0, 0, vthick))]
            cen = sum(top_pts, Vector()) / len(top_pts)
            mid = (a + c) / 2
            out_n = Vector((mid.x - cen.x, mid.y - cen.y, 0))
            b.poly(fascia if flag == 'eave' else (fascia if flag == 'verge' else mat), q, normal=out_n)

    segs = list(zip(prof, prof[1:]))
    if kind in ('gable', 'mansard', 'shed'):
        sides = (-1, 1) if kind != 'shed' else (-1,)
        for sgn in sides:
            for si, ((i0, h0), (i1, h1)) in enumerate(segs):
                if sgn < 0:
                    ya, yb = ey0 + i0, ey0 + i1
                else:
                    ya, yb = ey1 - i0, ey1 - i1
                za, zb = z_edge + h0, z_edge + h1
                pts = [Vector((gx0, ya, za)), Vector((gx1, ya, za)), Vector((gx1, yb, zb)), Vector((gx0, yb, zb))]
                flags = ['eave' if si == 0 else None, 'verge', ('eave' if kind == 'shed' else None), 'verge']
                if DM is None or not _damaged_slope(b, pts, cth[min(si, len(cth) - 1)], flags, DM, mat, under, fascia):
                    slab_poly(pts, cth[min(si, len(cth) - 1)], flags)
        # ridge tiles
        rm = ridge_mat or mat
        if kind != 'shed':
            _cyl_trimmed(b, DM, rm, (gx0 - 0.02, (y0 + y1) / 2, z_ridge - 0.02), (gx1 + 0.02, (y0 + y1) / 2, z_ridge - 0.02), 0.13, segs=6,
                         arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))
            for xx in (gx0 - 0.02, gx1 + 0.02):
                pass
    else:  # hip types: rings of trapezoids, flat deck if any
        for si, ((i0, h0), (i1, h1)) in enumerate(segs):
            za, zb = z_edge + h0, z_edge + h1
            o0 = (ex0 + i0, ex1 - i0, ey0 + i0, ey1 - i0)
            o1 = (ex0 + i1, ex1 - i1, ey0 + i1, ey1 - i1)
            if o1[0] > o1[1]:
                xm = (ex0 + ex1) / 2
                o1 = (xm, xm, o1[2], o1[3])
            if o1[2] > o1[3]:
                ym = (ey0 + ey1) / 2
                o1 = (o1[0], o1[1], ym, ym)
            c0 = [Vector((o0[0], o0[2], za)), Vector((o0[1], o0[2], za)), Vector((o0[1], o0[3], za)), Vector((o0[0], o0[3], za))]
            c1 = [Vector((o1[0], o1[2], zb)), Vector((o1[1], o1[2], zb)), Vector((o1[1], o1[3], zb)), Vector((o1[0], o1[3], zb))]
            for k in range(4):
                pts = [c0[k], c0[(k + 1) % 4], c1[(k + 1) % 4], c1[k]]
                # drop degenerate (triangle) duplicates
                clean = []
                for p in pts:
                    if not clean or (p - clean[-1]).length > 1e-6:
                        clean.append(p)
                if len(clean) > 1 and (clean[0] - clean[-1]).length < 1e-6:
                    clean.pop()
                if len(clean) < 3:
                    continue
                flags = ['eave' if si == 0 else None] + [None] * (len(clean) - 1)
                if DM is None or not _damaged_slope(b, clean, cth[min(si, len(cth) - 1)], flags, DM, mat, under, fascia):
                    slab_poly(clean, cth[min(si, len(cth) - 1)], flags)
            # hip tiles along the corner lines
            for k in range(4):
                _cyl_trimmed(b, DM, ridge_mat or mat, c0[k] + Vector((0, 0, -0.02)), c1[k] + Vector((0, 0, -0.02)), 0.11, segs=4,
                             arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))
        if (ex1 - ex0) != (ey1 - ey0):
            last = prof[-1][0]
            r0, r1 = Vector((ex0 + last, (ey0 + ey1) / 2, z_ridge)), Vector((ex1 - last, (ey0 + ey1) / 2, z_ridge))
            if (r1 - r0).length > 0.05:
                _cyl_trimmed(b, DM, ridge_mat or mat, r0 - Vector((0.05, 0, 0.02)), r1 + Vector((0.05, 0, -0.02)), 0.13, segs=6,
                             arc=(-math.pi / 2 - 0.9, -math.pi / 2 + 0.9 + math.pi), caps=(False, False))
    # gutters along the eaves (half-round, hung in front of the fascia), downpipes
    if gutters:
        gr = 0.075
        zg = z_edge - cth[0] * 0.45
        eaves = []
        if kind in ('gable', 'mansard'):
            eaves = [((gx0, ey0 - gr), (gx1, ey0 - gr)), ((gx0, ey1 + gr), (gx1, ey1 + gr))]
        elif kind == 'shed':
            eaves = [((gx0, ey0 - gr), (gx1, ey0 - gr))]
        else:
            eaves = [((ex0 - gr, ey0 - gr), (ex1 + gr, ey0 - gr)), ((ex0 - gr, ey1 + gr), (ex1 + gr, ey1 + gr)),
                     ((ex0 - gr, ey0 - gr), (ex0 - gr, ey1 + gr)), ((ex1 + gr, ey0 - gr), (ex1 + gr, ey1 + gr))]
        for (a, c) in eaves:
            pa, pc = Vector((a[0], a[1], zg)), Vector((c[0], c[1], zg))
            if DM is not None:
                _gutter_damaged(b, DM, gutters, pa, pc, gr)
                continue
            b.cyl(gutters, pa, pc, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
            b.cyl(gutters, pa, pc, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)
        for (px, py) in (downpipes or []):
            sy = -1 if py < (y0 + y1) / 2 else 1
            yw = (y0 if sy < 0 else y1) + sy * 0.1
            ye = (ey0 - gr) if sy < 0 else (ey1 + gr)
            zpt = z_wall - 0.75
            zlow = 0.25
            if DM is not None:
                if DM.c and DM.z_break(px, yw) < z_wall + 0.5:
                    DM.add_spill('piece', what='pipe', x=px + (DM.rng.random() - 0.5) * 2, y=yw + sy * (0.5 + DM.rng.random()), L=1.5 + 2 * DM.rng.random(), mat=gutters)
                    continue
                if DM.rng.random() < DM.p['gutters'] * 0.5:
                    # torn off below a bracket: the lower length lies on the ground
                    zlow = 1.2 + 1.4 * DM.rng.random()
                    DM.add_spill('piece', what='pipe', x=px + (DM.rng.random() - 0.5) * 1.2, y=yw + sy * (0.4 + 0.8 * DM.rng.random()), L=zlow - 0.1, mat=gutters)
            b.cyl(gutters, (px, ye, zg - 0.03), (px, ye, zpt + 0.3), 0.05, segs=6, caps=(False, False))
            b.cyl(gutters, (px, ye, zpt + 0.3), (px, yw, zpt), 0.05, segs=6, caps=(False, False))
            b.cyl(gutters, (px, yw, zpt), (px, yw, zlow), 0.05, segs=6, caps=(False, zlow > 0.3))
            if zlow <= 0.3:
                b.cyl(gutters, (px, yw, 0.25), (px, yw + sy * 0.22, 0.05), 0.05, segs=6, caps=(False, True))
            for zz in (1.4, 4.2):
                if zz < zpt - 0.2 and zz > zlow:
                    b.box('bld_iron', b.F, px - 0.06, px + 0.06, min(yw, yw - sy * 0.1) if sy > 0 else yw, max(yw, yw - sy * 0.1) if sy < 0 else yw, zz, zz + 0.025,
                          skip='-z' + ('+y' if sy < 0 else '-y'))
    # colliders: stepped bands filling the attic under the roof surface
    def top_at(dist):
        """Roof surface height at horizontal distance `dist` inward from the eave edge."""
        for (i0, h0), (i1, h1) in zip(prof, prof[1:]):
            if dist <= i1 + 1e-9:
                return z_edge + h0 + (h1 - h0) * (dist - i0) / max(1e-9, i1 - i0)
        return z_edge + prof[-1][1]

    def inset_at(z):
        """Horizontal inset from the eave edge where the roof surface reaches height z."""
        for (i0, h0), (i1, h1) in zip(prof, prof[1:]):
            if z <= z_edge + h1 + 1e-9:
                return i0 + (i1 - i0) * (z - z_edge - h0) / max(1e-9, h1 - h0)
        return prof[-1][0]

    if col:
        cut = DM.collapse_rect() if (DM is not None and DM.c) else None
        z = z_wall
        while z < z_ridge - 0.05:
            zt = min(z_ridge, z + band)
            ins = max(overhang, inset_at((z + zt) / 2))
            if kind in ('gable', 'mansard'):
                box = (x0, x1, ey0 + ins, ey1 - ins)
            elif kind == 'shed':
                box = (x0, x1, ey0 + ins, y1)
            else:
                box = (ex0 + ins, ex1 - ins, ey0 + ins, ey1 - ins)
            for (bx0, bx1, by0, by1) in (_box_minus(box, cut) if cut else [box]):
                b.col(col, b.F, bx0, bx1, by0, by1, z, zt)
            z = zt
    # clip planes for the gable walls (side walls): wall u runs along y (left wall: from y1 to y0;
    # right wall: from y0 to y1). Keep z <= roof underside.
    clips = {}
    if kind in ('gable', 'mansard', 'shed'):
        for side in ('left', 'right'):
            planes = []
            for si, ((i0, h0), (i1, h1)) in enumerate(segs):
                slope = (h1 - h0) / max(1e-9, i1 - i0)
                vt = cth[min(si, len(cth) - 1)]
                for sgn in ((-1, 1) if kind != 'shed' else (-1,)):
                    # roof underside along y: z = z_edge - vt + h0 + slope * (dist - i0), dist from that eave
                    # front eave at y = ey0: dist = y - ey0;  back eave at y = ey1: dist = ey1 - y.
                    # wall u: right wall u = y - y0; left wall u = y1 - y.
                    c0 = z_edge - vt + h0 - slope * i0
                    if side == 'right':
                        # y = u + y0
                        if sgn < 0:   # z <= c0 + slope * (u + y0 - ey0)
                            planes.append((-slope, 1.0, c0 + slope * (y0 - ey0)))
                        else:         # z <= c0 + slope * (ey1 - y0 - u)
                            planes.append((slope, 1.0, c0 + slope * (ey1 - y0)))
                    else:
                        # y = y1 - u
                        if sgn < 0:   # z <= c0 + slope * (y1 - u - ey0)
                            planes.append((slope, 1.0, c0 + slope * (y1 - ey0)))
                        else:         # z <= c0 + slope * (ey1 - y1 + u)
                            planes.append((-slope, 1.0, c0 + slope * (ey1 - y1)))
            clips[side] = planes
    return {'clip': clips, 'z_ridge': z_ridge, 'z_edge': z_edge, 'wall_top': z_plate - cth[0], 'top_at': top_at,
            'prof': prof, 'eave_y': (ey0, ey1)}


def chimney(b, x, y, w, d, z_from, z_top, mat='bld_brick_red', top_mat='bld_brick_dark', cap='bld_concrete', col='brick'):
    """Brick chimney stack from z_from (inside the roof) to z_top, sooty top courses, corbelled band,
    concrete cover slab on brick piers."""
    F = b.F
    zs = z_top - 0.55
    b.box(mat, F, x - w / 2, x + w / 2, y - d / 2, y + d / 2, z_from, zs, skip='-z+z')
    b.box(top_mat, F, x - w / 2, x + w / 2, y - d / 2, y + d / 2, zs, z_top - 0.2, skip='-z')
    b.box(top_mat, F, x - w / 2 - 0.05, x + w / 2 + 0.05, y - d / 2 - 0.05, y + d / 2 + 0.05, z_top - 0.2, z_top - 0.06)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box(top_mat, F, x + sx * (w / 2 - 0.06) - 0.06, x + sx * (w / 2 - 0.06) + 0.06, y + sy * (d / 2 - 0.06) - 0.06,
                  y + sy * (d / 2 - 0.06) + 0.06, z_top - 0.06, z_top + 0.12, skip='-z+z')
    b.box(cap, F, x - w / 2 - 0.08, x + w / 2 + 0.08, y - d / 2 - 0.08, y + d / 2 + 0.08, z_top + 0.12, z_top + 0.18)
    if col:
        b.col(col, F, x - w / 2, x + w / 2, y - d / 2, y + d / 2, z_from, z_top + 0.18)


def steps(b, F, x0, x1, y_face, n, rise=0.17, going=0.3, z_top=0.0, mat='bld_stone_plinth', col='concrete', depth=0.6):
    """Entrance steps in front of a face at y_face (frame F; the steps go toward -y, i.e. outside), the
    top tread at z_top, n steps going down, each block reaching `depth` below the floor so the stair
    never floats on sloping ground."""
    zb = z_top - depth
    for k in range(n):
        z = z_top - k * rise
        ya = y_face - (k + 1) * going
        b.box(mat, F, x0 - 0.0, x1, ya, y_face - k * going, zb, z, skip='-z' + ('+y' if k == 0 else ''))
        if col:
            b.col(col, F, x0, x1, ya, y_face - k * going, zb, z)


def balcony(b, F, x0, x1, depth, z, mat='bld_concrete', rail='bld_iron', brackets=2):
    """Balcony slab projecting `depth` outward (-y in the wall frame) at floor level z, with an iron
    railing and console brackets."""
    b.box(mat, F, x0, x1, -depth, 0.0, z - 0.14, z, skip='+y')
    for i in range(brackets):
        bx = x0 + 0.2 + (x1 - x0 - 0.4) * i / max(1, brackets - 1)
        b.fpoly(mat, F, [(bx - 0.06, 0, z - 0.14), (bx - 0.06, -depth + 0.1, z - 0.14), (bx - 0.06, 0, z - 0.6)], (-1, 0, 0))
        b.fpoly(mat, F, [(bx + 0.06, 0, z - 0.14), (bx + 0.06, 0, z - 0.6), (bx + 0.06, -depth + 0.1, z - 0.14)], (1, 0, 0))
        b.fpoly(mat, F, [(bx - 0.06, -depth + 0.1, z - 0.14), (bx + 0.06, -depth + 0.1, z - 0.14), (bx + 0.06, 0, z - 0.6), (bx - 0.06, 0, z - 0.6)], (0, -1, -1))
    h = 1.0
    path = [(x0 + 0.03, -0.03), (x0 + 0.03, -depth + 0.03), (x1 - 0.03, -depth + 0.03), (x1 - 0.03, -0.03)]
    for a, c in zip(path, path[1:]):
        L = math.hypot(c[0] - a[0], c[1] - a[1])
        S = F.sub(a[0], a[1], 0, math.atan2(c[1] - a[1], c[0] - a[0]))
        b.box(rail, S, 0, L, -0.02, 0.02, z + h - 0.04, z + h)
        b.box(rail, S, 0, L, -0.012, 0.012, z + 0.06, z + 0.09, skip='-x+x')
        k = max(1, int(L / 0.11))
        for i in range(k + 1):
            xx = L * i / k
            b.box(rail, S, xx - 0.008, xx + 0.008, -0.008, 0.008, z, z + h - 0.04, skip='-z+z')
        b.col('steel', S, 0, L, -0.03, 0.03, z, z + h)
    b.col('concrete', F, x0, x1, -depth, 0.0, z - 0.14, z)


def rubble(b, cx, cy, r, h, seed=3, mats=('bld_brick_red', 'bld_plaster_ochre'), n=14, col='brick'):
    """Pile of broken masonry: a rubble heap (see heap()) round (cx, cy), radius r, height h; mats[1] is the
    plaster of the wall it came from."""
    heap(b, cx, cy, r, r * 0.8, h, _rng(seed), wall=mats[1] if len(mats) > 1 else 'bld_plaster_grey', chunks=n + 6,
         timber=1, tiles=2 if 'bld_roof_tiles' in mats else 0, col=col)


# ---- furniture (each also cover) ----------------------------------------------------------------
def table(b, F, x, y, w=1.2, d=0.8, h=0.76, mat='bld_door', yaw=0.0, col=True):
    S = F.sub(x, y, 0, yaw)
    b.box(mat, S, -w / 2, w / 2, -d / 2, d / 2, h - 0.035, h)
    b.box(mat, S, -w / 2 + 0.06, w / 2 - 0.06, -d / 2 + 0.06, d / 2 - 0.06, h - 0.13, h - 0.035, skip='+z')
    for sx in (-1, 1):
        for sy in (-1, 1):
            lx, ly = sx * (w / 2 - 0.08), sy * (d / 2 - 0.08)
            b.box(mat, S, lx - 0.028, lx + 0.028, ly - 0.028, ly + 0.028, 0.0, h - 0.035, skip='-z+z')
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def chair(b, F, x, y, yaw=0.0, mat='bld_door'):
    """Bentwood-style kitchen chair (seat 0.45 m). Faces +y of its own frame (back at -y)."""
    S = F.sub(x, y, 0, yaw)
    s = 0.21
    b.box(mat, S, -s, s, -s, s, 0.43, 0.46)
    for sx in (-1, 1):
        b.box(mat, S, sx * (s - 0.03) - 0.016, sx * (s - 0.03) + 0.016, s - 0.046, s - 0.014, 0.0, 0.43, skip='-z+z')
        b.box(mat, S, sx * (s - 0.03) - 0.016, sx * (s - 0.03) + 0.016, -s + 0.014, -s + 0.046, 0.0, 0.92, skip='-z')
    b.box(mat, S, -s + 0.014, s - 0.014, -s + 0.012, -s + 0.048, 0.76, 0.9, skip='-x+x')


def bed(b, F, x, y, yaw=0.0, w=1.0, L=2.0, frame='bld_door', linen='bld_textile', col=True):
    """Wooden bed with head- and footboard, mattress, eiderdown (pierzyna) and pillows. Head at -y."""
    S = F.sub(x, y, 0, yaw)
    b.box(frame, S, -w / 2, w / 2, -L / 2, -L / 2 + 0.05, 0.0, 1.05)
    b.box(frame, S, -w / 2, w / 2, L / 2 - 0.05, L / 2, 0.0, 0.7)
    for sx in (-1, 1):
        b.box(frame, S, sx * w / 2 - (0.04 if sx > 0 else 0), sx * w / 2 + (0.04 if sx < 0 else 0), -L / 2 + 0.05, L / 2 - 0.05, 0.22, 0.42, skip='-y+y')
    b.box(linen, S, -w / 2 + 0.03, w / 2 - 0.03, -L / 2 + 0.05, L / 2 - 0.05, 0.42, 0.58)
    b.box(linen, S, -w / 2 + 0.01, w / 2 - 0.01, -L / 2 + 0.55, L / 2 - 0.08, 0.58, 0.74, skip='-z')
    b.box(linen, S, -w / 2 + 0.12, w / 2 - 0.12, -L / 2 + 0.08, -L / 2 + 0.5, 0.58, 0.75, skip='-z')
    if col:
        b.col('wood', S, -w / 2, w / 2, -L / 2, L / 2, 0.0, 0.7)


def wardrobe(b, F, x, y, yaw=0.0, w=1.1, d=0.58, h=2.05, mat='bld_door', col=True):
    """Two-door wardrobe (szafa) with a cornice and plinth; front toward -y of its frame."""
    S = F.sub(x, y, 0, yaw)
    b.box(mat, S, -w / 2, w / 2, -d / 2, d / 2, 0.1, h - 0.1, skip='-z+z')
    b.box(mat, S, -w / 2 + 0.02, w / 2 - 0.02, -d / 2 + 0.02, d / 2, 0.0, 0.1, skip='-z')
    b.box(mat, S, -w / 2 - 0.04, w / 2 + 0.04, -d / 2 - 0.04, d / 2, h - 0.1, h)
    for sx in (-1, 1):
        b.panel_grid(mat, S, (0.0 if sx > 0 else -w / 2 + 0.03), (w / 2 - 0.03 if sx > 0 else 0.0), 0.15, h - 0.15, -d / 2 - 0.02, -d / 2, 1, 1, 0.08, 0.08, inset=0.008, back=False)
    b.box('bld_iron', S, -0.06, -0.035, -d / 2 - 0.045, -d / 2 - 0.02, 1.0, 1.12)
    b.box('bld_iron', S, 0.035, 0.06, -d / 2 - 0.045, -d / 2 - 0.02, 1.0, 1.12)
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def tiled_stove(b, F, x, y, yaw=0.0, w=0.75, d=0.6, h=2.3, col=True):
    """Tiled room stove (piec kaflowy): plinth, tiled body, cornice, iron fire and ash doors at -y."""
    S = F.sub(x, y, 0, yaw)
    t = 'bld_stove_tiles'
    b.box(t, S, -w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.03, d / 2 + 0.03, 0.0, 0.18)
    b.box(t, S, -w / 2, w / 2, -d / 2, d / 2, 0.18, h - 0.22, skip='-z+z')
    b.box(t, S, -w / 2 - 0.05, w / 2 + 0.05, -d / 2 - 0.05, d / 2 + 0.05, h - 0.22, h - 0.12)
    b.box(t, S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, h - 0.12, h)
    b.box('bld_iron', S, -0.13, 0.13, -d / 2 - 0.015, -d / 2, 0.55, 0.78, skip='+y')
    b.box('bld_iron', S, -0.1, 0.1, -d / 2 - 0.015, -d / 2, 0.25, 0.38, skip='+y')
    if col:
        b.col('brick', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def kitchen_range(b, F, x, y, yaw=0.0, w=1.1, d=0.65, col=True):
    """Tiled coal range (kuchnia kaflowa) with an iron hot plate, oven door and a towel rail; front -y."""
    S = F.sub(x, y, 0, yaw)
    t = 'bld_stove_tiles'
    b.box(t, S, -w / 2, w / 2, -d / 2, d / 2, 0.0, 0.8, skip='-z+z')
    b.box('bld_iron', S, -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2, 0.8, 0.84)
    b.box('bld_iron', S, 0.05, 0.42, -d / 2 - 0.015, -d / 2, 0.3, 0.62, skip='+y')
    b.box('bld_iron', S, -0.4, -0.15, -d / 2 - 0.015, -d / 2, 0.5, 0.68, skip='+y')
    b.cyl('bld_iron', S.p(-w / 2 + 0.05, -d / 2 - 0.06, 0.72), S.p(w / 2 - 0.05, -d / 2 - 0.06, 0.72), 0.008, segs=4, caps=(False, False))
    if col:
        b.col('brick', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, 0.84)


def counter(b, F, x, y, w=3.0, d=0.6, h=0.95, yaw=0.0, mat='bld_door', front='bld_wood_paint', col=True):
    """Shop counter (lada): panelled front toward -y, worktop."""
    S = F.sub(x, y, 0, yaw)
    b.box(mat, S, -w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.04, d / 2, h - 0.04, h)
    b.box(front, S, -w / 2, w / 2, -d / 2 + 0.02, d / 2 - 0.02, 0.0, h - 0.04, skip='-z+z-y')
    n = max(1, int(round(w / 0.7)))
    b.panel_grid(front, S, -w / 2, w / 2, 0.0, h - 0.04, -d / 2, -d / 2 + 0.02, n, 1, 0.08, 0.08, inset=0.01, back=False)
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def shelves(b, F, x, y, w=2.0, d=0.38, h=2.4, n=5, yaw=0.0, mat='bld_door', goods=True, seed=5, col=True):
    """Wall shelving (regal) with a few boxes and jars on the shelves; open side toward -y."""
    S = F.sub(x, y, 0, yaw)
    rng = _rng(seed)
    b.box(mat, S, -w / 2, w / 2, d / 2 - 0.02, d / 2, 0.0, h, skip='-z+z+y')
    for sx in (-1, 1):
        b.box(mat, S, sx * w / 2 - (0.03 if sx > 0 else 0), sx * w / 2 + (0.03 if sx < 0 else 0), -d / 2, d / 2, 0.0, h, skip='-z')
    for k in range(n + 1):
        z = 0.1 + (h - 0.15) * k / n
        b.box(mat, S, -w / 2 + 0.03, w / 2 - 0.03, -d / 2, d / 2 - 0.02, z, z + 0.025, skip='-x+x+y')
        if goods and 0 < k < n:
            xx = -w / 2 + 0.08
            while xx < w / 2 - 0.2:
                bw = 0.1 + 0.18 * rng.random()
                bh = 0.12 + 0.2 * rng.random()
                if rng.random() < 0.45:
                    m = ('bld_textile', 'bld_wood_planks', 'bld_window_frame', 'bld_wood_paint')[int(rng.random() * 4)]
                    b.box(m, S, xx, xx + bw, -d / 2 + 0.05, d / 2 - 0.06, z + 0.025, z + 0.025 + bh, skip='-z+y')
                xx += bw + 0.05 + 0.16 * rng.random()
    if col:
        b.col('wood', S, -w / 2, w / 2, -d / 2, d / 2, 0.0, h)


def bench(b, F, x, y, w=1.4, yaw=0.0, mat='bld_door'):
    S = F.sub(x, y, 0, yaw)
    b.box(mat, S, -w / 2, w / 2, -0.17, 0.17, 0.42, 0.46)
    for sx in (-1, 1):
        b.box(mat, S, sx * (w / 2 - 0.1) - 0.03, sx * (w / 2 - 0.1) + 0.03, -0.14, 0.14, 0.0, 0.42, skip='-z+z')


# ================================================================================================
# 5. Shell from a spec: exterior walls with openings and their fittings, plinth, string courses,
#    cornice, floors, roof with gables and chimneys
# ================================================================================================
def shell(b, spec):
    """Builds the outer shell of a rectangular building from a small spec (dict):

    w, d            outer footprint (x: -w/2..w/2, y: -d/2..d/2; front = -y)
    t               exterior wall thickness
    storeys         floor-to-floor heights, e.g. [3.45, 3.3]; floor levels are their running sums
    slab            floor slab thickness (the ceiling of a storey is the next level - slab)
    wall, inner     outer / inner wall materials
    plinth          dict(mat, top, proj) - plinth band from -0.6 to `top`
    string          dict(mat, levels=[storey indices]) - string courses at those floor levels
    cornice         dict(mat, profile) - crowning cornice under the eaves (along the eave sides)
    quoins          material of corner pilaster strips (or None)
    roof            dict(kind, pitch, overhang, verge, mat, ...) passed to roof()
    openings        {'front'|'back'|'left'|'right': [dict(kind, c, w, h, sill, storey, ...)]}
                    c = centre along the side in building x (front/back) or y (left/right)
    gable_openings  {'left'|'right': [dict(...)]} windows in the gables (storey = len(storeys) = attic)
    floors          per level above ground: dict(holes=[(x0, x1, y0, y1)], regions=[...], top=material)
    ground          dict(top=material, regions=[...]) for the ground floor
    chimneys        [(x, y, w, d)]
    cover_upper     also COVER_ points at upper-floor windows (default False: the game's AI navigates in
                    2D only and would walk to the spot under the window on the ground floor)
    damage          a Damage (see class Damage), or a dict of its options (level, seed, holes, ...; the old
                    keys seed/holes/roof/glass/rubble still work) - battle-damaged variant: everything
                    (walls, windows, doors, roof, floors, the collapsed corner, rubble) follows it
    gable           material of the gable triangles (default: the wall material)
    spalls          plaster spalls (geometry) per 10 m2 of plastered facade, e.g. 0.4
    Returns a dict with the levels, z_wall, the roof info and the wall frames per side."""
    w, d, t = spec['w'], spec['d'], spec['t']
    x0, x1, y0, y1 = -w / 2, w / 2, -d / 2, d / 2
    levels = [0.0]
    for h in spec['storeys']:
        levels.append(levels[-1] + h)
    slab_t = spec.get('slab', 0.3)
    z_wall = levels[-1]
    wall_m = spec.get('wall', 'bld_plaster_ochre')
    inner_m = spec.get('inner', 'bld_interior_plaster')
    pl = spec.get('plinth', dict(mat='bld_stone_plinth', top=0.45, proj=0.04))
    rf = dict(spec.get('roof', {}))
    D = Damage.of(spec.get('damage'))
    if D is not None:
        D.levels = levels[:len(spec['storeys'])]
        if D.p['holes_total'] is not None:
            D.p['holes'] = D.p['holes_total'] * 10.0 / (2 * (w + d))
        corner = D.p['collapse']
        if corner and D.c is None:
            names = ('front_left', 'front_right', 'back_left', 'back_right')
            if corner is True:
                corner = names[int(D.rng.random() * 4)]
            cx = x0 if 'left' in corner else x1
            cy = y0 if 'front' in corner else y1
            nst = len(spec['storeys'])
            zc = (levels[-2] + 0.45 + 0.5 * D.rng.random()) if nst >= 2 else (1.0 + 0.5 * D.rng.random())
            D.set_collapse(cx, cy, zc, z_wall + 0.4, max(2.4, min(4.4, min(w, d) * (0.42 + 0.08 * D.rng.random()))),
                           floor=levels[-2] if nst >= 2 else 0.0, inner=(x0 + t, x1 - t, y0 + t, y1 - t),
                           out=((1 if cx > 0 else -1) * 0.7071, (1 if cy > 0 else -1) * 0.7071), wall=spec.get('wall', 'bld_plaster_ochre'))
        rf['damage'] = D
    kind = rf.get('kind', 'gable')
    proj = spec.get('cornice', {}).get('proj', 0.3) if spec.get('cornice') else 0.12
    rf.setdefault('proj', proj)
    R = roof(b, x0, x1, y0, y1, z_wall, **{k: v for k, v in rf.items()})
    eave_top = R['wall_top']
    # --- openings to wall coordinates ---------------------------------------------------------
    # side: (p0, p1, along-axis sign): front walks +x at y0, right walks +y at x1, back walks -x at y1,
    # left walks -y at x0. u = distance from p0.
    sides = {
        'front': ((x0, y0), (x1, y0), lambda c: c - x0),
        'right': ((x1, y0), (x1, y1), lambda c: c - y0),
        'back': ((x1, y1), (x0, y1), lambda c: x1 - c),
        'left': ((x0, y1), (x0, y0), lambda c: y1 - c),
    }
    gable_sides = ('left', 'right') if kind in ('gable', 'mansard', 'shed') else ()
    frames = {}
    fittings = []
    for side, (p0, p1, to_u) in sides.items():
        ops = []
        for o in spec.get('openings', {}).get(side, []) + spec.get('gable_openings', {}).get(side, []):
            lvl = levels[o.get('storey', 0)] if o.get('storey', 0) < len(levels) else levels[-1]
            uc = to_u(o['c'])
            u0, u1 = uc - o['w'] / 2, uc + o['w'] / 2
            zb = lvl + o.get('sill', 0.0)
            zt = zb + o['h']
            kw = {k: v for k, v in o.items() if k not in ('c', 'w', 'h', 'sill', 'storey', 'kind')}
            kw.setdefault('frame_y', o.get('fy', 0.12 if o['kind'] == 'window' else 0.1))
            if o['kind'] in ('door', 'gate'):
                kw.setdefault('sill_mat', pl['mat'])
            op = Opening(o['kind'], u0, u1, zb, zt, **kw)
            op.level = lvl
            ops.append(op)
        long_side = side in ('front', 'back')
        caps = (True, True) if long_side else (False, False)
        surf = SURFACE.get(wall_m, 'brick')
        if side in gable_sides:
            # storey walls up to the attic floor, then the gable triangle clipped under the roof (its own
            # material if spec['gable'] is given, e.g. vertical boards on a log cottage); the attic is
            # covered by the roof's collision bands
            low = [o for o in ops if o.zb < z_wall]
            high = [o for o in ops if o.zb >= z_wall]
            Fw = wall(b, p0, p1, t, -0.6, z_wall, low, out=wall_m, inn=inner_m, caps=caps, top=False,
                      out_from=pl['top'] if pl else None, in_from=0.0, col=surf, spalls=spec.get('spalls', 0.0), damage=D)
            wall(b, p0, p1, t, z_wall, R['z_ridge'], high, out=spec.get('gable', wall_m), inn=inner_m, caps=caps,
                 clip=R['clip'].get(side, ()), col=None, spalls=spec.get('spalls', 0.0), damage=D)
        else:
            Fw = wall(b, p0, p1, t, -0.6, eave_top, ops, out=wall_m, inn=inner_m, caps=caps,
                      out_from=pl['top'] if pl else None, in_from=0.0, col=surf, spalls=spec.get('spalls', 0.0), damage=D)
        frames[side] = Fw
        # plinth band
        if pl:
            pr = pl.get('proj', 0.04)
            dvec = Vector((p1[0] - p0[0], p1[1] - p0[1], 0)).normalized()
            nout = Vector((dvec.y, -dvec.x, 0))
            ext = pr if long_side else 0.0
            q0 = Vector((p0[0], p0[1], 0)) + nout * pr - dvec * ext
            q1 = Vector((p1[0], p1[1], 0)) + nout * pr + dvec * ext
            pops = [Opening(o.kind, o.u0 + ext, o.u1 + ext, o.zb, o.zt, reveal_mat=pl['mat'], sill_mat=pl['mat'])
                    for o in ops if o.zb < pl['top']]
            wall(b, (q0.x, q0.y), (q1.x, q1.y), pr, -0.6, pl['top'], pops, out=pl['mat'], inn=None, caps=(long_side, long_side),
                 col=None, inner=False)
            # chamfered weathering on top of the plinth
        for o in ops:
            fittings.append((side, Fw, o))
    # --- fittings -------------------------------------------------------------------------------
    for side, Fw, o in fittings:
        kw = o.kw
        if o.kind == 'window':
            window(b, Fw, o.u0, o.u1, o.zb, o.zt, t, style=kw.get('style', 'cross'), fy=kw.get('frame_y', 0.12), glass=kw.get('glass', True),
                   surround=kw.get('surround'), head=kw.get('head'), shutters=kw.get('shutters'),
                   double=kw.get('double', False),
                   cover_z=o.level if kw.get('cover', True) and (o.level == 0.0 or spec.get('cover_upper')) else None,
                   bars=kw.get('bars', 1), transom=kw.get('transom', 0.3), lintel_mat=kw.get('lintel'), damage=D)
        elif o.kind in ('door', 'gate'):
            door(b, Fw, o.u0, o.u1, o.zb, o.zt, t, leaves=kw.get('leaves', 2 if o.kind == 'gate' else 1), fan=kw.get('fan', 0.0),
                 open_deg=kw.get('open', 92.0), glazed=kw.get('glazed', False), panels=kw.get('panels', (2, [1.0, 1.6])),
                 marker=(o.level == 0.0), fy=kw.get('frame_y', 0.1), opens=kw.get('opens'), damage=D)
            if kw.get('lintel') and not (D is not None and D.cuts(Fw, o.u0 - 0.2, o.u1 + 0.2, o.zt, o.zt + 0.3, y=t / 2)):
                lintel(b, Fw, o.u0, o.u1, o.zt, kw['lintel'])
        elif o.kind == 'shop':
            shop_window(b, Fw, o.u0, o.u1, o.zb, o.zt, t, cover_z=o.level, damage=D, **{k: v for k, v in kw.items() if k in ('mullions', 'fy')})
    if wall_m == 'bld_wood_logs':
        log_corners(b, x0, x1, y0, y1, pl['top'] if pl else 0.0, z_wall, t, damage=D)
    # --- string courses, quoins, cornice --------------------------------------------------------
    path_ccw = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    st = spec.get('string')
    if st:
        for li in st.get('levels', [1]):
            z = levels[li] - 0.1
            if D is not None and D.c:
                for sub in D.trim_path(path_ccw, z + 0.16, closed=True):
                    sweep(b, st['mat'], sub, z, st.get('profile', STRING))
            else:
                sweep(b, st['mat'], path_ccw, z, st.get('profile', STRING), closed=True)
            b.col('brick', b.F, x0 - 0.05, x1 + 0.05, y0 - 0.05, y0, z, z + 0.16)
    q = spec.get('quoins')
    if q:
        qw, qd = 0.42, 0.02
        for (cx, sx) in ((x0, 1), (x1, -1)):
            for (cy, sy) in ((y0, 1), (y1, -1)):
                zlo = pl['top'] if pl else 0.0
                zq = z_wall - 0.4
                if D is not None and D.c:
                    zq = min(zq, D.z_break(cx, cy) - 0.1)
                    if zq < zlo + 0.2:
                        continue
                b.box(q, b.F, min(cx, cx + sx * qw), max(cx, cx + sx * qw), cy - (qd if sy > 0 else 0) - (0 if sy > 0 else -qd) * 0, cy + (qd if sy < 0 else 0), zlo, zq, skip=('-z+z' if zq >= z_wall - 0.4 else '-z') + ('+y' if sy > 0 else '-y'))
                b.box(q, b.F, cx - (qd if sx > 0 else 0), cx + (qd if sx < 0 else 0), min(cy, cy + sy * qw), max(cy, cy + sy * qw), zlo, zq, skip=('-z+z' if zq >= z_wall - 0.4 else '-z') + ('+x' if sx > 0 else '-x'))
    cn = spec.get('cornice')
    if cn:
        prof = cn.get('profile', CORNICE)
        hgt = prof[-1][1]
        ret = cn.get('return', 0.45)
        if kind in ('gable', 'mansard', 'shed'):
            paths = [[(x0, y0 + ret), (x0, y0), (x1, y0), (x1, y0 + ret)]]
            if kind != 'shed':
                paths.append([(x1, y1 - ret), (x1, y1), (x0, y1), (x0, y1 - ret)])
            for pth in paths:
                for sub in (D.trim_path(pth, z_wall) if (D is not None and D.c) else [pth]):
                    sweep(b, cn['mat'], sub, z_wall - hgt, prof)
        elif D is not None and D.c:
            for sub in D.trim_path(path_ccw, z_wall, closed=True):
                sweep(b, cn['mat'], sub, z_wall - hgt, prof)
        else:
            sweep(b, cn['mat'], path_ccw, z_wall - hgt, prof, closed=True)
    # --- floors ---------------------------------------------------------------------------------
    ix0, ix1, iy0, iy1 = x0 + t, x1 - t, y0 + t, y1 - t
    g = spec.get('ground', {})
    slab(b, ix0, ix1, iy0, iy1, 0.0, 0.6, top=g.get('top', 'bld_floor_boards'), regions=g.get('regions', ()), bottom=None,
         col=g.get('col', 'concrete'))
    for li, fl in enumerate(spec.get('floors', []), start=1):
        if li >= len(levels):
            break
        slab(b, ix0, ix1, iy0, iy1, levels[li], slab_t, holes=fl.get('holes', ()), top=fl.get('top', 'bld_floor_boards'),
             regions=fl.get('regions', ()), bottom=inner_m, edge=fl.get('edge', 'bld_wood_paint'), damage=D)
    # attic floor (ceiling of the top storey)
    slab(b, ix0, ix1, iy0, iy1, z_wall, slab_t, top=None if kind == 'flat' else 'bld_wood_planks', bottom=inner_m, col='wood', damage=D)
    if kind == 'flat':
        zc = eave_top
        cm = spec.get('coping', 'bld_concrete')
        for (a0, a1, c0, c1) in ((x0 - 0.04, x1 + 0.04, y0 - 0.04, y0 + t + 0.03), (x0 - 0.04, x1 + 0.04, y1 - t - 0.03, y1 + 0.04),
                                 (x0 - 0.04, x0 + t + 0.03, y0 + t + 0.03, y1 - t - 0.03), (x1 - t - 0.03, x1 + 0.04, y0 + t + 0.03, y1 - t - 0.03)):
            b.box(cm, b.F, a0, a1, c0, c1, zc, zc + 0.07)
    for (cx, cy, cw, cd) in spec.get('chimneys', []):
        if D is not None and D.c and D.roof_gone(cx, cy):
            continue
        zr = R['top_at'](min(cy - R['eave_y'][0], R['eave_y'][1] - cy)) if kind != 'hip' else R['z_ridge']
        chimney(b, cx, cy, cw, cd, zr - 0.6, max(R['z_ridge'] + 0.6, zr + 0.9))
    if D is not None:
        D.finish(b)
    return {'levels': levels, 'z_wall': z_wall, 'roof': R, 'frames': frames, 'inner': (ix0, ix1, iy0, iy1), 'damage': D}


def portico(b, F, x0, x1, depth, h, n=4, mat='bld_plaster_white', roof_mat='bld_roof_tiles', pitch=28.0, steps_n=3,
            base='bld_stone_plinth'):
    """Columned porch (ganek of a Polish manor house) in front of a facade (wall frame F, outside is -y):
    raised platform with steps, n Tuscan columns, entablature and a triangular pediment with its own small
    roof running back into the wall. h: column height (top of the capitals) above floor level."""
    b.box(base, F, x0, x1, -depth, 0.0, -0.6, 0.0, skip='+y')
    b.col('concrete', F, x0, x1, -depth, 0.0, -0.6, 0.0)
    steps(b, F, x0 + 0.25, x1 - 0.25, -depth, steps_n)
    yc = -depth + 0.3
    for i in range(n):
        xc = x0 + 0.35 + (x1 - x0 - 0.7) * i / max(1, n - 1)
        b.box(mat, F, xc - 0.22, xc + 0.22, yc - 0.22, yc + 0.22, 0.0, 0.14)
        b.cyl(mat, F.p(xc, yc, 0.14), F.p(xc, yc, h - 0.2), 0.16, segs=10, caps=(False, False))
        b.cyl(mat, F.p(xc, yc, h - 0.2), F.p(xc, yc, h - 0.1), 0.19, segs=10, caps=(False, False))
        b.box(mat, F, xc - 0.23, xc + 0.23, yc - 0.23, yc + 0.23, h - 0.1, h, skip='+z')
        b.col('brick', F, xc - 0.17, xc + 0.17, yc - 0.17, yc + 0.17, 0.0, h)
    # entablature (architrave, frieze, cornice)
    b.box(mat, F, x0, x1, -depth, 0.0, h, h + 0.4, skip='+y')
    b.box(mat, F, x0 - 0.06, x1 + 0.06, -depth - 0.06, 0.0, h + 0.4, h + 0.48, skip='+y')
    # pediment: tympanum triangle and a little roof
    hp = (x1 - x0) / 2 * math.tan(math.radians(pitch))
    xm = (x0 + x1) / 2
    zb = h + 0.48
    b.fpoly(mat, F, [(x0, -depth + 0.02, zb), (x1, -depth + 0.02, zb), (xm, -depth + 0.02, zb + hp)], (0, -1, 0))
    b.fpoly(mat, F, [(x0, -depth + 0.02, zb), (x0, 0.0, zb), (x1, 0.0, zb), (x1, -depth + 0.02, zb)], (0, 0, 1))
    th = 0.12
    for sgn in (-1, 1):
        xe = x0 - 0.12 if sgn < 0 else x1 + 0.12
        ze = zb - 0.12 * math.tan(math.radians(pitch))
        top = [F.p(xe, -depth - 0.12, ze), F.p(xm, -depth - 0.12, zb + hp + 0.02), F.p(xm, 0.0, zb + hp + 0.02), F.p(xe, 0.0, ze)]
        top = [v + Vector((0, 0, th)) for v in top]
        n_ = _newell(top)
        b.poly(roof_mat, top, normal=n_ if n_.z > 0 else -n_)
        bot = [v - Vector((0, 0, th)) for v in top]
        b.poly('bld_wood_planks', bot, normal=-n_ if n_.z > 0 else n_)
        for (a, c) in ((top[0], top[1]), (top[3], top[0])):
            q = [a, c, c - Vector((0, 0, th)), a - Vector((0, 0, th))]
            b.poly(mat, q, normal=(F.dir(0, -1, 0) if abs((a - c).dot(F.ux)) > 1e-6 and a.z != c.z else F.dir(sgn, 0, 0)))
    b.col('wood', F, x0 - 0.1, x1 + 0.1, -depth - 0.1, 0.0, h, zb + hp * 0.5)


def log_corners(b, x0, x1, y0, y1, z0, z1, t, log=0.2, stick=0.28, mat='bld_wood_logs', damage=None):
    """Corner joints of a log house (wegly): the logs of the two walls cross alternately and their ends
    stick out past the corner, one course per `log` of height. damage: a Damage (no logs above a collapse)."""
    D = Damage.of(damage)
    k = 0
    z = z0
    while z < z1 - 0.05:
        zt = min(z1, z + log)
        for (cx, sx) in ((x0, -1), (x1, 1)):
            for (cy, sy) in ((y0, -1), (y1, 1)):
                if k % 2 == 0:   # log of the front/back wall runs on past the corner (along x)
                    xa, xb = (cx - stick, cx) if sx < 0 else (cx, cx + stick)
                    ya, yb = (cy, cy + t) if sy < 0 else (cy - t, cy)
                else:            # log of the side wall (along y)
                    xa, xb = (cx, cx + t) if sx < 0 else (cx - t, cx)
                    ya, yb = (cy - stick, cy) if sy < 0 else (cy, cy + stick)
                if D is not None and D.z_break(cx, cy) < zt:
                    continue
                b.box(mat, b.F, xa - 0.01, xb + 0.01, ya - 0.01, yb + 0.01, z + 0.012, zt - 0.012)
        z = zt
        k += 1


def shop_window(b, F, u0, u1, zb, zt, t, fy=0.08, mullions=2, frame='bld_wood_paint', cover_z=0.0, damage=None):
    """Shop display window: frame, mullions, a transom with small upper lights, glass, wooden sill board.
    damage: a Damage - the plate glass shattered (shards left in the frame) or gone."""
    D = Damage.of(damage)
    if D is not None and D.cuts(F, u0 - 0.1, u1 + 0.1, zb, zt + 0.15, y=t / 2):
        return
    fd, w = 0.1, 0.07
    b.ring(frame, F, u0, u1, zb, zt, w, fy, fy + fd, wb=0.08)
    ix0, ix1, iz0, iz1 = u0 + w, u1 - w, zb + 0.08, zt - w
    ztr = iz1 - 0.38
    b.box(frame, F, ix0, ix1, fy, fy + fd, ztr - 0.035, ztr + 0.035, skip='-x+x')
    cw = (ix1 - ix0) / (mullions + 1)
    xs = [ix0 + cw * k for k in range(1, mullions + 1)]
    for x in xs:
        b.box(frame, F, x - 0.03, x + 0.03, fy, fy + fd, iz0, ztr - 0.035, skip='-z+z')
        b.box(frame, F, x - 0.03, x + 0.03, fy, fy + fd, ztr + 0.035, iz1, skip='-z+z')
    gy = fy + 0.03
    left = 0
    if D is None:
        b.fpoly(GLASS, F, [(ix0, gy, iz0), (ix1, gy, iz0), (ix1, gy, ztr - 0.035), (ix0, gy, ztr - 0.035)], (0, -1, 0))
        b.fpoly(GLASS, F, [(ix0, gy, ztr + 0.035), (ix1, gy, ztr + 0.035), (ix1, gy, iz1), (ix0, gy, iz1)], (0, -1, 0))
        left = 2
    else:
        broken = D.rng.random() < D.p['glass']
        cuts_ = [ix0] + xs + [ix1]
        for (pz0, pz1) in ((iz0, ztr - 0.035), (ztr + 0.035, iz1)):
            for a0, a1 in zip(cuts_, cuts_[1:]):
                a0_, a1_ = a0 + (0.03 if a0 != ix0 else 0.0), a1 - (0.03 if a1 != ix1 else 0.0)
                r = D.rng.random()
                if not broken or r > 0.85:
                    b.fpoly(GLASS, F, [(a0_, gy, pz0), (a1_, gy, pz0), (a1_, gy, pz1), (a0_, gy, pz1)], (0, -1, 0))
                    left += 1
                elif r > 0.35:
                    _shards(b, F, a0_, a1_, pz0, pz1, gy, D.rng)
                    left += 1
    b.box(frame, F, u0 - 0.02, u1 + 0.02, fy + fd, t + 0.05, zb + 0.04, zb + 0.08, skip='-y')
    if left:
        b.col('glass', F, u0, u1, fy, fy + fd, zb, zt)
    if cover_z is not None:
        b.cover(F, (u0 + u1) / 2, t + 0.7, cover_z)


def partition(b, x0, y0, x1, y1, z0, z1, t=0.15, doors=(), mat='bld_interior_plaster', col='brick', F=None):
    """Interior wall centred on the line (x0, y0)-(x1, y1) from z0 to z1 with door openings
    [(u_center, width, height)] measured from (x0, y0). Returns its frame (y = 0 one face, y = t other)."""
    F = F or b.F
    a = Vector((x0, y0, 0))
    c = Vector((x1, y1, 0))
    dvec = (c - a).normalized()
    nrm = Vector((dvec.y, -dvec.x, 0))   # right-hand side
    p0 = a + nrm * (t / 2)
    p1 = c + nrm * (t / 2)
    ops = [Opening('door', uc - wd / 2, uc + wd / 2, z0, z0 + hd, reveal_mat=mat, reveal_mat_in=mat, frame_y=t / 2) for (uc, wd, hd) in doors]
    Fw = wall(b, (p0.x, p0.y), (p1.x, p1.y), t, z0, z1, ops, out=mat, inn=mat, caps=(False, False), top=False, col=col)
    return Fw


def interior_door(b, Fw, uc, wd=0.9, hd=2.05, z0=0.0, open_deg=90.0, swing=1, t=0.15, leaf='bld_door', frame='bld_door', hinge='left'):
    """Panelled interior door with a casing on both faces, standing open."""
    u0, u1 = uc - wd / 2, uc + wd / 2
    # casings (architraves) on both faces
    for yy, sg in ((0.0, -1), (t, 1)):
        y0, y1 = (yy - 0.02, yy) if sg < 0 else (yy, yy + 0.02)
        b.ring(frame, Fw, u0 - 0.08, u1 + 0.08, z0, z0 + hd + 0.08, 0.08, y0, y1, wb=1e-4, inner=False, outer=False,
               front=(sg < 0), back=(sg > 0))
        xo = u0 - 0.08, u1 + 0.08
        for xx, nx in ((xo[0], -1), (xo[1], 1)):
            b.fpoly(frame, Fw, [(xx, y0, z0), (xx, y1, z0), (xx, y1, z0 + hd + 0.08), (xx, y0, z0 + hd + 0.08)], (nx, 0, 0))
    lw = wd - 0.01
    if hinge == 'left':
        LF = Fw.sub(u0 + 0.005, t if swing > 0 else 0.0, 0, swing * math.radians(open_deg))
        ys = (-0.04, 0.0) if swing > 0 else (0.0, 0.04)
    else:
        LF = Fw.sub(u1 - 0.005, t if swing > 0 else 0.0, 0, math.pi - swing * math.radians(open_deg))
        ys = (0.0, 0.04) if swing > 0 else (-0.04, 0.0)
    b.panel_grid(leaf, LF, 0.0, lw, z0 + 0.01, z0 + hd - 0.01, ys[0], ys[1], 1, [1.0, 1.4], 0.1, 0.1, inset=0.01)
    hx = lw - 0.07
    for yy, sg in ((ys[0], -1), (ys[1], 1)):
        b.box('bld_iron', LF, hx - 0.1, hx, yy + (0.0 if sg > 0 else -0.045), yy + (0.045 if sg > 0 else 0.0), z0 + 1.0, z0 + 1.03,
              skip='+x' + ('-y' if sg > 0 else '+y'))


# ================================================================================================
# 5b. Battle damage (September 1939): shell holes, scorch, broken glass, broken roofs, collapse, rubble
# ================================================================================================
DAMAGE_LEVELS = {'light': 0.35, 'medium': 0.65, 'heavy': 1.0}
COURSE = 0.0769          # brick course (bld_brick_red texture: Flemish bond, 2 m period)
INF = float('inf')


class Damage:
    """Battle damage of one building (shelling and bombing of September 1939). One object is shared by
    every wall, window, door, roof and slab of the building, so the damage is consistent (the same seed
    always gives the same building) and the ground debris (rubble under the holes, tiles under the eaves,
    the heap of a collapsed corner) is placed at the end by finish().

        D = B.Damage('heavy', seed=4)                 # or 'light' / 'medium' / 0.0..1.0, plus overrides
        shell(b, dict(spec, damage=D))                # everything automatic (finish() included)
      or, for buildings made of single elements:
        D.set_collapse(x, y, z0, z1, r)               # optional: collapsed upper corner (before building)
        D.levels = [0.0, 3.45, 6.75]                  # optional: floor levels, for rubble spills inside
        B.roof(b, ..., damage=D); B.wall(b, ..., damage=D); B.window(b, ..., damage=D); B.door(...,
        damage=D); B.slab(b, ..., damage=D); B.shop_window(..., damage=D)
        ... interior: skip furniture where D.in_collapse(x, y, z) ...
        D.finish(b)                                   # ground debris and heaps (with colliders)

    Options (defaults follow the level; light 0.35, medium 0.65, heavy 1.0):
      holes       shell holes per 10 m of wall (light 0.3, heavy 1.2); wall(..., holes=n | [(u, z, w, h)])
                  overrides per wall. Holes in masonry have a stepped outline along the brick courses,
                  plaster knocked off round them (brick behind), larger scabbing inside, loose bricks on
                  the ledge; in timber walls a splintered outline with a charred ring.
      hole_size   size factor of the shell holes (light 0.9, heavy 1.25; 1.0 = about 0.75 x 0.65 m)
      roof        roof holes per 40 m2 of slope (light 0.55, heavy 2.25): missing tiles along the courses,
                  exposed battens and rafters (some broken and sagging), slipped tiles in the holes, tiles
                  fallen to the ground below the eaves
      roof_size   size factor of the roof holes (light 0.95, heavy 1.45; 1.0 = about 1.6 x 1.3 m)
      glass       chance that a window is broken: panes missing or shattered (shards left in the frames),
                  sashes blown open, shutter leaves torn off (light 0.5, heavy 0.97)
      scorch      chance of a soot plume above a broken window (and around a shell hole)
      spalls      extra patches of fallen plaster per 10 m2 of plastered wall
      pocks       shrapnel and bullet scars per 10 m2 of plastered wall (plus a cluster round each hole)
      gutters     chance that a gutter run hangs down or has fallen, or a downpipe is broken
      rafters     chance that a rafter crossing a roof hole is broken
      doors       chance that an outer door leaf has been blown off (it lies on the ground)
      rubble      extra rubble heaps along the walls (besides those under holes and the collapse)
      tiles       factor for the fallen tiles under the eaves (0 = none)
      collapse    True: shell() collapses one upper corner (heavy default); a corner name 'front_left',
                  'front_right', 'back_left', 'back_right'; or False. Single-element buildings call
                  set_collapse() instead.
      detail      factor for the number of loose pieces (triangle budget), default 1.0
      inside      rubble spills on the floors inside below the holes (needs D.levels), default True

    Colliders follow the damage: shell holes are open in the middle (shoot or climb through), the frame
    round them stays solid; broken wall tops are stepped; collapsed floors and roof bands are cut away;
    rubble heaps are solid stepped boxes (cover). Helpers: in_collapse(x, y, z), z_break(x, y)."""

    def __init__(self, level='heavy', seed=5, **kw):
        lv = DAMAGE_LEVELS[level] if isinstance(level, str) else float(level)
        lv = max(0.0, min(1.0, lv))
        self.level = lv
        self.seed = seed
        self.rng = _rng(seed * 7919 + 13)
        p = dict(
            holes=max(0.0, -0.2 + 1.4 * lv), hole_size=0.75 + 0.5 * lv, holes_total=None,
            roof=max(0.0, -0.35 + 2.6 * lv), roof_size=0.65 + 0.8 * lv,
            glass=min(0.97, 0.25 + 0.72 * lv), scorch=0.05 + 0.45 * lv,
            spalls=0.1 + 0.5 * lv, pocks=0.3 + 1.2 * lv, gutters=0.2 + 0.6 * lv, rafters=0.25 + 0.45 * lv,
            doors=0.15 * lv, rubble=0, tiles=1.0, collapse=lv >= 0.85, detail=1.0, inside=True,
        )
        for k, v in kw.items():
            if k not in p:
                raise KeyError(f'Damage: unknown option {k!r}')
            p[k] = v
        self.p = p
        self.c = None
        self.levels = None
        self.spills = []
        self.finished = False

    @staticmethod
    def of(d):
        """Damage from a Damage, a dict (new options, or the old shell keys seed/holes/roof/glass/rubble)
        or None."""
        if d is None or d is False:
            return None
        if isinstance(d, Damage):
            return d
        d = dict(d)
        seed = d.pop('seed', 5)
        if 'level' in d:
            lv = d.pop('level')
        else:
            lv = 'heavy' if (d.get('holes', 0) >= 3 or d.get('roof', 0) >= 3) else 'light'
        if 'holes' in d and isinstance(d['holes'], int) and 'level' not in d and d['holes'] >= 2:
            d['holes_total'] = d.pop('holes')     # old shell key: holes over the whole building
        if 'roof' in d and isinstance(d['roof'], int):
            d['roof'] = d['roof'] * 0.7            # old key: holes per slope -> per 40 m2
        return Damage(lv, seed, **d)

    # ---- collapse region ------------------------------------------------------------------------
    def set_collapse(self, x, y, z0, z1, r=3.5, floor=None, inner=None, out=None, wall='bld_plaster_ochre', heap=True):
        """Collapsed upper part round the plan point (x, y), usually a corner of the footprint: walls are
        broken down to z0 at that point, the break rises to z1 (their top) at distance r (ragged); the
        roof, ceilings and floors above the break are gone within r. finish() piles the fallen masonry
        outside (toward `out`, default away from the building centre); with floor (level of the floor under
        the break) and inner (x0, x1, y0, y1: the inside faces of the outer walls) also a heap inside in
        that corner. wall: plaster material of the facade (chunks in the heaps)."""
        rng = self.rng
        if out is None:
            ln = math.hypot(x, y) or 1.0
            out = (x / ln, y / ln)
        self.c = dict(x=x, y=y, z0=z0, z1=z1, r=r, ph=[float(rng.random() * 6.283) for _ in range(4)], floor=floor,
                      inner=inner, out=out, wall=wall, heap=heap)

    def _r_at(self, x, y):
        c = self.c
        a = math.atan2(y - c['y'], x - c['x'])
        w = 1 + 0.1 * math.sin(2 * a + c['ph'][0]) + 0.07 * math.sin(3 * a + c['ph'][1]) + 0.05 * math.sin(5 * a + c['ph'][2])
        return c['r'] * w

    def z_break(self, x, y):
        """Height above which everything is gone at plan point (x, y) (inf outside the collapse)."""
        c = self.c
        if not c:
            return INF
        d = math.hypot(x - c['x'], y - c['y'])
        rr = self._r_at(x, y)
        if d >= rr:
            return INF
        s = d / rr
        return c['z0'] + (c['z1'] - c['z0']) * s ** 1.5 + 0.12 * math.sin(d * 7.3 + c['ph'][3])

    def roof_gone(self, x, y):
        c = self.c
        if not c:
            return False
        return math.hypot(x - c['x'], y - c['y']) < self._r_at(x, y) * 1.06

    def in_collapse(self, x, y, z):
        """True if the point (x, y, z) of the building frame lies in the collapsed part (skip furniture,
        fittings and props there)."""
        return z > self.z_break(x, y) - 0.05

    def cuts(self, F, u0, u1, zb, zt, y=0.2):
        """True if the collapse removes any part of the wall rectangle u0..u1, zb..zt of wall frame F."""
        if not self.c:
            return False
        for k in range(7):
            u = u0 + (u1 - u0) * k / 6
            p = F.p(u, y, 0.0)
            if self.z_break(p.x, p.y) < zt + 0.05:
                return True
        return False

    def collapse_rect(self, shrink=0.72):
        """Axis-aligned plan square well inside the collapsed area (colliders are removed there)."""
        c = self.c
        a = c['r'] * shrink * 0.8
        return (c['x'] - a, c['x'] + a, c['y'] - a, c['y'] + a)

    def trim_path(self, path, z, closed=False):
        """Splits a plan polyline (cornice, string course, gutter) into the pieces that survive at height z."""
        if not self.c:
            return [list(path)]
        pts = list(path) + ([path[0]] if closed else [])
        out, cur = [], []
        for a, c in zip(pts, pts[1:]):
            L = math.hypot(c[0] - a[0], c[1] - a[1])
            k = max(1, int(L / 0.25))
            for i in range(k + (1 if (a, c) == (pts[-2], pts[-1]) else 0)):
                t = i / k
                p = (a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t)
                if self.z_break(p[0], p[1]) > z + 0.1:
                    cur.append(p)
                else:
                    if len(cur) >= 2:
                        out.append(cur)
                    cur = []
        if len(cur) >= 2:
            out.append(cur)
        # drop the intermediate sample points on straight runs (keep the corners)
        clean = []
        for seg in out:
            s2 = [seg[0]]
            for i in range(1, len(seg) - 1):
                a, p, c = s2[-1], seg[i], seg[i + 1]
                if abs((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0])) > 1e-6:
                    s2.append(p)
            s2.append(seg[-1])
            clean.append(s2)
        return clean

    def _count(self, x):
        """Stochastic rounding of an expected count."""
        n = int(x)
        return n + (1 if self.rng.random() < x - n else 0)

    def add_spill(self, kind, **kw):
        self.spills.append((kind, kw))

    def finish(self, b):
        """Places the ground debris collected while building (rubble under the holes, tiles under the eaves,
        fallen gutters and shutters, the heap of a collapsed corner) with their colliders. Call once, after
        all walls and roofs (shell() does it)."""
        if self.finished:
            return
        self.finished = True
        _damage_finish(self, b)


def _wall_kind(out):
    if out is None:
        return 'plaster'
    if out.startswith('bld_plaster') or out == 'bld_interior_plaster':
        return 'plaster'
    if out.startswith('bld_brick') or out == 'bld_stone_plinth':
        return 'brick'
    if out == 'bld_concrete':
        return 'concrete'
    if SURFACE.get(out) == 'wood':
        return 'wood'
    return 'plaster'


def _pip(pt, poly):
    """Point in polygon (even-odd)."""
    x, y = pt
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xx = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if xx > x:
                inside = not inside
    return inside


def _bbox(poly):
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return min(xs), max(xs), min(ys), max(ys)


def _dedupe(pts, eps=1e-5):
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) > eps or abs(p[1] - out[-1][1]) > eps:
            out.append(p)
    while len(out) > 2 and abs(out[0][0] - out[-1][0]) < eps and abs(out[0][1] - out[-1][1]) < eps:
        out.pop()
    clean = []
    n = len(out)
    for k in range(n):
        a, p, c = out[k - 1], out[k], out[(k + 1) % n]
        if abs((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0])) > 1e-9:
            clean.append(p)
    return clean


def _star(cx, cz, rx, rz, rng, n=16, jit=0.25, spikes=0.0):
    """Ragged closed outline (CCW) round (cx, cz): jittered radii, optional splinter spikes."""
    pts = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.35 * (rng.random() - 0.5)) / n
        r = 1 - jit * rng.random()
        if spikes and i % 2 == 1:
            r *= 1 - spikes * rng.random()
        pts.append((cx + math.cos(a) * rx * r, cz + math.sin(a) * rz * r))
    return pts


def _stair(cu, cz, rx, rz, rng, course=COURSE, q=0.0625):
    """Shell hole in brickwork (CCW): rows of one or two brick courses, each broken off at its own length
    (quarter-brick steps), so the outline steps along the joints like real broken masonry."""
    zs = [round((cz - rz) / course) * course]
    while zs[-1] < cz + rz - course * 0.5:
        zs.append(zs[-1] + course * (1 if rng.random() < 0.55 else 2))
    while len(zs) < 4:
        zs.append(zs[-1] + course)
    zc = (zs[0] + zs[-1]) / 2
    hz = (zs[-1] - zs[0]) / 2
    rows = []
    for j in range(len(zs) - 1):
        zm = (zs[j] + zs[j + 1]) / 2
        e = max(0.0, 1 - ((zm - zc) / (hz * 1.12)) ** 2) ** 0.5
        hw = max(0.08, rx * e)
        lft = round((cu - hw * (0.72 + 0.5 * rng.random())) / q) * q
        rgt = round((cu + hw * (0.72 + 0.5 * rng.random())) / q) * q
        if rgt - lft < 0.125:
            m = round(cu / q) * q
            lft, rgt = m - 0.0625, m + 0.0625
        rows.append([lft, rgt])
    for j in range(1, len(rows)):
        pl, pr = rows[j - 1]
        if rows[j][0] > pr - 0.0625:
            rows[j][0] = pr - 0.0625
        if rows[j][1] < pl + 0.0625:
            rows[j][1] = pl + 0.0625
    pts = [(rows[0][0], zs[0]), (rows[0][1], zs[0])]
    for j in range(len(rows)):
        pts.append((rows[j][1], zs[j + 1]))
        if j + 1 < len(rows):
            pts.append((rows[j + 1][1], zs[j + 1]))
    pts.append((rows[-1][0], zs[-1]))
    for j in range(len(rows) - 1, 0, -1):
        pts.append((rows[j][0], zs[j]))
        pts.append((rows[j - 1][0], zs[j]))
    return _dedupe(pts), zs, rows


def _around(inner, cx, cz, rng, kmin, kmax, n=14, jit=0.22):
    """Ragged outline round `inner` (which it contains), kmin..kmax times its half extents."""
    x0, x1, z0, z1 = _bbox(inner)
    hx, hz = (x1 - x0) / 2, (z1 - z0) / 2
    k = kmin + (kmax - kmin) * rng.random()
    for _ in range(14):
        s = _star(cx, cz, hx * k + 0.04, hz * k + 0.04, rng, n=n, jit=jit)
        if all(_pip(p, s) for p in inner):
            return s
        k *= 1.1
    return [(x0 - 0.1, z0 - 0.1), (x1 + 0.1, z0 - 0.1), (x1 + 0.1, z1 + 0.1), (x0 - 0.1, z1 + 0.1)]


def _tess_face(b, mat, F, loops, y, ny):
    """Fills loops (even-odd) in the x-z plane of wall frame F at depth y, facing (0, ny, 0)."""
    for tri in tess_loops(loops):
        b.fpoly(mat, F, [(p[0], y, p[1]) for p in tri], (0, ny, 0))


def _loop_wall(b, F, loop, y0, y1, mat):
    """Side faces along a closed CCW loop (u, z) of wall frame F between depths y0 and y1, facing into the
    loop (reveals of a hole, the broken edge of the plaster round it)."""
    if y1 - y0 < EPS:
        return
    n = len(loop)
    for k in range(n):
        a, c = loop[k], loop[(k + 1) % n]
        du, dz = c[0] - a[0], c[1] - a[1]
        if abs(du) + abs(dz) < 1e-6:
            continue
        b.fpoly(mat, F, [(a[0], y0, a[1]), (c[0], y0, c[1]), (c[0], y1, c[1]), (a[0], y1, a[1])], (-dz, 0, du))


def _rot(yaw=0.0, pitch=0.0, roll=0.0):
    from mathutils import Euler
    return Euler((roll, pitch, yaw), 'XYZ').to_matrix()


def _piece(b, mat, center, size, rot, uv=None, per=None, off=(0.0, 0.0), skip=(), swap=False):
    """Loose piece (brick, chunk, tile, board): box `size` at `center`, rotated by `rot`, with its own UVs:
    uv = (u0, v0, u1, v1) (one texture region on every face; or a dict per face axis 'x', 'y', 'z'), or
    metric UVs (texture at true scale, offset `off`) when uv is None. skip: faces to leave out ('-z', ...)."""
    c = Vector(center)
    h = (size[0] / 2, size[1] / 2, size[2] / 2)
    ax = [rot.col[0] * h[0], rot.col[1] * h[1], rot.col[2] * h[2]]
    per = per or period(mat)
    names = 'xyz'
    for i in range(3):
        for s in (-1, 1):
            if (('-' if s < 0 else '+') + names[i]) in skip:
                continue
            a, bb = [k for k in range(3) if k != i]
            nrm = ax[i] * s
            corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
            pts = [c + nrm + ax[a] * sa + ax[bb] * sb for sa, sb in corners]
            if uv is None:
                uvs = [((off[0] + sa * h[a]) / per, (off[1] + sb * h[bb]) / per) for sa, sb in corners]
                if swap:   # texture grain along the piece's x axis for materials whose grain runs along V
                    uvs = [(v, u) for (u, v) in uvs] if a == 0 else uvs

            else:
                r = uv[names[i]] if isinstance(uv, dict) else uv
                uvs = [(r[0] + (sa + 1) / 2 * (r[2] - r[0]), r[1] + (sb + 1) / 2 * (r[3] - r[1])) for sa, sb in corners]
            b.uvpoly(mat, pts, uvs, normal=nrm)


def _brick_uv(rng, face='stretcher'):
    """Texture region (units of the 2 m repeat) of one single brick face in bld_brick_red."""
    c = int(rng.integers(0, 26))
    m = int(rng.integers(0, 5))
    v0, v1 = c * COURSE + 0.008, (c + 1) * COURSE - 0.008
    um = m * 0.4 - (c % 2) * 0.2
    a0, a1 = (um + 0.278, um + 0.392) if face == 'header' else (um + 0.008, um + 0.262)
    return (a0 / 2.0, v0 / 2.0, a1 / 2.0, v1 / 2.0)


def _tile_uv(rng, part=1.0):
    """Texture region of the exposed tail of one beaver-tail tile in bld_roof_tiles (2.16 m repeat)."""
    k = int(rng.integers(0, 16))
    i = int(rng.integers(0, 12))
    w, g = 0.18, 0.135
    off = (k % 2) * w / 2
    u0 = off + i * w + 0.03
    u1 = u0 + (w - 0.06) * part
    v0 = k * g + 0.008
    v1 = v0 + 0.075 * part
    return (u0 / 2.16, v0 / 2.16, u1 / 2.16, v1 / 2.16)


def brick_piece(b, center, rng, yaw=None, tilt=0.35, half=False, mat='bld_brick_red'):
    """One loose brick (25 x 12 x 6.5 cm, or a broken half), textured as a single brick."""
    L = 0.25 if not half else 0.1 + 0.08 * rng.random()
    rot = _rot(rng.random() * 6.283 if yaw is None else yaw, (rng.random() - 0.5) * tilt, (rng.random() - 0.5) * tilt)
    st, hd = _brick_uv(rng), _brick_uv(rng, 'header')
    _piece(b, mat, center, (L, 0.12, 0.065), rot, uv={'x': hd, 'y': st, 'z': st}, skip=('-z',))


def tile_piece(b, center, rng, yaw=None, tilt=0.5, broken=None, mat='bld_roof_tiles'):
    """One beaver-tail roof tile (18 x 38 x 1.4 cm) or a broken piece of one."""
    broken = rng.random() < 0.55 if broken is None else broken
    L = 0.38 if not broken else 0.08 + 0.2 * rng.random()
    W = 0.18 if not broken or rng.random() < 0.5 else 0.07 + 0.1 * rng.random()
    rot = _rot(rng.random() * 6.283 if yaw is None else yaw, (rng.random() - 0.5) * tilt, (rng.random() - 0.5) * tilt)
    r = _tile_uv(rng, 0.8 if broken else 1.0)
    if mat == 'bld_roof_tiles':
        _piece(b, mat, center, (W, L, 0.014), rot, uv=r)
    else:
        _piece(b, mat, center, (W, L, 0.014 if mat != 'bld_roof_tin' else 0.004), rot, off=(rng.random() * 4, rng.random() * 4))


GRAIN_V = {'bld_wood_planks'}   # library wood textures whose grain runs along V (vertical boards)


def timber_piece(b, p0, p1, w, h, rng, mat='bld_wood_charred', splinter=True, ends=True):
    """Beam or board from p0 to p1 (cross-section w x h, h roughly vertical), with a splintered end at p1.
    ends=False leaves out the end faces (both ends hidden, e.g. under the tiles)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    if L < 0.05:
        return
    rot = d.to_track_quat('X', 'Z').to_matrix()
    swap = mat in GRAIN_V
    _piece(b, mat, (p0 + p1) / 2, (L, w, h), rot, off=(rng.random() * 3, rng.random() * 3), skip=() if ends else ('-x', '+x'), swap=swap)
    if splinter:
        ax = d / L
        for k in range(1):
            sl = 0.08 + 0.18 * rng.random()
            sw = w * (0.25 + 0.2 * rng.random())
            yo = (rng.random() - 0.5) * (w - sw)
            zo = (rng.random() - 0.5) * (h * 0.6)
            cen = p1 + ax * (sl / 2 - 0.01) + rot.col[1] * yo + rot.col[2] * zo
            _piece(b, mat, cen, (sl, sw, h * 0.35), rot @ _rot((rng.random() - 0.5) * 0.3, (rng.random() - 0.5) * 0.3, 0.0),
                   off=(rng.random() * 3, rng.random() * 3), skip=('-x',), swap=swap)


def _surface_heap(rx, ry, h, rho, ang, ph):
    """Height of a rubble heap at normalised radius rho and angle ang."""
    base = (max(0.0, 1 - rho ** 1.7)) ** 1.25
    lump = 0.12 * math.sin(3 * ang + ph[0]) * math.sin(rho * 5 + ph[1]) + 0.08 * math.sin(5 * ang + ph[2])
    return h * base * (1 + lump * (1 - rho))


def heap(b, cx, cy, rx, ry, h, rng, yaw=0.0, z0=-0.04, half=False, skirt=-0.35, wall='bld_plaster_ochre',
         chunks=24, timber=2, tiles=0, plaster=True, col='brick', inside=False, kind=None):
    """Rubble heap: a lumpy mound of brick-and-plaster rubble (bld_rubble) over an ellipse rx x ry (local
    x along yaw) rising h above z0, with loose bricks, lumps of bonded brickwork, slabs of plaster from the
    wall (`wall` material), broken timber and tiles on it. half: only the half on the local +y side (a heap
    against a wall standing on the local x axis). skirt: the edge runs down to this height below z0 so the
    heap never floats on sloping ground. Colliders: stepped boxes (cover) unless col is None. kind 'timber'
    (default for a timber `wall` material): the remains of a log or timber house - charred logs and
    boards, a few bricks from the stove."""
    if kind is None:
        kind = 'timber' if _wall_kind(wall) == 'wood' else 'masonry'
    smat = 'bld_wood_charred' if kind == 'timber' else 'bld_rubble'
    if kind == 'timber':
        chunks = int(chunks * 0.6)
    F = Frame((cx, cy, z0), yaw)
    ph = [rng.random() * 6.283 for _ in range(3)]
    segs = 14 if not half else 9
    a0, a1 = (0.0, 2 * math.pi) if not half else (0.0, math.pi)
    rings = [1.08, 1.0, 0.82, 0.58, 0.32, 0.12]
    out = [1 + 0.13 * math.sin(3 * (a0 + (a1 - a0) * i / segs) + ph[0]) + 0.08 * (rng.random() - 0.5) for i in range(segs + 1)]
    grid = []
    for k, rho in enumerate(rings):
        ring = []
        for i in range(segs + (1 if half else 0)):
            a = a0 + (a1 - a0) * i / segs
            o = out[i] if half or i < segs else out[0]
            rr = rho * o
            x, y = math.cos(a) * rx * rr, math.sin(a) * ry * rr
            if half:
                y = max(y, -0.05)
            if k == 0:
                z = skirt
            elif k == 1:
                z = 0.0
            else:
                z = _surface_heap(rx, ry, h, rho, a, ph) * (0.9 + 0.2 * rng.random())
            ring.append(F.p(x, y, z))
        grid.append(ring)
    top = F.p(0.0, 0.0 if not half else 0.05 * ry, h * (0.95 + 0.1 * rng.random()))
    nseg = len(grid[0])
    for k in range(len(rings) - 1):
        for i in range(nseg - (1 if half else 0)):
            j = (i + 1) % nseg
            q = [grid[k][i], grid[k][j], grid[k + 1][j], grid[k + 1][i]]
            b.poly(smat, [q[0], q[1], q[2]], normal=Vector((0, 0, 1)))
            b.poly(smat, [q[0], q[2], q[3]], normal=Vector((0, 0, 1)))
    for i in range(nseg - (1 if half else 0)):
        j = (i + 1) % nseg
        b.poly(smat, [grid[-1][i], grid[-1][j], top], normal=Vector((0, 0, 1)))

    def surf(x, y):
        rho = math.sqrt((x / rx) ** 2 + (y / ry) ** 2)
        return _surface_heap(rx, ry, h, rho, math.atan2(y / ry, x / rx), ph)

    def spot(rmax=0.9):
        for _ in range(20):
            a = a0 + (a1 - a0) * rng.random()
            d = math.sqrt(rng.random()) * rmax
            x, y = math.cos(a) * rx * d, math.sin(a) * ry * d
            if not half or y > 0.12:
                return x, y
        return 0.0, 0.3 * ry

    for _ in range(chunks):
        x, y = spot()
        z = surf(x, y)
        r = rng.random()
        if kind == 'timber' and r < 0.75:
            a = rng.random() * 6.283
            L = 0.5 + 1.6 * rng.random() * max(rx, ry) / 1.5
            dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2
            za, zc = surf(x - dx, y - dy) + 0.05, surf(x + dx, y + dy) + 0.05
            if r < 0.5:
                timber_piece(b, F.p(x - dx, y - dy, za), F.p(x + dx, y + dy, zc + rng.random() * 0.2 * h), 0.2, 0.18, rng,
                             mat='bld_wood_charred' if rng.random() < 0.7 else (wall if wall == 'bld_wood_logs' else 'bld_wood_charred'))
            else:
                timber_piece(b, F.p(x - dx, y - dy, za), F.p(x + dx, y + dy, zc), 0.16, 0.03, rng,
                             mat='bld_wood_charred' if rng.random() < 0.5 else 'bld_wood_planks')
            continue
        if r < 0.5:
            brick_piece(b, F.p(x, y, z + 0.015), rng, yaw=F.yaw + rng.random() * 6.283, tilt=0.9, half=rng.random() < 0.4)
        elif r < 0.7:
            # lump of bricks still bonded in mortar
            s = (0.25 + 0.3 * rng.random(), 0.12 + 0.25 * rng.random(), 0.13 + 0.1 * rng.random())
            rot = _rot(F.yaw + rng.random() * 6.283, (rng.random() - 0.5) * 0.7, (rng.random() - 0.5) * 0.7)
            _piece(b, 'bld_brick_red', F.p(x, y, z + s[2] * 0.2), s, rot, off=(rng.random() * 2, rng.random() * 2))
        elif r < 0.85 and plaster:
            s = (0.18 + 0.3 * rng.random(), 0.14 + 0.2 * rng.random(), 0.025)
            rot = _rot(F.yaw + rng.random() * 6.283, (rng.random() - 0.5) * 0.8, (rng.random() - 0.5) * 0.8)
            _piece(b, wall if wall and wall.startswith('bld_plaster') else ('bld_wood_charred' if kind == 'timber' else 'bld_plaster_grey'), F.p(x, y, z + 0.01), s, rot,
                   off=(rng.random() * 4, rng.random() * 4))
        else:
            tile_piece(b, F.p(x, y, z + 0.01), rng, yaw=F.yaw + rng.random() * 6.283, tilt=0.8)
    for _ in range(tiles):
        x, y = spot(1.0)
        tile_piece(b, F.p(x, y, surf(x, y) + 0.01), rng, yaw=F.yaw + rng.random() * 6.283, tilt=0.6)
    for _ in range(timber):
        x, y = spot(0.5)
        a = rng.random() * 6.283
        L = (0.8 + 1.4 * rng.random()) * max(rx, ry) / 1.5
        dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2
        za, zc = surf(x - dx, y - dy) + 0.02, surf(x + dx, y + dy) + 0.02
        lift = rng.random() * 0.35 * h
        m = 'bld_wood_charred' if rng.random() < 0.6 else 'bld_wood_planks'
        timber_piece(b, F.p(x - dx, y - dy, za), F.p(x + dx, y + dy, zc + lift), 0.08 + 0.08 * rng.random(), 0.06 + 0.1 * rng.random(), rng, mat=m)
    if col:
        steps = 3 if h > 0.5 else 2
        for k in range(steps):
            f = [0.82, 0.55, 0.3][k] if steps == 3 else [0.75, 0.4][k]
            zt = _surface_heap(rx, ry, h, f * 0.75, 0.0, ph) if k else _surface_heap(rx, ry, h, 0.62, 0.0, ph)
            zt = max(0.05, min(h, zt))
            if half:
                b.col(col, F, -rx * f, rx * f, -0.02, ry * f * 1.05, skirt, zt)
            else:
                b.col(col, F, -rx * f, rx * f, -ry * f, ry * f, skirt, zt)


def scatter(b, cx, cy, rx, ry, rng, yaw=0.0, z0=-0.04, n=16, kinds=('tile',), mat_tile='bld_roof_tiles', mat=True, skirt=-0.3):
    """Thin spread of debris on the ground (tiles and battens under the eaves, bricks under an upper-floor
    hole): an ankle-high dusty mat (bld_rubble) with the loose pieces lying on it. No collider."""
    F = Frame((cx, cy, z0), yaw)
    if mat:
        segs = 10
        ph = rng.random() * 6.283
        outer, inner = [], []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            o = 1 + 0.18 * math.sin(3 * a + ph) + 0.12 * (rng.random() - 0.5)
            outer.append(F.p(math.cos(a) * rx * o * 1.06, math.sin(a) * ry * o * 1.06, skirt))
            inner.append(F.p(math.cos(a) * rx * o * 0.92, math.sin(a) * ry * o * 0.92, 0.012 + 0.012 * rng.random()))
        cen = F.p(0, 0, 0.03)
        for i in range(segs):
            j = (i + 1) % segs
            b.poly('bld_rubble', [outer[i], outer[j], inner[j]], normal=Vector((0, 0, 1)))
            b.poly('bld_rubble', [outer[i], inner[j], inner[i]], normal=Vector((0, 0, 1)))
            b.poly('bld_rubble', [inner[i], inner[j], cen], normal=Vector((0, 0, 1)))
    for _ in range(n):
        a = rng.random() * 6.283
        d = math.sqrt(rng.random()) * 0.95
        x, y = math.cos(a) * rx * d, math.sin(a) * ry * d
        z = 0.03 * (1 - d) + 0.012
        kd = kinds[int(rng.random() * len(kinds))]
        if kd == 'tile':
            tile_piece(b, F.p(x, y, z + 0.008), rng, tilt=0.25, mat=mat_tile)
        elif kd == 'brick':
            brick_piece(b, F.p(x, y, z + 0.03), rng, tilt=0.4, half=rng.random() < 0.5)
        elif kd == 'batten':
            aa = rng.random() * 6.283
            L = 0.5 + 1.0 * rng.random()
            p0 = F.p(x - math.cos(aa) * L / 2, y - math.sin(aa) * L / 2, z + 0.02)
            p1 = F.p(x + math.cos(aa) * L / 2, y + math.sin(aa) * L / 2, z + 0.02 + 0.05 * rng.random())
            timber_piece(b, p0, p1, 0.05, 0.035, rng, mat='bld_wood_planks')
        elif kd == 'splinter':
            aa = rng.random() * 6.283
            L = 0.3 + 0.8 * rng.random()
            p0 = F.p(x - math.cos(aa) * L / 2, y - math.sin(aa) * L / 2, z + 0.02)
            p1 = F.p(x + math.cos(aa) * L / 2, y + math.sin(aa) * L / 2, z + 0.02 + 0.04 * rng.random())
            timber_piece(b, p0, p1, 0.06 + 0.1 * rng.random(), 0.025 + 0.03 * rng.random(), rng,
                         mat='bld_wood_charred' if rng.random() < 0.6 else 'bld_wood_planks')
        elif kd == 'plaster':
            s = (0.12 + 0.2 * rng.random(), 0.1 + 0.14 * rng.random(), 0.02)
            _piece(b, 'bld_plaster_grey', F.p(x, y, z + 0.01), s, _rot(rng.random() * 6.283, (rng.random() - 0.5) * 0.3, 0.0),
                   off=(rng.random() * 4, rng.random() * 4))


# ---- walls: shell holes, collapse cut, scars ------------------------------------------------------
def _damage_wall_holes(D, F, L, z0, z1, t, ops, clip, zlo, out, holes):
    """Places shell holes in a wall; returns hole dicts (polygons, frame rectangle, collider core)."""
    rng = D.rng
    kind = _wall_kind(out)
    if isinstance(holes, (list, tuple)):
        specs = list(holes)
    else:
        if holes is None:
            n = D._count(D.p['holes'] * L / 10.0 * min(1.0, max(0.0, (z1 - zlo) / 3.0)))
        else:
            n = int(holes)
        specs = [None] * n
    zlo = zlo + 0.25
    zhi = z1 - 0.3
    placed = []
    for sp in specs:
        for _ in range(40):
            sz = D.p['hole_size'] * (0.7 + 0.6 * rng.random())
            if sp:
                u, z, w, h = sp
            else:
                w, h = 0.75 * sz * (0.8 + 0.4 * rng.random()), 0.65 * sz * (0.8 + 0.4 * rng.random())
                if zhi - zlo < h + 0.4 or L < w + 1.4:
                    break
                u = 0.7 + w / 2 + rng.random() * (L - 1.4 - w)
                z = zlo + 0.2 + h / 2 + rng.random() * (zhi - zlo - h - 0.4)
            if kind == 'wood':
                H = _star(u, z, w / 2, h / 2, rng, n=22, jit=0.35, spikes=0.45)
                So = _around(H, u, z, rng, 1.25, 1.6, n=16, jit=0.25)
                Si = _around(H, u, z, rng, 1.15, 1.4, n=14, jit=0.25)
                hx0, hx1, hz0, hz1 = _bbox(H)
                core = (u - (hx1 - hx0) * 0.22, u + (hx1 - hx0) * 0.22, z - (hz1 - hz0) * 0.22, z + (hz1 - hz0) * 0.22)
                zs = rows = None
            else:
                H, zs, rows = _stair(u, z, w / 2, h / 2, rng)
                if kind == 'plaster':
                    So = _around(H, u, z, rng, 1.35, 1.75, n=16, jit=0.24)
                elif kind == 'brick':
                    So = _around(H, u, z, rng, 1.12, 1.3, n=14, jit=0.18)
                else:
                    So = _around(H, u, z, rng, 1.15, 1.35, n=12, jit=0.25)
                Si = _around(H, u, z, rng, 1.45, 1.95, n=14, jit=0.24)
                nr = len(rows)
                mid = [j for j in range(nr) if 0.25 * nr <= j < 0.75 * nr] or [nr // 2]
                core = (max(rows[j][0] for j in mid), min(rows[j][1] for j in mid), zs[mid[0]], zs[mid[-1] + 1])
            bx = _bbox(So + Si + H)
            R = (bx[0] - 0.03, bx[1] + 0.03, bx[2] - 0.03, bx[3] + 0.03)
            if R[0] < 0.25 or R[1] > L - 0.25 or R[2] < zlo - 0.2 or R[3] > z1 - 0.12:
                if sp:
                    break
                continue
            if any(o.u0 - 0.12 < R[1] and R[0] < o.u1 + 0.12 and o.zb - 0.12 < R[3] and R[2] < o.zt + 0.12 for o in ops):
                if sp:
                    break
                continue
            if any(q['R'][0] - 0.1 < R[1] and R[0] < q['R'][1] + 0.1 and q['R'][2] - 0.1 < R[3] and R[2] < q['R'][3] + 0.1 for q in placed):
                continue
            if clip and any(a * uu + bb * zz > c - 0.15 for (a, bb, c) in clip for uu in (R[0], R[1]) for zz in (R[2], R[3])):
                if sp:
                    break
                continue
            if D.c and D.cuts(F, R[0] - 0.4, R[1] + 0.4, R[2], R[3] + 0.6, y=t / 2):
                continue
            if core[1] - core[0] < 0.1 or core[3] - core[2] < 0.1:
                core = None
            op = Opening('hole', R[0], R[1], R[2], R[3], filled=True)
            placed.append(dict(H=H, So=So, Si=Si, R=R, core=core, u=u, z=z, w=w, h=h, zs=zs, rows=rows, kind=kind, op=op))
            break
    return placed


def _damage_draw_hole(b, D, F, hl, t, out, inn, col, inner_ok, top_z):
    """Fill of one shell hole: wall faces round it, the knocked-off plaster ring (brick behind), reveals,
    inner scabbing, loose bricks on the ledge, a soot plume, the frame colliders."""
    rng = D.rng
    H, So, Si, R = hl['H'], hl['So'], hl['Si'], hl['R']
    kind = hl['kind']
    rect = [(R[0], R[2]), (R[1], R[2]), (R[1], R[3]), (R[0], R[3])]
    brick = 'bld_brick_red'
    if kind == 'plaster':
        dp, ring, edge, rev = 0.02, brick, 'bld_plaster_grey', brick
    elif kind == 'brick':
        dp, ring, edge, rev = 0.055, out, out, out
    elif kind == 'concrete':
        dp, ring, edge, rev = 0.03, out, out, out
    else:
        dp, ring, edge, rev = 0.0, 'bld_wood_charred', None, 'bld_wood_charred'
    dp = min(dp, t * 0.3)
    _tess_face(b, out, F, [rect, So], 0.0, -1)
    _tess_face(b, ring, F, [So, H], dp, -1)
    if dp > 0:
        _loop_wall(b, F, So, 0.0, dp, edge)
    ty = t
    if inner_ok and inn:
        ik = _wall_kind(inn)
        dpi = 0.0 if ik == 'wood' else min(0.015, t * 0.2)
        iring = 'bld_wood_charred' if ik == 'wood' else (rev if kind != 'wood' else 'bld_wood_charred')
        _tess_face(b, inn, F, [rect, Si], t, 1)
        _tess_face(b, iring, F, [Si, H], t - dpi, 1)
        if dpi > 0:
            _loop_wall(b, F, Si, t - dpi, t, inn)
        ty = t - dpi
    _loop_wall(b, F, H, dp, ty, rev)
    # loose bricks lying on the bottom ledge of the hole
    if kind in ('plaster', 'brick') and t >= 0.25 and hl['rows']:
        lft, rgt = hl['rows'][0]
        zb = hl['zs'][0]
        for _ in range(int(rng.random() * 3 * D.p['detail'])):
            if rgt - lft < 0.3:
                break
            uu = lft + 0.12 + rng.random() * (rgt - lft - 0.24)
            yy = dp + 0.08 + rng.random() * max(0.01, ty - dp - 0.16)
            brick_piece(b, F.p(uu, yy, zb + 0.034), rng, yaw=F.yaw + (rng.random() - 0.5) * 1.2, tilt=0.15, half=rng.random() < 0.5)
    # soot round the burst (not on timber: the charred ring is enough)
    if kind != 'wood' and rng.random() < D.p['scorch'] * 0.7:
        bx0, bx1, bz0, bz1 = R
        wd = (bx1 - bx0) * (1.1 + 0.3 * rng.random())
        cu = (bx0 + bx1) / 2
        zt = min(top_z - 0.08, bz1 + 0.8 + 1.0 * rng.random())
        if zt > bz1 + 0.2:
            _soot(b, F, cu - wd / 2, cu + wd / 2, bz0 - 0.02, zt, -0.009, rng, hole=So)
    if col:
        c = hl['core']
        if c is None:
            b.col(col, F, R[0], R[1], 0.0, t, R[2], R[3])
        else:
            b.col(col, F, R[0], c[0], 0.0, t, R[2], R[3])
            b.col(col, F, c[1], R[1], 0.0, t, R[2], R[3])
            b.col(col, F, c[0], c[1], 0.0, t, R[2], c[2])
            b.col(col, F, c[0], c[1], 0.0, t, c[3], R[3])


def _soot(b, F, u0, u1, z0, z1, y, rng, hole=None, notch=None):
    """Soot plume decal (bld_soot, alpha-tested, one atlas cell mapped onto the patch) on the wall plane
    y of frame F over u0..u1 x z0..z1, minus a hole outline or a notch rectangle (the window opening)."""
    k = int(rng.random() * 4)
    cu0, cv0 = (k % 2) * 0.5, (k // 2) * 0.5
    rect = [(u0, z0), (u1, z0), (u1, z1), (u0, z1)]
    if notch:
        a0, a1, nz = notch
        poly = [(u0, z0), (a0, z0), (a0, nz), (a1, nz), (a1, z0), (u1, z0), (u1, z1), (u0, z1)]
        loops = [poly]
    elif hole:
        loops = [rect, hole]
    else:
        loops = [rect]
    for tri in tess_loops(loops):
        pts = [F.p(p[0], y, p[1]) for p in tri]
        uvs = [(cu0 + 0.5 * (p[0] - u0) / (u1 - u0), cv0 + 0.5 * (p[1] - z0) / (z1 - z0)) for p in tri]
        b.uvpoly('bld_soot', pts, uvs, normal=F.dir(0, -1, 0) if y <= 0 else F.dir(0, 1, 0))


def _pocks(b, D, F, L, z0, z1, ops, clip, holes, area_density, spall_density=0.0):
    """Shrapnel and bullet scars on a plastered face (small irregular chips: the grey base coat, the
    brick showing in the bigger ones), spread over the wall and clustered round the shell holes; and
    irregular patches of plaster fallen off (spall_density per 10 m2), the brick showing inside."""
    rng = D.rng
    n = D._count(area_density * L * (z1 - z0) / 10.0 * D.p['detail'])
    centres = [(None, None, 0)] * n
    for hl in holes:
        centres += [(hl['u'], hl['z'], 0)] * int((3 + 4 * rng.random()) * D.p['detail'])
    centres += [(None, None, 1)] * D._count(spall_density * L * (z1 - z0) / 10.0)
    for (cu, cz, big) in centres:
        for _ in range(8):
            if big:
                rx, rz = 0.14 + 0.3 * rng.random(), 0.1 + 0.2 * rng.random()
            else:
                rx = rz = 0.012 + 0.035 * rng.random() ** 2
            if cu is None:
                u = 0.2 + rx + rng.random() * max(0.01, L - 0.4 - 2 * rx)
                z = z0 + 0.15 + rz + rng.random() * max(0.01, z1 - z0 - 0.3 - 2 * rz)
            else:
                a = rng.random() * 6.283
                d = 0.45 + 1.1 * rng.random()
                u, z = cu + math.cos(a) * d, cz + math.sin(a) * d * 0.8
            if not (0.1 + rx < u < L - 0.1 - rx and z0 + 0.1 + rz < z < z1 - 0.1 - rz):
                continue
            if any(o.u0 - rx - 0.05 < u < o.u1 + rx + 0.05 and o.zb - rz - 0.05 < z < o.zt + rz + 0.05 for o in ops):
                continue
            if clip and any(a_ * u + bb * (z + rz) > c - 0.1 for (a_, bb, c) in clip):
                continue
            ring = _star(u, z, rx, rz, rng, n=11 if big else 6, jit=0.4 if big else 0.45)
            b.fpoly('bld_plaster_grey', F, [(x, -0.003, y) for (x, y) in ring], (0, -1, 0))
            if big or rx > 0.03:
                k0 = (0.78 + 0.12 * rng.random()) if big else (0.5 + 0.2 * rng.random())
                inner = [(u + (x - u) * k0 * (0.8 + 0.4 * rng.random()), z + (y - z) * k0 * (0.8 + 0.4 * rng.random())) for (x, y) in ring]
                if all(_pip(q, ring) for q in inner):
                    b.fpoly('bld_brick_red', F, [(x, -0.005, y) for (x, y) in inner], (0, -1, 0))
            break


def _damage_collapse_ops(D, F, L, z0, z1, t, out):
    """Stepped openings that break a wall down where the collapsed region passes (broken brickwork steps
    along the courses), plus the band of brick showing where the plaster fell off along the break."""
    if not D.c:
        return [], []
    rng = D.rng
    kind = _wall_kind(out)
    rev = 'bld_wood_charred' if kind == 'wood' else ('bld_brick_red' if kind == 'plaster' else out)
    ops, band = [], []
    u = -0.35
    while u < L + 0.35:
        w = 0.16 + 0.3 * rng.random()
        um = min(L, max(0.0, u + w / 2))
        p = F.p(um, t / 2, 0.0)
        zb = D.z_break(p.x, p.y)
        if zb < z1 - 0.05:
            q_ = 0.2 if kind == 'wood' else COURSE
            zb = round(zb / q_) * q_ + q_ * int(rng.random() * 3 - 1)
            if zb < z0 + 0.25:
                zb = z0 - 0.02
            if zb < z1 - 0.05:
                ops.append(Opening('hole', u, u + w, zb, z1 + 4.0, reveal_mat=rev, reveal_mat_in=rev, frame_y=0.02,
                                   sill_mat=rev, collapse=True))
                band.append((max(0.0, u), min(L, u + w), zb))
        u += w
    return ops, band


def _collapse_band(b, D, F, band, z0, clip=()):
    """Brick showing along a broken wall top where the plaster came off with the masonry."""
    rng = D.rng

    def draw(mat, pts, y):
        for (a, bb, c) in clip:
            pts = clip_poly(pts, a, bb, c - 0.01)
            if len(pts) < 3:
                return
        b.fpoly(mat, F, [(x, y, z) for (x, z) in pts], (0, -1, 0))

    for k, (ua, ub, zb) in enumerate(band):
        if ub - ua < 0.02 or zb < z0 + 0.12:
            continue
        bw = 0.12 + 0.3 * rng.random()
        zl = max(z0 + 0.05, zb - bw)
        n = 3
        lower = [(ua + (ub - ua) * i / n, zl - 0.06 * rng.random()) for i in range(n, -1, -1)]
        poly = [(ua, zb), (ub, zb)] + lower
        draw('bld_plaster_grey', [(ua, zb), (ub, zb)] + [(x, y - 0.04) for (x, y) in lower], -0.003)
        draw('bld_brick_red', poly, -0.005)
        # the step face beside a higher neighbour
        if k + 1 < len(band) and band[k + 1][2] > zb + 0.02:
            zn = band[k + 1][2]
            sw = 0.1 + 0.15 * rng.random()
            draw('bld_brick_red', [(ub, zl), (ub + sw, zl + 0.05), (ub + sw * 0.7, zn), (ub, zn)], -0.005)
        if k > 0 and band[k - 1][2] > zb + 0.02:
            zn = band[k - 1][2]
            sw = 0.1 + 0.15 * rng.random()
            draw('bld_brick_red', [(ua - sw, zl + 0.05), (ua, zl), (ua, zn), (ua - sw * 0.7, zn)], -0.005)


# ---- windows -----------------------------------------------------------------------------------
def _shards(b, F, a0, a1, c0, c1, y, rng):
    """Glass pane with a jagged hole: shards left in the putty round the edge."""
    w, h = a1 - a0, c1 - c0
    cu = a0 + w * (0.35 + 0.3 * rng.random())
    cz = c0 + h * (0.35 + 0.3 * rng.random())
    rx = min(cu - a0, a1 - cu) - 0.012
    rz = min(cz - c0, c1 - cz) - 0.012
    if rx < 0.03 or rz < 0.03:
        return
    star = _star(cu, cz, rx, rz, rng, n=11, jit=0.55, spikes=0.5)
    for tri in tess_loops([[(a0, c0), (a1, c0), (a1, c1), (a0, c1)], star]):
        b.fpoly(GLASS, F, [(p[0], y, p[1]) for p in tri], (0, -1, 0))


def _window_state(D, style, n_lights):
    rng = D.rng
    broken = rng.random() < D.p['glass']
    st = dict(broken=broken, lights=['ok'] * n_lights, open=None, ang=0.0, scorch=False, shutters=[True, True], inner=True)
    if not broken:
        return st
    for i in range(n_lights):
        r = rng.random()
        st['lights'][i] = 'gone' if r < 0.5 else ('shards' if r < 0.88 else 'ok')
    if style in ('cross', 'casement2', 'single') and rng.random() < 0.35:
        st['open'] = int(rng.random() * 2)
        st['ang'] = math.radians(25 + 60 * rng.random())
    st['scorch'] = rng.random() < D.p['scorch']
    st['shutters'] = [rng.random() > 0.35, rng.random() > 0.35]
    st['inner'] = rng.random() < 0.4
    return st


# ---- roofs -------------------------------------------------------------------------------------
def _clip_seg(a, c, planes):
    """Clips segment a-c to the half-planes (a*x + b*y <= c); returns (p, q) or None."""
    t0, t1 = 0.0, 1.0
    for (pa, pb, pc) in planes:
        fa = pa * a[0] + pb * a[1] - pc
        fc = pa * c[0] + pb * c[1] - pc
        if fa > 1e-9 and fc > 1e-9:
            return None
        if fa > 1e-9 or fc > 1e-9:
            t = fa / (fa - fc)
            if fa > 1e-9:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
    if t1 - t0 < 1e-6:
        return None
    return ((a[0] + (c[0] - a[0]) * t0, a[1] + (c[1] - a[1]) * t0), (a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1))


def _damaged_slope(b, pts, vthick, flags, damage, mat, under, fascia):
    """A roof slope (convex polygon whose first edge is its lower, horizontal edge) with battle damage:
    holes torn along the tile courses, the collapse cut away, exposed battens and rafters (some broken,
    sagging or hanging), slipped tiles in the holes; records the tiles fallen below the eaves. Returns False
    (draws nothing) when this slope is undamaged."""
    D = Damage.of(damage)
    rng = D.rng
    p0, p1 = pts[0], pts[1]
    e = Vector((p1.x - p0.x, p1.y - p0.y, 0.0))
    if e.length < 1e-6:
        return False
    e.normalize()
    n = _newell(pts).normalized()
    if n.z < 0:
        n = -n
    v = n.cross(e)
    if v.z < 0:
        v = -v
    uv2 = [((p - p0).dot(e), (p - p0).dot(v)) for p in pts]

    def to3(u, w, depth=0.0):
        return p0 + e * u + v * w - n * depth

    U0, U1 = min(p[0] for p in uv2), max(p[0] for p in uv2)
    V0, V1 = min(p[1] for p in uv2), max(p[1] for p in uv2)
    area = abs(sum(uv2[i][0] * uv2[(i + 1) % len(uv2)][1] - uv2[(i + 1) % len(uv2)][0] * uv2[i][1] for i in range(len(uv2)))) / 2
    if area < 0.5:
        return False
    # convex clip planes of the slope polygon (CCW)
    sgn = 1.0 if sum(uv2[i][0] * uv2[(i + 1) % len(uv2)][1] - uv2[(i + 1) % len(uv2)][0] * uv2[i][1] for i in range(len(uv2))) > 0 else -1.0
    planes = []
    for i in range(len(uv2)):
        a, c = uv2[i], uv2[(i + 1) % len(uv2)]
        if sgn < 0:
            a, c = c, a
        pa, pb = (c[1] - a[1]), -(c[0] - a[0])
        planes.append((pa, pb, pa * a[0] + pb * a[1]))
    rect = all(any(abs(p[0] - cu) < 1e-4 and abs(p[1] - cv) < 1e-4 for p in uv2) for cu in (U0, U1) for cv in (V0, V1))

    def inside(u, w, m=0.0):
        return all(pa * u + pb * w <= pc - m * math.hypot(pa, pb) for (pa, pb, pc) in planes)

    # holes on this slope
    holes = []
    nh = D._count(D.p['roof'] * area / 40.0)
    for _ in range(nh):
        for _t in range(30):
            sz = D.p['roof_size'] * (0.75 + 0.5 * rng.random())
            ru, rv = 1.0 * sz, 0.8 * sz
            cu = U0 + ru + 0.3 + rng.random() * max(0.01, U1 - U0 - 2 * ru - 0.6)
            cv = V0 + rv + 0.5 + rng.random() * max(0.01, V1 - V0 - 2 * rv - 0.8)
            if not inside(cu, cv, max(ru, rv) * 0.6):
                continue
            if any(math.hypot(cu - h[0], cv - h[1]) < 0.9 * (max(ru, rv) + h[2]) for h in holes):
                continue
            holes.append((cu, cv, max(ru, rv), _star(cu, cv, ru, rv, rng, n=14, jit=0.4)))
            break
    tiles_mat = mat in ('bld_roof_tiles', 'bld_roof_shingle')
    cw = 0.18 if mat != 'bld_roof_shingle' else 0.14
    rh = {'bld_roof_tiles': 0.135, 'bld_roof_shingle': 0.2, 'bld_roof_tin': 0.26, 'bld_thatch': 0.26}.get(mat, 0.2)
    jf = 0.55 if tiles_mat else 0.85        # torn sheet metal and burnt thatch: more ragged than tile courses
    if mat in ('bld_roof_tin', 'bld_thatch'):
        cw = 0.26
    nu = max(1, int(math.ceil((U1 - U0) / cw)))
    nv = max(1, int(math.ceil((V1 - V0) / rh)))
    xs = [U0 + (U1 - U0) * i / nu for i in range(nu + 1)]
    ys = [V0 + (V1 - V0) * j / nv for j in range(nv + 1)]
    removed = set()
    for i in range(nu):
        for j in range(nv):
            cu, cv = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(_pip((cu, cv), h[3]) for h in holes):
                removed.add((i, j))
                continue
            if D.c:
                q = to3(cu, cv)
                if D.roof_gone(q.x, q.y):
                    removed.add((i, j))
    if not removed:
        return False
    # no cells touching only at a corner (keeps every outline a simple loop)
    changed = True
    while changed:
        changed = False
        for i in range(nu - 1):
            for j in range(nv - 1):
                a, b2, c, d = (i, j) in removed, (i + 1, j) in removed, (i, j + 1) in removed, (i + 1, j + 1) in removed
                if (a and d and not b2 and not c) or (b2 and c and not a and not d):
                    removed.add((i + 1, j) if not b2 else (i, j))
                    changed = True
    solid = {(i, j) for i in range(nu) for j in range(nv) if (i, j) not in removed}
    loops = region_loops(list(range(nu + 1)), list(range(nv + 1)), solid)

    def jit(i, j):
        i, j = int(round(i)), int(round(j))
        x, y = xs[i], ys[j]
        if 0 < i < nu:
            x += (_hash(np.array([i * 7919 + j * 104729]), D.seed + 3)[0] - 0.5) * cw * jf
        if 0 < j < nv:
            y += (_hash(np.array([i * 6007 + j * 7727]), D.seed + 5)[0] - 0.5) * rh * jf * 0.8
        return (x, y)

    jl = [[jit(i, j) for (i, j) in lp] for lp in loops]
    top_mat_d = 0.035
    for tri in tess_loops(jl):
        polys = [list(tri)]
        if not rect:
            pp = list(tri)
            for (pa, pb, pc) in planes:
                pp = clip_poly(pp, pa, pb, pc)
                if len(pp) < 3:
                    break
            polys = [pp] if len(pp) >= 3 else []
        for pp in polys:
            b.poly(mat, [to3(u, w) for (u, w) in pp], normal=n)
            if under:
                b.poly(under, [to3(u, w) - Vector((0, 0, vthick)) for (u, w) in pp], normal=-n)
    # faces along the edges: torn edges (tile ends over board ends), eaves and verges where they remain
    side = fascia if fascia else mat
    for lp, jlp in zip(loops, jl):
        m = len(lp)
        for k in range(m):
            (ia, ja), (ic, jc) = lp[k], lp[(k + 1) % m]
            a, c = jlp[k], jlp[(k + 1) % m]
            on_u0 = abs(ia) < 1e-6 and abs(ic) < 1e-6
            on_u1 = abs(ia - nu) < 1e-6 and abs(ic - nu) < 1e-6
            on_v0 = abs(ja) < 1e-6 and abs(jc) < 1e-6
            on_v1 = abs(ja - nv) < 1e-6 and abs(jc - nv) < 1e-6
            seg = _clip_seg(a, c, planes) if not rect else (a, c)
            if not seg:
                continue
            a2, c2 = seg
            du, dw = c2[0] - a2[0], c2[1] - a2[1]
            nrm = e * dw - v * du          # outward (solid on the left of a CCW loop)
            ta, tc = to3(*a2), to3(*c2)
            dz = Vector((0, 0, vthick))
            if on_u0 or on_u1 or on_v0 or on_v1:
                # border of the slope's box: an edge of the original slope
                if rect:
                    fl = flags[3] if on_u0 else flags[1] if on_u1 else flags[0] if on_v0 else flags[2]
                else:
                    fl = flags[0] if on_v0 else None
                if fl:
                    b.poly(fascia if fl in ('eave', 'verge') else mat, [ta, tc, tc - dz, ta - dz], normal=nrm)
                continue
            dt = Vector((0, 0, top_mat_d / max(0.2, n.z)))
            b.poly(mat, [ta, tc, tc - dt, ta - dt], normal=nrm)
            b.poly(under or 'bld_wood_planks', [ta - dt, tc - dt, tc - dz, ta - dz], normal=nrm)
    # structure under the tiles: rafters every 0.9 m along the slope, battens across
    def gone(u, w):
        i = min(nu - 1, max(0, int((u - U0) / (U1 - U0) * nu)))
        j = min(nv - 1, max(0, int((w - V0) / (V1 - V0) * nv)))
        return (i, j) in removed

    def intervals(fixed, lo, hi, step, along_u):
        out, cur = [], None
        k = int((hi - lo) / step) + 1
        for s in range(k + 1):
            x = lo + (hi - lo) * s / k
            g = gone(x, fixed) if along_u else gone(fixed, x)
            if g and inside(*((x, fixed) if along_u else (fixed, x)), m=-0.05):
                if cur is None:
                    cur = [x, x]
                cur[1] = x
            elif cur is not None:
                out.append(cur)
                cur = None
        if cur is not None:
            out.append(cur)
        return out

    wood = 'bld_wood_charred' if mat == 'bld_thatch' else 'bld_wood_planks'
    rd = 0.075 + 0.07                     # rafter centre depth under the roof surface
    if True:
        uo = U0 + 0.35
        u = uo
        while u < U1 - 0.2:
            for (va, vb) in intervals(u, V0, V1, rh * 0.5, along_u=False):
                lo_ok = va > V0 + rh and inside(u, va - rh, 0.02)
                hi_ok = vb < V1 - rh and inside(u, vb + rh, 0.02)
                charred = D.c is not None and rng.random() < 0.5
                wm = 'bld_wood_charred' if charred else wood
                a3, c3 = to3(u, va - 0.12, rd), to3(u, vb + 0.12, rd)
                r = rng.random()
                if lo_ok and hi_ok:
                    if r > D.p['rafters']:
                        timber_piece(b, a3, c3, 0.08, 0.14, rng, mat=wm, splinter=False, ends=False)
                    else:
                        # snapped: the upper part sticks out, the lower part sags into the attic
                        vbk = va + (vb - va) * (0.3 + 0.4 * rng.random())
                        timber_piece(b, c3, to3(u, vbk, rd), 0.08, 0.14, rng, mat=wm)
                        ang = math.radians(15 + 30 * rng.random())
                        L = (vbk - va + 0.12) * (0.8 + 0.2 * rng.random())
                        dvec = (v * math.cos(ang) - n * math.sin(ang)).normalized()
                        timber_piece(b, a3, a3 + dvec * L, 0.08, 0.14, rng, mat=wm)
                elif hi_ok:
                    st = min(vb - va, 0.3 + 0.9 * rng.random())
                    tip = to3(u, vb - st, rd)
                    timber_piece(b, c3, tip, 0.08, 0.14, rng, mat=wm)
                    if rng.random() < 0.45:
                        ang = math.radians(30 + 30 * rng.random())
                        dvec = (-v * math.cos(ang) - Vector((0, 0, 1)) * math.sin(ang)).normalized()
                        timber_piece(b, tip, tip + dvec * (0.8 + 1.2 * rng.random()), 0.08, 0.14, rng, mat='bld_wood_charred' if charred else wm)
                elif lo_ok:
                    st = min(vb - va, 0.25 + 0.7 * rng.random())
                    timber_piece(b, a3, to3(u, va + st, rd + 0.08 * rng.random()), 0.08, 0.14, rng, mat=wm)
            u += 0.9
        # battens
        bs = 0.38 if tiles_mat else (0.5 if mat == 'bld_roof_tin' else 0.4)
        w = V0 + bs * 0.5
        bd = 0.035 + 0.02
        while w < V1 - 0.1:
            for (ua, ub) in intervals(w, U0, U1, cw * 0.5, along_u=True):
                lo_ok = ua > U0 + cw and inside(ua - cw, w, 0.02)
                hi_ok = ub < U1 - cw and inside(ub + cw, w, 0.02)
                r = rng.random()
                a3, c3 = to3(ua - 0.1, w, bd), to3(ub + 0.1, w, bd)
                if lo_ok and hi_ok and r < 0.45:
                    timber_piece(b, a3, c3, 0.05, 0.035, rng, mat=wood, splinter=False, ends=False)
                elif r < 0.85:
                    if lo_ok:
                        L = min(ub - ua, 0.15 + 0.8 * rng.random())
                        timber_piece(b, a3, to3(ua + L, w, bd + 0.06 * rng.random()), 0.05, 0.035, rng, mat=wood)
                    if hi_ok:
                        L = min(ub - ua, 0.15 + 0.8 * rng.random())
                        timber_piece(b, c3, to3(ub - L, w, bd + 0.06 * rng.random()), 0.05, 0.035, rng, mat=wood)
            w += bs
    # slipped tiles lying in the holes, and the spill on the ground below the eave
    for (cu, cv, rr, star) in holes:
        if tiles_mat:
            # tiles that lost their battens hang over the upper edge of the hole, tipped down into it
            for _ in range(int((2 + 4 * rng.random()) * D.p['detail'])):
                uu = cu + (rng.random() - 0.5) * rr * 1.2
                ww = cv
                while ww < V1 - rh and gone(uu, ww):
                    ww += rh * 0.5
                if not gone(uu, ww - rh * 0.6) or ww >= V1 - rh or not inside(uu, ww + 0.2, 0.15):
                    continue
                tip = math.radians(12 + 30 * rng.random())
                rot = Matrix((e, v, n)).transposed() @ _rot((rng.random() - 0.5) * 0.5, 0.0, 0.0) @ Matrix.Rotation(-tip, 3, 'X')
                hang = rot.col[1]
                pos = to3(uu, ww, 0.025) - hang * 0.12
                _piece(b, mat, pos, (0.18, 0.38, 0.014), rot, uv=_tile_uv(rng) if mat == 'bld_roof_tiles' else None,
                       off=(rng.random() * 3, rng.random() * 3))
        q = to3(cu, V0)
        outd = Vector((-v.x, -v.y, 0.0))
        if outd.length > 1e-6 and D.p['tiles'] > 0:
            outd.normalize()
            g = q + outd * (0.8 + 1.2 * rng.random())
            D.add_spill('roof', x=g.x, y=g.y, r=rr, yaw=math.atan2(e.y, e.x), mat=mat)
    if D.c:
        # a share of the collapsed roof lies in the heap: remember the eave line over the collapse
        pass
    return True


def _gutter_damaged(b, D, gutters, pa, pc, gr):
    """A gutter run with damage: cut where the collapse took the eave, pieces missing (lying below),
    pieces hanging down from one bracket."""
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
    for (ra, rc) in runs:
        L = (rc - ra).length
        d = (rc - ra) / L
        k = max(1, int(L / 1.6))
        for s_ in range(k):
            a = ra + d * (L * s_ / k)
            c = ra + d * (L * (s_ + 1) / k)
            r = rng.random()
            if r < D.p['gutters'] * 0.15:
                D.add_spill('piece', what='gutter', x=(a.x + c.x) / 2, y=(a.y + c.y) / 2, dx=d.x, dy=d.y, L=(c - a).length, gr=gr, mat=gutters)
                continue
            if r < D.p['gutters'] * 0.3:
                ang = math.radians(10 + 30 * rng.random())
                piv, dirv = (a, d) if rng.random() < 0.5 else (c, -d)
                hang = (dirv * math.cos(ang) - Vector((0, 0, 1)) * math.sin(ang)).normalized()
                q = piv + hang * (c - a).length
                b.cyl(gutters, piv, q, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
                b.cyl(gutters, piv, q, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)
                continue
            b.cyl(gutters, a, c, gr, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False))
            b.cyl(gutters, a, c, gr - 0.006, segs=6, arc=(math.pi / 2, math.pi * 1.5), caps=(False, False), inside=True)


def _cyl_trimmed(b, D, mat, p0, p1, r, **kw):
    """Cylinder (ridge/hip tiles) with the parts over the collapse left out."""
    if not D or not D.c:
        b.cyl(mat, p0, p1, r, **kw)
        return
    p0, p1 = Vector(p0), Vector(p1)
    k = max(2, int((p1 - p0).length / 0.3))
    run = None
    for i in range(k + 1):
        q = p0.lerp(p1, i / k)
        ok = not D.roof_gone(q.x, q.y)
        if ok and run is None:
            run = q
        if (not ok or i == k) and run is not None:
            end = q if ok else p0.lerp(p1, (i - 1) / k)
            if (end - run).length > 0.1:
                b.cyl(mat, run, end, r, **kw)
            run = None


def _box_minus(box, cut):
    """Plan rectangle box minus rectangle cut -> up to four rectangles (x0, x1, y0, y1)."""
    x0, x1, y0, y1 = box
    c0, c1, d0, d1 = cut
    if c1 <= x0 or c0 >= x1 or d1 <= y0 or d0 >= y1:
        return [box]
    out = []
    if c0 > x0:
        out.append((x0, c0, y0, y1))
    if c1 < x1:
        out.append((c1, x1, y0, y1))
    a0, a1 = max(x0, c0), min(x1, c1)
    if d0 > y0:
        out.append((a0, a1, y0, d0))
    if d1 < y1:
        out.append((a0, a1, d1, y1))
    return [r for r in out if r[1] - r[0] > 0.02 and r[3] - r[2] > 0.02]


# ---- slabs ---------------------------------------------------------------------------------------
def _damaged_slab(b, D, x0, x1, y0, y1, z_top, thick, holes, top, regions, bottom, edge, col, F):
    """slab() with the collapse cut out: the floor broken along a ragged line, boards and joists sticking
    out over the void, a section of floor hanging down into the room below."""
    rng = D.rng
    step = 0.3
    gx = sorted({x0, x1, *[h[0] for h in holes], *[h[1] for h in holes], *[r[0][0] for r in regions], *[r[0][1] for r in regions],
                 *[x0 + step * k for k in range(1, int((x1 - x0) / step))]})
    gy = sorted({y0, y1, *[h[2] for h in holes], *[h[3] for h in holes], *[r[0][2] for r in regions], *[r[0][3] for r in regions],
                 *[y0 + step * k for k in range(1, int((y1 - y0) / step))]})
    xs = [x for x in gx if x0 - EPS <= x <= x1 + EPS]
    ys = [y for y in gy if y0 - EPS <= y <= y1 + EPS]
    zb = z_top - thick
    solid, gonec = set(), set()
    bymat = {}
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            xm, ym = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(h[0] < xm < h[1] and h[2] < ym < h[3] for h in holes):
                continue
            p = F.p(xm, ym, z_top)
            if D.z_break(p.x, p.y) < z_top + 0.25:
                gonec.add((i, j))
                continue
            solid.add((i, j))
            m = next((mm for (r, mm) in regions if r[0] <= xm <= r[1] and r[2] <= ym <= r[3]), top)
            if m:
                bymat.setdefault(m, set()).add((i, j))
    for m, cells in bymat.items():
        b.region(m, F, xs, ys, cells, z_top, 1, plane='xy')
    if bottom and solid:
        b.region(bottom, F, xs, ys, solid, zb, -1, plane='xy')
    nx, ny = len(xs) - 1, len(ys) - 1
    edges = []
    for (i, j) in solid:
        for (di, dj) in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ii, jj = i + di, j + dj
            if not (0 <= ii < nx and 0 <= jj < ny) or (ii, jj) in solid:
                continue
            a0, a1, c0, c1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
            if di == -1:
                q = [(a0, c1), (a0, c0)]
            elif di == 1:
                q = [(a1, c0), (a1, c1)]
            elif dj == -1:
                q = [(a0, c0), (a1, c0)]
            else:
                q = [(a1, c1), (a0, c1)]
            b.fpoly(edge, F, [(q[0][0], q[0][1], zb), (q[1][0], q[1][1], zb), (q[1][0], q[1][1], z_top), (q[0][0], q[0][1], z_top)], (di, dj, 0))
            if (ii, jj) in gonec:
                edges.append(((a0 + a1) / 2 + di * (a1 - a0) / 2, (c0 + c1) / 2 + dj * (c1 - c0) / 2, di, dj))
    # broken boards and joists over the void, one hanging section
    rng.shuffle(edges)
    for (ex, ey, di, dj) in edges[:int(10 * D.p['detail'])]:
        L = 0.25 + 0.9 * rng.random()
        drop = math.radians(5 + 35 * rng.random())
        dvec = Vector((di, dj, 0)) * math.cos(drop) - Vector((0, 0, 1)) * math.sin(drop)
        if rng.random() < 0.82:
            a = F.p(ex - di * 0.05, ey - dj * 0.05, z_top - 0.012)
            timber_piece(b, a, a + F.dir(dvec.x, dvec.y, dvec.z) * L, 0.14, 0.024, rng, mat='bld_floor_boards')
        else:
            a = F.p(ex - di * 0.05, ey - dj * 0.05, z_top - 0.13)
            timber_piece(b, a, a + F.dir(dvec.x, dvec.y, dvec.z) * (0.5 + 0.6 * rng.random()), 0.12, 0.2, rng,
                         mat='bld_wood_charred' if rng.random() < 0.4 else 'bld_wood_planks')
    if edges:
        # a section of floor hanging down from the broken edge: boards of different lengths on two joists
        ex, ey, di, dj = edges[0]
        ang = math.radians(35 + 25 * rng.random())
        side = Vector((-dj, di, 0))
        dvec = Vector((di, dj, 0)) * math.cos(ang) - Vector((0, 0, 1)) * math.sin(ang)
        nb = 5 + int(rng.random() * 3)
        for k in range(nb):
            o = (k - (nb - 1) / 2) * 0.15
            L = 0.7 + 0.8 * rng.random()
            a = Vector((ex, ey, z_top - 0.012)) + side * o
            q = a + dvec * L
            timber_piece(b, F.p(a.x, a.y, a.z), F.p(q.x, q.y, q.z), 0.14, 0.024, rng, mat=top or 'bld_floor_boards', splinter=rng.random() < 0.5)
        for o in (-0.4, 0.35):
            a = Vector((ex, ey, z_top - 0.12)) + side * o
            q = a + dvec * (0.6 + 0.5 * rng.random())
            timber_piece(b, F.p(a.x, a.y, a.z), F.p(q.x, q.y, q.z), 0.1, 0.18, rng, mat='bld_wood_charred')
    if col:
        for (j0, j1, i0, i1) in merge_rects({(j, i) for (i, j) in solid}):
            b.col(col, F, xs[i0], xs[i1], ys[j0], ys[j1], zb, z_top)


# ---- ground debris -------------------------------------------------------------------------------
def _clear_of_doors(b, x, y, r, z=0.0):
    """True if a heap of radius r at (x, y) on level z keeps 1.3 m clear of every doorway on that level."""
    return all(math.hypot(x - d.x, y - d.y) > r + 1.3 for d in b.doors if abs(d.z - z) < 1.5)


def _damage_finish(D, b):
    rng = D.rng
    det = D.p['detail']
    for kind, s in D.spills:
        if kind == 'hole':
            F, u, z, w, h, t, wall_m = s['F'], s['u'], s['z'], s['w'], s['h'], s['t'], s['wall']
            size = max(0.4, (w * h) ** 0.5)
            if _wall_kind(wall_m) == 'wood':
                p = F.p(u, -0.6 - 0.6 * rng.random(), 0.0)
                if _clear_of_doors(b, p.x, p.y, 0.8):
                    scatter(b, p.x, p.y, 0.6 + 0.3 * size, 0.45 + 0.2 * size, rng, yaw=F.yaw, n=int(10 * det), kinds=('splinter',))
            elif z - h / 2 < 2.6:
                rx, ry = 0.7 + 0.5 * size + 0.3 * rng.random(), 0.5 + 0.35 * size + 0.2 * rng.random()
                p = F.p(u + (rng.random() - 0.5) * 0.4, -0.02, 0.0)
                if _clear_of_doors(b, p.x, p.y, rx):
                    heap(b, p.x, p.y, rx, ry, 0.3 + 0.3 * size, rng, yaw=F.yaw + math.pi, half=True, wall=wall_m,
                         chunks=int(16 * det), timber=0, tiles=0)
            else:
                p = F.p(u, -1.0 - 1.2 * rng.random(), 0.0)
                if _clear_of_doors(b, p.x, p.y, 1.0):
                    scatter(b, p.x, p.y, 0.8 + 0.4 * size, 0.6 + 0.3 * size, rng, yaw=F.yaw, n=int(12 * det),
                            kinds=('brick', 'brick', 'plaster'))
            if D.p['inside'] and D.levels and t >= 0.2 and _wall_kind(wall_m) != 'wood':
                cands = [lv_ for lv_ in D.levels if lv_ <= z - h / 2 + 0.05]
                lv = max(cands) if cands else None
                if lv is not None:
                    q = F.p(u, t + 0.55, 0.0)
                    if _clear_of_doors(b, q.x, q.y, 0.6, lv) and not D.in_collapse(q.x, q.y, lv + 0.1):
                        heap(b, q.x, q.y, 0.55 + 0.25 * size, 0.4 + 0.15 * size, 0.12 + 0.08 * size, rng, yaw=F.yaw, half=True,
                             z0=lv + 0.005, skirt=-0.01, wall=wall_m, chunks=int(8 * det), timber=0, col=None)
        elif kind == 'roof':
            if not _clear_of_doors(b, s['x'], s['y'], s['r']):
                continue
            mt = s['mat'] if s['mat'] in ('bld_roof_tiles', 'bld_roof_shingle', 'bld_roof_tin', 'bld_thatch') else 'bld_roof_tiles'
            n = int((6 + 8 * s['r']) * det * D.p['tiles'])
            if n <= 0:
                continue
            if mt == 'bld_thatch':
                kinds = ('batten', 'splinter')
            else:
                kinds = ('tile', 'tile', 'tile', 'batten')
            scatter(b, s['x'], s['y'], 0.7 + 0.8 * s['r'], 0.5 + 0.5 * s['r'], rng, yaw=s['yaw'], n=n, kinds=kinds, mat_tile=mt,
                    mat=mt != 'bld_thatch')
        elif kind == 'piece':
            if s['what'] == 'gutter':
                d = Vector((s['dx'], s['dy'], 0))
                side = Vector((-d.y, d.x, 0))
                c = Vector((s['x'], s['y'], 0.0)) + side * (0.4 + 0.6 * rng.random()) * (1 if rng.random() < 0.5 else -1)
                a = math.atan2(d.y, d.x) + (rng.random() - 0.5) * 0.8
                dv = Vector((math.cos(a), math.sin(a), 0))
                L = s['L'] * (0.5 + 0.5 * rng.random())
                b.cyl(s['mat'], c - dv * L / 2 + Vector((0, 0, 0.0)), c + dv * L / 2 + Vector((0, 0, 0.02)), s['gr'], segs=6,
                      arc=(math.pi / 2 - 0.4, math.pi * 1.5 - 0.4), caps=(False, False))
            elif s['what'] == 'pipe':
                c = Vector((s['x'], s['y'], 0.02))
                a = rng.random() * 6.283
                dv = Vector((math.cos(a), math.sin(a), 0))
                b.cyl(s['mat'], c - dv * s['L'] / 2, c + dv * s['L'] / 2 + Vector((0, 0, 0.03)), 0.05, segs=6)
            elif s['what'] == 'leaf':
                rot = _rot(s['yaw'] + (rng.random() - 0.5) * 0.6, 0.0, 0.0)
                _piece(b, s['mat'], (s['x'], s['y'], 0.0 + s['th'] / 2 - 0.01), (s['w'], s['h'], s['th']), rot,
                       off=(rng.random(), rng.random()), skip=('-z',))
    # the collapsed corner: one big heap outside, one inside on the floor below the break
    if D.c and D.c.get('heap', True):
        c = D.c
        ox, oy = c.get('out', (0.0, 0.0))
        r = c['r']
        hx, hy = c['x'] + ox * r * 0.35, c['y'] + oy * r * 0.35
        yaw = math.atan2(oy, ox) if (ox or oy) else 0.0
        heap(b, hx, hy, r * 0.75, r * 0.6, min(1.6, 0.6 + (c['z1'] - c['z0']) * 0.22), rng, yaw=yaw,
             wall=c.get('wall', 'bld_plaster_ochre'), chunks=int(40 * det), timber=int(5 * det), tiles=int(10 * det))
        if c.get('floor') is not None and c.get('inner'):
            # inside, in the corner under the break (kept inside the walls)
            fz = c['floor']
            ix0, ix1, iy0, iy1 = c['inner']
            cxi = ix0 if abs(c['x'] - ix0) < abs(c['x'] - ix1) else ix1
            cyi = iy0 if abs(c['y'] - iy0) < abs(c['y'] - iy1) else iy1
            rr = min(1.1, (ix1 - ix0) / 3, (iy1 - iy0) / 3)
            ix = cxi + (rr if cxi == ix0 else -rr)
            iy = cyi + (rr if cyi == iy0 else -rr)
            if _clear_of_doors(b, ix, iy, rr, fz):
                heap(b, ix, iy, rr * 0.95, rr * 0.95, 0.4 + 0.15 * rng.random(), rng, yaw=0.0, z0=fz + 0.005, skirt=-0.01,
                     wall=c.get('wall', 'bld_plaster_ochre'), chunks=int(14 * det), timber=int(2 * det), tiles=int(3 * det))
    for _ in range(D.p['rubble']):
        if not getattr(D, '_walls', None):
            break
        F, L = D._walls[int(rng.random() * len(D._walls))]
        p = F.p(0.8 + rng.random() * max(0.1, L - 1.6), -0.02, 0.0)
        if _clear_of_doors(b, p.x, p.y, 1.2):
            heap(b, p.x, p.y, 1.0 + 0.6 * rng.random(), 0.7 + 0.4 * rng.random(), 0.45 + 0.35 * rng.random(), rng,
                 yaw=F.yaw + math.pi, half=True, chunks=int(16 * det), timber=1)


# ================================================================================================
# 6. Mesh building, export (glb + shared textures), previews
# ================================================================================================
def _uv_axes(n):
    n = n.normalized()
    if abs(n.z) > 0.999:
        U = Vector((1.0, 0.0, 0.0))
    else:
        U = Vector((0.0, 0.0, 1.0)).cross(n).normalized()
    V = n.cross(U)
    return U, V


DISSOLVE = os.environ.get('BLD_DISSOLVE', '0') == '1'


def build_meshes(b, smooth_angle=32.0):
    """One mesh object per material: welded, coplanar faces dissolved, world-space UVs, sharp edges by
    angle. Returns (objects, triangles per material)."""
    objs, tris = [], {}
    uvpolys = getattr(b, 'uvpolys', {})
    for mname in sorted(set(b.polys) | set(uvpolys)):
        plist = b.polys.get(mname, [])
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new('UVMap')
        for pts, rot in plist:
            vs = [bm.verts.new(p) for p in pts]
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            f.material_index = 1 if rot else 0
        for pts, uvs in uvpolys.get(mname, []):
            vs = [bm.verts.new(p) for p in pts]
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            f.material_index = 2
            for lp, uv in zip(f.loops, uvs):
                lp[uvl].uv = uv
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
        # drop duplicated faces (same vertex set) left by welding coincident polygons
        seen = {}
        dup = []
        for f in bm.faces:
            k = tuple(sorted(v.index for v in f.verts)) if False else tuple(sorted(id(v) for v in f.verts))
            if k in seen:
                dup.append(f)
            else:
                seen[k] = f
        if dup:
            bmesh.ops.delete(bm, geom=dup, context='FACES_ONLY')
        if DISSOLVE:
            bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.3), verts=bm.verts, edges=bm.edges, delimit={'MATERIAL'})
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
        bm.normal_update()
        per = period(mname)
        ou, ov = b.uv_off
        for f in bm.faces:
            if f.material_index == 2:
                f.material_index = 0
                f.smooth = True
                continue
            U, V = _uv_axes(f.normal)
            for lp in f.loops:
                p = lp.vert.co
                u, v = p.dot(U) / per + ou, p.dot(V) / per + ov
                if f.material_index == 1:
                    u, v = v, -u
                lp[uvl].uv = (u, v)
            f.material_index = 0
            f.smooth = True
        lim = math.cos(math.radians(smooth_angle))
        for e in bm.edges:
            lf = e.link_faces
            e.smooth = len(lf) == 2 and lf[0].normal.dot(lf[1].normal) > lim
        me = bpy.data.meshes.new(f'{b.id}_{mname}')
        bm.to_mesh(me)
        tris[mname] = len(bm.faces)
        bm.free()
        ob = bpy.data.objects.new(f'{b.id}_{mname}', me)
        bpy.context.scene.collection.objects.link(ob)
        ob.data.materials.append(get_material(mname))
        objs.append(ob)
    return objs, tris


def build_empties(b):
    out = []
    coll = bpy.context.scene.collection
    for i, (surf, c, h, yaw) in enumerate(b.colliders):
        e = bpy.data.objects.new(f'COL_{surf}_{i}', None)
        e.empty_display_type = 'CUBE'
        e.empty_display_size = 1.0
        e.location = c
        e.scale = h
        e.rotation_euler = (0.0, 0.0, yaw)
        coll.objects.link(e)
        out.append(e)
    for i, p in enumerate(b.doors):
        e = bpy.data.objects.new(f'DOOR_{i}', None)
        e.empty_display_size = 0.3
        e.location = p
        coll.objects.link(e)
        out.append(e)
    for i, p in enumerate(b.covers):
        e = bpy.data.objects.new(f'COVER_{i}', None)
        e.empty_display_size = 0.2
        e.location = p
        coll.objects.link(e)
        out.append(e)
    return out


def _glb_read(path):
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF'
    off = 12
    js, binc = None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            js = json.loads(chunk.decode('utf-8'))
        elif ctype == b'BIN\x00':
            binc = chunk
        off += 8 + clen
    return js, binc


def _glb_write(path, js, binc):
    jb = json.dumps(js, separators=(',', ':')).encode('utf-8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    binc += b'\x00' * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(jb) + (8 + len(binc) if binc else 0)
    out = struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(jb), b'JSON') + jb
    if binc:
        out += struct.pack('<I4s', len(binc), b'BIN\x00') + binc
    tmp = path + f'.{os.getpid()}.tmp'
    with open(tmp, 'wb') as fh:
        fh.write(out)
    os.replace(tmp, path)


def relink_textures(path):
    """Strips the images the exporter embedded and points every library material at the shared JPEGs in
    tex/ (base colour, metallic-roughness, normal), so all buildings share one copy of each texture."""
    js, binc = _glb_read(path)
    old_imgs = js.get('images', [])
    drop_views = {im['bufferView'] for im in old_imgs if 'bufferView' in im}
    keep = [i for i in range(len(js.get('bufferViews', []))) if i not in drop_views]
    remap = {old: new for new, old in enumerate(keep)}
    newbin = bytearray()
    views = []
    for old in keep:
        bv = dict(js['bufferViews'][old])
        start = bv.get('byteOffset', 0)
        chunk = binc[start:start + bv['byteLength']]
        while len(newbin) % 4:
            newbin.append(0)
        bv['byteOffset'] = len(newbin)
        bv['buffer'] = 0
        newbin += chunk
        views.append(bv)
    js['bufferViews'] = views
    for acc in js.get('accessors', []):
        if 'bufferView' in acc:
            acc['bufferView'] = remap[acc['bufferView']]
    js['buffers'] = [{'byteLength': len(newbin)}] if newbin else []
    images, textures = [], []
    js['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]

    def tex(uri):
        images.append({'uri': uri})
        textures.append({'sampler': 0, 'source': len(images) - 1})
        return len(textures) - 1

    for m in js.get('materials', []):
        name = m.get('name', '')
        for k in ('occlusionTexture', 'emissiveTexture', 'extensions', 'normalTexture'):
            m.pop(k, None)
        if name in MATERIALS:
            m['pbrMetallicRoughness'] = {
                'baseColorTexture': {'index': tex(TEX_URI + os.path.basename(tex_paths(name)['c']))},
                'metallicRoughnessTexture': {'index': tex(f'{TEX_URI}{name}_r.jpg')},
                'metallicFactor': 1.0, 'roughnessFactor': 1.0,
            }
            m['normalTexture'] = {'index': tex(f'{TEX_URI}{name}_n.jpg')}
            m.pop('alphaMode', None)
            m.pop('alphaCutoff', None)
            m.pop('doubleSided', None)
            if name in ALPHA_MATERIALS:
                m['alphaMode'] = 'MASK'
                m['alphaCutoff'] = 0.5
        elif name == GLASS:
            m['pbrMetallicRoughness'] = {'baseColorFactor': [0.06, 0.075, 0.08, 0.3], 'metallicFactor': 0.0, 'roughnessFactor': 0.05}
            m['alphaMode'] = 'BLEND'
            m['doubleSided'] = True
    js['images'] = images
    js['textures'] = textures
    used = set()

    def scan(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == 'extensions' and isinstance(v, dict):
                    used.update(v.keys())
                scan(v)
        elif isinstance(o, list):
            for v in o:
                scan(v)
    scan({k: v for k, v in js.items() if k not in ('extensionsUsed', 'extensionsRequired')})
    if used:
        js['extensionsUsed'] = sorted(used)
    else:
        js.pop('extensionsUsed', None)
    js.pop('extensionsRequired', None)
    _glb_write(path, js, bytes(newbin))
    return len(newbin)


def export(b, path=None, budget=None):
    """Builds the meshes and empties and writes public/models/buildings/<id>.glb. Returns stats."""
    path = path or os.path.join(OUT_DIR, f'{b.id}.glb')
    objs, tris = build_meshes(b)
    empties = build_empties(b)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs + empties:
        o.select_set(True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_image_format='JPEG', export_texcoords=True, export_normals=True, export_cameras=False,
                              export_lights=False, export_extras=False)
    size_bin = relink_textures(path)
    total = sum(tris.values())
    print(f'EXPORTED {b.id}: {total} triangles, {len(b.colliders)} colliders, {len(b.doors)} doors, {len(b.covers)} cover points, '
          f'{os.path.getsize(path) // 1024} KB')
    for m, n in sorted(tris.items(), key=lambda kv: -kv[1]):
        print(f'   {m:24s} {n:6d}')
    if budget and total > budget:
        print(f'WARNING: {b.id} has {total} triangles, budget {budget}')
    b.objects = objs
    b.empties = empties
    return {'triangles': total, 'per_material': tris, 'bin': size_bin}


# ---- previews ----------------------------------------------------------------------------------
def _engine():
    eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    return 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in eng else 'BLENDER_EEVEE_NEXT'


def preview_setup(ground=True, sky=(0.62, 0.68, 0.75)):
    scn = bpy.context.scene
    scn.render.engine = _engine()
    try:
        scn.view_settings.view_transform = 'AgX'
    except Exception:  # noqa: BLE001
        pass
    w = bpy.data.worlds.new('w')
    scn.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (*sky, 1)
    bg.inputs[1].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.2
    sun.angle = math.radians(2)
    so = bpy.data.objects.new('sun', sun)
    scn.collection.objects.link(so)
    so.rotation_euler = (math.radians(48), 0, math.radians(-35))
    if ground:
        me = bpy.data.meshes.new('ground')
        s = 60
        me.from_pydata([(-s, -s, -0.02), (s, -s, -0.02), (s, s, -0.02), (-s, s, -0.02)], [], [(0, 1, 2, 3)])
        g = bpy.data.objects.new('ground', me)
        scn.collection.objects.link(g)
        gm = bpy.data.materials.new('ground')
        nt, bsdf = _nodes(gm)
        bsdf.inputs['Base Color'].default_value = (0.16, 0.15, 0.11, 1)
        bsdf.inputs['Roughness'].default_value = 1.0
        g.data.materials.append(gm)
    cd = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cd)
    scn.collection.objects.link(cam)
    scn.camera = cam
    return cam, so


def shot(cam, path, loc, target, lens=35, ortho=None, clip=None, res=(1200, 900), sun=None, sun_shadow=True):
    scn = bpy.context.scene
    cam.data.type = 'ORTHO' if ortho else 'PERSP'
    if ortho:
        cam.data.ortho_scale = ortho
    cam.data.lens = lens
    cam.data.clip_start = clip if clip else 0.05
    cam.data.clip_end = 500
    cam.location = loc
    dvec = Vector(target) - Vector(loc)
    cam.rotation_euler = dvec.to_track_quat('-Z', 'Y').to_euler()
    if sun is not None:
        sun.data.use_shadow = sun_shadow
    scn.render.resolution_x, scn.render.resolution_y = res
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)


def collider_meshes(b, alpha=0.35):
    """Visual boxes for every collider (for preview renders only)."""
    cols = {'brick': (0.9, 0.3, 0.2), 'wood': (0.9, 0.75, 0.2), 'glass': (0.2, 0.7, 1.0), 'concrete': (0.6, 0.6, 0.6),
            'steel': (0.4, 0.4, 0.9), 'earth': (0.5, 0.35, 0.2)}
    mats = {}
    objs = []
    for (surf, c, h, yaw) in b.colliders:
        if surf not in mats:
            m = bpy.data.materials.new('colvis_' + surf)
            nt, bsdf = _nodes(m)
            bsdf.inputs['Base Color'].default_value = (*cols.get(surf, (1, 0, 1)), 1)
            bsdf.inputs['Alpha'].default_value = alpha
            try:
                m.surface_render_method = 'BLENDED'
            except Exception:  # noqa: BLE001
                pass
            mats[surf] = m
        bmm = bmesh.new()
        bmesh.ops.create_cube(bmm, size=2.0)
        me = bpy.data.meshes.new('colvis')
        bmm.to_mesh(me)
        bmm.free()
        o = bpy.data.objects.new('colvis', me)
        o.location = c
        o.scale = h
        o.rotation_euler = (0, 0, yaw)
        o.data.materials.append(mats[surf])
        bpy.context.scene.collection.objects.link(o)
        objs.append(o)
    return objs


def previews(b, outdir, size=None, interiors=(), levels=(0.0,), only=None):
    """Standard preview set: four 3/4 views, four elevations, sections through the building (the camera
    clipping removes the near part, shadows off), a plan per storey, interior views [(name, loc, target)],
    and the colliders. size = (w, d, h). only: set of names to render."""
    os.makedirs(outdir, exist_ok=True)
    cam, sun = preview_setup()
    w, d, h = size
    out = []

    def S(name, *a, **k):
        if only and name not in only:
            return
        p = os.path.join(outdir, name + '.png')
        shot(cam, p, *a, sun=sun, **k)
        out.append(p)

    zc = h * 0.45
    S('34_front_left', (-w * 1.1, -d * 1.6 - 6, h * 0.55 + 2), (0, 0, zc), lens=30)
    S('34_front_right', (w * 1.2, -d * 1.5 - 6, h * 0.5 + 1.5), (0, 0, zc), lens=30)
    S('34_back_right', (w * 1.2, d * 1.6 + 6, h * 0.6 + 2), (0, 0, zc), lens=30)
    S('34_back_left', (-w * 1.3, d * 1.4 + 6, h * 0.5 + 1), (0, 0, zc), lens=30)
    fit = lambda a: max(a * 1.12, h * 1.12 * 4 / 3)  # noqa: E731
    S('elev_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit(w))
    S('elev_back', (0, 40, h / 2), (0, 0, h / 2), ortho=fit(w))
    S('elev_left', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit(d))
    S('elev_right', (40, 0, h / 2), (0, 0, h / 2), ortho=fit(d))
    S('closeup_entrance', (-w * 0.15, -d / 2 - 5.5, 1.9), (-w * 0.1, -d / 2, 1.7), lens=28)
    # sections (front part cut away) and plans (upper part cut away)
    S('section_front', (0, -40, h / 2), (0, 0, h / 2), ortho=fit(w), clip=40 - d / 2 + 1.4, sun_shadow=False)
    S('section_side', (-40, 0, h / 2), (0, 0, h / 2), ortho=fit(d), clip=40 - w / 2 + 0.75, sun_shadow=False)
    for i, z in enumerate(levels):
        S(f'plan_{i}', (0, -0.001, 40), (0, 0, 0), ortho=max(w, d) * 1.15, clip=40 - z - 1.9, sun_shadow=False, res=(1000, 1000))
    for (name, loc, target) in interiors:
        S('int_' + name, loc, target, lens=16, sun_shadow=True)
    S('closeup_eaves', (w * 0.42, -d / 2 - 2.2, h * 0.62), (w * 0.3, -d / 2, h * 0.55), lens=24)
    S('closeup_window', (-w * 0.05, -d / 2 - 3.0, h * 0.43), (-w * 0.1, -d / 2, h * 0.42), lens=35)
    S('closeup_roof', (-w * 0.3, -d / 2 - 3.5, h * 1.05), (0, 0, h * 0.85), lens=30)
    if not only or 'colliders' in only:
        cm = collider_meshes(b)
        hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(b.id + '_')]
        for o in hide:
            o.hide_render = True
        S('colliders', (-w * 1.1, -d * 1.6 - 6, h * 0.55 + 2), (0, 0, zc), lens=30)
        S('colliders_back', (w * 1.2, d * 1.6 + 6, h * 0.6 + 2), (0, 0, zc), lens=30)
        for o in hide:
            o.hide_render = False
        for o in cm:
            bpy.data.objects.remove(o)
    return out


# ================================================================================================
# CLI
# ================================================================================================
def _swatches(path):
    """Renders every library material on a 2 x 2 m plane (real scale) under a low sun."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sys.path.insert(0, HERE)
    import preview_lib as P
    cam = P.setup(bg=(0.35, 0.37, 0.4))
    names = list(MATERIALS) + [GLASS]
    cols = 6
    for i, name in enumerate(names):
        cx, cy = (i % cols) * 2.4, -(i // cols) * 2.7
        me = bpy.data.meshes.new(name)
        p = period(name)
        verts = [(cx - 1, cy - 1, 0), (cx + 1, cy - 1, 0), (cx + 1, cy + 1, 0), (cx - 1, cy + 1, 0)]
        me.from_pydata(verts, [], [(0, 1, 2, 3)])
        uvl = me.uv_layers.new(name='UVMap')
        for li, lp in enumerate(me.loops):
            x, y, _ = verts[lp.vertex_index]
            uvl.data[li].uv = ((x - cx) / p, (y - cy) / p)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.data.materials.append(get_material(name))
        cu = bpy.data.curves.new(name + '_t', 'FONT')
        cu.body = name.replace('bld_', '')
        cu.size = 0.22
        t = bpy.data.objects.new(name + '_t', cu)
        bpy.context.scene.collection.objects.link(t)
        t.location = (cx - 1, cy - 1.3, 0)
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.name == 'key':
            o.rotation_euler = (math.radians(62), 0, math.radians(25))
    rows = (len(names) + cols - 1) // cols
    w = cols * 2.4
    h = rows * 2.7
    P.shot(cam, path, ((cols - 1) * 1.2, -(rows - 1) * 1.35, 30), ((cols - 1) * 1.2, -(rows - 1) * 1.35, 0), ortho=max(w, h * 1.4) + 0.5,
           res=(1600, int(1600 * h / w) + 40))


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if argv and argv[0] == 'textures':
        force = '--force' in argv
        names = [a for a in argv[1:] if not a.startswith('--')] or list(MATERIALS)
        for nm in names:
            generate_texture(nm, force=force)
    elif argv and argv[0] == 'swatches':
        _swatches(argv[1])
