"""Polish cavalry horse of 1939 -> public/models/animals/horse_pl.glb (+ horse_pl_lod1.glb).

Build:   blender -b --factory-startup --python tools/blender/horse.py
Check:   blender -b --factory-startup --python tools/blender/horse.py -- check <preview_dir>
         (re-imports the glb, prints bones / clips / empties / triangles and renders previews)

A sturdy warmblood troop horse (about 1.60 m at the withers, ~500 kg) under the Polish cavalry saddle
(wz. 25 / wz. 36 pattern): folded blanket, saddle with pommel arch and cantle, flaps, girth, breast collar,
stirrups on leathers, front and rear saddlebags, greatcoat roll behind the cantle, carbine scabbard (right),
sabre wz. 34 on the saddle (left), bridle with cavesson, browband, throatlatch, bit and reins.

The body is one organic surface: a signed distance field (ellipsoids and tapered capsules for the barrel,
chest, shoulder and hindquarter muscle masses, neck, crest, head and legs, joined with smooth unions) is
polygonised with OpenVDB and decimated. Skin weights come from the same primitives (each knows the bones it
belongs to). Tack is fitted to the body by ray casts and takes its weights from the nearest body skin.

Frame (glTF): +Y up, horse faces -Z, metres, origin on the ground between the hooves. In Blender the horse
faces +Y. Clips (in place, looping): idle, walk 1.7 m/s, trot 4 m/s, canter 7 m/s (left lead), gallop 12 m/s
(transverse, left lead); death (falls on its left side, ends still). Coat colour: material `coat` (the game
tints it per horse) times a vertex-colour mask (black points on the lower legs, darker muzzle).
"""
import bpy
import bmesh
import json
import math
import os
import sys

import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import wlib as W  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(REPO, 'public', 'models', 'animals')
OUT = os.path.join(OUT_DIR, 'horse_pl.glb')
OUT_LOD1 = os.path.join(OUT_DIR, 'horse_pl_lod1.glb')
FPS = 30
VOX = 0.01
BODY_TRIS = 12500
OFF_Y = 0.04  # design frame -> model frame: the midpoint of the fore and hind hooves goes to y = 0
rad = math.radians


# ================================================================================================
# Skeleton (design frame, Blender: +Y forward, +Z up, right = +X; left = -X)
# ================================================================================================
def _bones():
    b = [
        ('root', (0, 0, 0), (0, 0.3, 0), None),
        ('spine_01', (0, -0.55, 1.30), (0, -0.05, 1.36), 'root'),
        ('spine_02', (0, -0.05, 1.36), (0, 0.36, 1.42), 'spine_01'),
        ('spine_03', (0, 0.36, 1.42), (0, 0.62, 1.36), 'spine_02'),
        ('neck_01', (0, 0.62, 1.36), (0, 0.84, 1.62), 'spine_03'),
        ('neck_02', (0, 0.84, 1.62), (0, 1.00, 1.86), 'neck_01'),
        ('head', (0, 1.00, 1.86), (0, 1.34, 1.44), 'neck_02'),
        ('tail_01', (0, -0.87, 1.42), (0, -0.97, 1.27), 'spine_01'),
        ('tail_02', (0, -0.97, 1.27), (0, -1.02, 1.02), 'tail_01'),
        ('tail_03', (0, -1.02, 1.02), (0, -1.03, 0.70), 'tail_02'),
    ]
    for s, side in ((-1, 'L'), (1, 'R')):
        x = 0.15 * s
        f = f'leg_F{side}_'
        b += [
            (f + 'upper', (x, 0.42, 1.38), (x, 0.52, 0.93), 'spine_03'),
            (f + 'lower', (x, 0.52, 0.93), (x, 0.56, 0.50), f + 'upper'),
            (f + 'cannon', (x, 0.56, 0.50), (x, 0.57, 0.20), f + 'lower'),
            (f + 'hoof', (x, 0.57, 0.20), (x, 0.645, 0.0), f + 'cannon'),
        ]
        x = 0.17 * s
        h = f'leg_H{side}_'
        b += [
            (h + 'upper', (x, -0.48, 1.22), (x, -0.30, 0.90), 'spine_01'),
            (h + 'lower', (x, -0.30, 0.90), (x, -0.68, 0.56), h + 'upper'),
            (h + 'cannon', (x, -0.68, 0.56), (x, -0.635, 0.20), h + 'lower'),
            (h + 'hoof', (x, -0.635, 0.20), (x, -0.565, 0.0), h + 'cannon'),
        ]
    return b


BONES = _bones()
BONE_NAMES = [b[0] for b in BONES]
BIDX = {n: i for i, n in enumerate(BONE_NAMES)}
SEG = {n: (np.array(h, dtype=np.float64), np.array(t, dtype=np.float64)) for n, h, t, _ in BONES}
LEGS = ['FL', 'FR', 'HL', 'HR']

# head frame: poll -> muzzle along the head bone; n points to the jaw / throat side
_H0 = Vector((0, 1.00, 1.86))
_HA = (Vector((0, 1.34, 1.44)) - _H0).normalized()
_HN = Vector((0, -abs(_HA.z), -abs(_HA.y)))  # toward the throat (back and down)


def hp(u, v, x=0.0):
    p = _H0 + _HA * u + _HN * v
    return (p.x + x, p.y, p.z)


# ================================================================================================
# Signed distance field of the body
# ================================================================================================
def _c(a):
    return np.asarray(a, dtype=np.float32).reshape(3, 1)


def sd_ell(P, c, r):
    c, r = _c(c), _c(r)
    q = (P - c) / r
    k0 = np.sqrt((q * q).sum(0))
    k1 = np.sqrt(((q / r) ** 2).sum(0))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def sd_cone(P, a, b, r1, r2, s=(1, 1, 1)):
    s = _c(s)
    a, b = _c(a) / s, _c(b) / s
    Q = P / s
    ba, pa = b - a, Q - a
    h = np.clip((pa * ba).sum(0) / float((ba * ba).sum()), 0.0, 1.0)
    d = np.sqrt(((pa - ba * h) ** 2).sum(0)) - (r1 + (r2 - r1) * h)
    return d * float(s.min())


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - h) + a * h - k * h * (1 - h)


class Prim:
    def __init__(self, group, fn, bones, sig=0.1):
        self.group, self.fn, self.bones, self.sig = group, fn, bones, sig

    def sdf(self, P):
        return self.fn(P)


PRIMS = []
TORSO = ['spine_01', 'spine_02', 'spine_03']
NECK = ['spine_03', 'neck_01', 'neck_02', 'head']


def E(group, c, r, bones, sig=0.1):
    PRIMS.append(Prim(group, lambda P, c=c, r=r: sd_ell(P, c, r), bones, sig))


def C(group, a, b, r1, r2, bones, sig=0.1, s=(1, 1, 1)):
    PRIMS.append(Prim(group, lambda P, a=a, b=b, r1=r1, r2=r2, s=s: sd_cone(P, a, b, r1, r2, s), bones, sig))


def define_body():
    # trunk -----------------------------------------------------------------------------------
    E('body', (0, -0.05, 1.17), (0.30, 0.60, 0.34), TORSO, 0.15)           # barrel
    E('body', (0, 0.30, 1.19), (0.27, 0.34, 0.33), TORSO, 0.15)            # ribcage at the girth
    E('body', (0, 0.60, 1.14), (0.21, 0.19, 0.26), TORSO, 0.15)            # breast
    C('body', (0, 0.05, 1.41), (0, 0.36, 1.51), 0.10, 0.09, TORSO, 0.15)   # back to withers
    C('body', (0, -0.45, 1.41), (0, 0.05, 1.40), 0.12, 0.11, TORSO, 0.15)  # loins
    E('body', (0, -0.55, 1.28), (0.27, 0.36, 0.30), TORSO, 0.15)           # hindquarters
    C('body', (0, -0.72, 1.44), (0, -0.35, 1.46), 0.09, 0.11, TORSO, 0.15)  # croup
    for s, sd in ((-1, 'L'), (1, 'R')):
        F, H = f'leg_F{sd}_', f'leg_H{sd}_'
        E('body', (0.21 * s, -0.37, 1.41), (0.07, 0.08, 0.06), TORSO, 0.15)  # point of hip
        # shoulder (scapula + muscles) and the arm (triceps mass behind it)
        C('body', (0.11 * s, 0.30, 1.46), (0.16 * s, 0.66, 1.10), 0.07, 0.11, ['spine_03', F + 'upper'], 0.12)
        C('body', (0.15 * s, 0.60, 1.06), (0.16 * s, 0.52, 0.89), 0.10, 0.075, [F + 'upper', F + 'lower'], 0.08)
        # thigh, stifle, hamstrings (second thigh)
        E('body', (0.17 * s, -0.56, 1.10), (0.11, 0.27, 0.30), ['spine_01', H + 'upper'], 0.12)
        E('body', (0.20 * s, -0.31, 0.93), (0.085, 0.10, 0.10), [H + 'upper', H + 'lower'], 0.08)
        C('body', (0.18 * s, -0.42, 1.05), (0.18 * s, -0.50, 0.80), 0.12, 0.085, [H + 'upper', H + 'lower'], 0.08)
        C('body', (0.17 * s, -0.62, 1.02), (0.17 * s, -0.68, 0.66), 0.10, 0.06, [H + 'upper', H + 'lower'], 0.08)
        C('body', (0.12 * s, -0.86, 1.16), (0.16 * s, -0.72, 0.68), 0.09, 0.05, ['spine_01', H + 'upper', H + 'lower'], 0.1)
    # neck --------------------------------------------------------------------------------------
    C('neck', (0, 0.55, 1.30), (0, 0.80, 1.60), 0.25, 0.16, NECK, 0.1, (0.72, 1, 1))
    C('neck', (0, 0.80, 1.60), (0, 0.97, 1.82), 0.16, 0.11, NECK, 0.1, (0.72, 1, 1))
    C('neck', (0, 0.40, 1.53), (0, 0.92, 1.92), 0.07, 0.055, NECK, 0.1, (0.9, 1, 1))    # crest
    C('neck', (0, 0.70, 1.18), (0, 1.02, 1.70), 0.11, 0.075, NECK, 0.1, (0.8, 1, 1))    # throat
    # head ---------------------------------------------------------------------------------------
    HB = ['neck_02', 'head']
    C('head', hp(0.04, 0.0), hp(0.22, -0.01), 0.102, 0.082, HB, 0.06, (0.95, 1, 1))      # cranium
    C('head', hp(0.22, -0.01), hp(0.44, 0.0), 0.082, 0.068, ['head'], 0.1, (0.85, 1, 1))  # nasal bone
    C('head', hp(0.08, 0.11), hp(0.27, 0.065), 0.12, 0.075, HB, 0.06, (0.8, 1, 1))         # jaw (ganache)
    C('head', hp(0.42, 0.02), hp(0.53, 0.03), 0.072, 0.077, ['head'], 0.1, (0.9, 1, 1))   # muzzle
    E('head', hp(0.50, 0.09), (0.04, 0.045, 0.045), ['head'])                              # chin
    for s in (-1, 1):
        E('head', hp(0.52, -0.03, 0.045 * s), (0.03, 0.03, 0.03), ['head'])                # nostrils
        E('head', hp(0.17, -0.01, 0.083 * s), (0.032, 0.035, 0.035), ['head'])            # eye socket
    # legs ----------------------------------------------------------------------------------------
    for s, sd in ((-1, 'L'), (1, 'R')):
        F = f'leg_F{sd}_'
        g = 'leg_F' + sd
        x = 0.15 * s
        C(g, (0.155 * s, 0.53, 0.95), (x, 0.56, 0.53), 0.085, 0.052, [F + 'upper', F + 'lower', F + 'cannon'], 0.05, (1, 1.15, 1))
        E(g, (x, 0.565, 0.50), (0.052, 0.062, 0.06), [F + 'lower', F + 'cannon'], 0.04)      # knee
        C(g, (x, 0.565, 0.47), (x, 0.57, 0.23), 0.042, 0.04, [F + 'lower', F + 'cannon', F + 'hoof'], 0.04, (1, 1.25, 1))
        E(g, (x, 0.567, 0.20), (0.048, 0.062, 0.052), [F + 'cannon', F + 'hoof'], 0.04)     # fetlock
        C(g, (x, 0.575, 0.19), (x, 0.625, 0.095), 0.04, 0.048, [F + 'hoof'], 0.04)            # pastern
        H = f'leg_H{sd}_'
        g = 'leg_H' + sd
        x = 0.17 * s
        C(g, (0.19 * s, -0.33, 0.90), (x, -0.66, 0.58), 0.085, 0.055, [H + 'upper', H + 'lower', H + 'cannon'], 0.05, (1, 1.2, 1))
        E(g, (x, -0.675, 0.55), (0.052, 0.075, 0.07), [H + 'lower', H + 'cannon'], 0.04)     # hock
        E(g, (x, -0.735, 0.585), (0.035, 0.04, 0.045), [H + 'lower', H + 'cannon'], 0.04)    # point of hock
        C(g, (x, -0.67, 0.50), (x, -0.635, 0.23), 0.044, 0.041, [H + 'lower', H + 'cannon', H + 'hoof'], 0.04, (1, 1.25, 1))
        E(g, (x, -0.632, 0.20), (0.048, 0.062, 0.052), [H + 'cannon', H + 'hoof'], 0.04)
        C(g, (x, -0.625, 0.19), (x, -0.58, 0.095), 0.04, 0.048, [H + 'hoof'], 0.04)
    # dock of the tail
    C('tail', (0, -0.84, 1.43), (0, -0.98, 1.24), 0.055, 0.04, ['spine_01', 'tail_01', 'tail_02'], 0.06)


GROUP_K = {'body': 0.07, 'neck': 0.06, 'head': 0.035, 'tail': 0.03}
LEG_K = 0.025
JOIN = [('neck', 0.08), ('head', 0.05), ('leg_FL', 0.05), ('leg_FR', 0.05), ('leg_HL', 0.06), ('leg_HR', 0.06),
        ('tail', 0.04)]


def body_sdf(P):
    groups = {}
    for p in PRIMS:
        d = p.sdf(P)
        k = GROUP_K.get(p.group, LEG_K)
        groups[p.group] = d if p.group not in groups else smin(groups[p.group], d, k)
    out = groups['body']
    for g, k in JOIN:
        out = smin(out, groups[g], k)
    return out


def mesh_body():
    x0, x1, y0, y1, z0, z1 = -0.40, 0.40, -1.08, 1.50, 0.02, 2.08
    xs = np.arange(x0, x1 + VOX, VOX, dtype=np.float32)
    ys = np.arange(y0, y1 + VOX, VOX, dtype=np.float32)
    zs = np.arange(z0, z1 + VOX, VOX, dtype=np.float32)
    d = np.empty((len(xs), len(ys), len(zs)), dtype=np.float32)
    YY, ZZ = np.meshgrid(ys, zs, indexing='ij')
    for i, x in enumerate(xs):
        P = np.stack([np.full(YY.size, x, dtype=np.float32), YY.ravel(), ZZ.ravel()])
        d[i] = body_sdf(P).reshape(YY.shape)
    import openvdb as vdb
    G = vdb.FloatGrid(1.0)
    G.copyFromArray(np.ascontiguousarray(d))
    G.transform = vdb.createLinearTransform(VOX)
    pts, tris, quads = G.convertToPolygons(0.0, 0.0)
    pts = pts + np.array([x0, y0, z0], dtype=np.float32)
    me = bpy.data.meshes.new('horse')
    me.from_pydata(pts.tolist(), [], tris.tolist() + quads.tolist())
    me.validate()
    ob = W.new_obj('horse', me)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ntri = sum(len(p.vertices) - 2 for p in me.polygons)
    print('VOXEL MESH', len(me.vertices), 'verts', ntri, 'tris')
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = BODY_TRIS / ntri
    W.apply_mods(ob)
    W.shade_smooth(ob, 180)
    return ob


# ================================================================================================
# Skin weights
# ================================================================================================
def seg_dist(P, bone):
    a, b = SEG[bone]
    a = a.reshape(3, 1)
    b = b.reshape(3, 1)
    ba = b - a
    h = np.clip(((P - a) * ba).sum(0) / float((ba * ba).sum()), 0, 1)
    return np.sqrt(((P - a - ba * h) ** 2).sum(0))


def softmax_bones(P, bones, sig):
    ds = np.stack([seg_dist(P, b) for b in bones])
    lw = -(ds ** 2) / (2 * sig * sig)
    lw -= lw.max(0)
    w = np.exp(lw)
    return w / w.sum(0)


def body_weights(ob):
    V = np.array([v.co[:] for v in ob.data.vertices], dtype=np.float64)
    P = V.T
    D = np.stack([p.sdf(P.astype(np.float32)).astype(np.float64) for p in PRIMS])
    infl = np.exp(-(D - D.min(0)) / 0.02)
    Wt = np.zeros((len(V), len(BONE_NAMES)))
    for i, p in enumerate(PRIMS):
        w = softmax_bones(P, p.bones, p.sig)
        for j, b in enumerate(p.bones):
            Wt[:, BIDX[b]] += infl[i] * w[j]
    Wt /= Wt.sum(1, keepdims=True)
    # smooth over the surface
    nb = [[] for _ in range(len(V))]
    for e in ob.data.edges:
        a, b = e.vertices
        nb[a].append(b)
        nb[b].append(a)
    for _ in range(3):
        avg = np.array([Wt[n].mean(0) if n else Wt[i] for i, n in enumerate(nb)])
        Wt = 0.5 * Wt + 0.5 * avg
    return prune(Wt)


def prune(Wt, k=4):
    Wt = Wt.copy()
    if Wt.shape[1] > k:
        idx = np.argsort(-Wt, axis=1)[:, k:]
        np.put_along_axis(Wt, idx, 0.0, axis=1)
    Wt[Wt < 0.01] = 0
    s = Wt.sum(1, keepdims=True)
    s[s == 0] = 1
    return Wt / s


def write_groups(ob, Wt):
    for n in BONE_NAMES:
        if n not in ob.vertex_groups:
            ob.vertex_groups.new(name=n)
    for j, n in enumerate(BONE_NAMES):
        vg = ob.vertex_groups[n]
        nz = np.nonzero(Wt[:, j])[0]
        for i in nz:
            vg.add([int(i)], float(Wt[i, j]), 'REPLACE')


class Skin:
    """Body skin weights, for fitting tack and hair to the body."""

    def __init__(self, ob, Wt):
        me = ob.data
        self.V = np.array([v.co[:] for v in me.vertices])
        self.polys = [tuple(p.vertices) for p in me.polygons]
        self.W = Wt
        self.bvh = BVHTree.FromPolygons([Vector(v) for v in self.V], self.polys)

    def at(self, co):
        loc, _n, idx, _d = self.bvh.find_nearest(Vector(co))
        vs = self.polys[idx]
        d = np.array([np.linalg.norm(self.V[v] - np.array(loc)) for v in vs]) + 1e-4
        w = (1 / d)
        w /= w.sum()
        return (self.W[list(vs)] * w[:, None]).sum(0)

    def surf(self, center, d, inside=False):
        d = Vector(d).normalized()
        if inside:
            loc, n, _i, _dist = self.bvh.ray_cast(Vector(center), d)
        else:
            loc, n, _i, _dist = self.bvh.ray_cast(Vector(center) + d * 3.0, -d)
        return loc, n


def weights_transfer(ob, skin):
    Wt = np.array([skin.at(v.co) for v in ob.data.vertices])
    write_groups(ob, prune(Wt))


def weights_rigid(ob, wvec):
    write_groups(ob, np.tile(prune(np.asarray(wvec)[None, :]), (len(ob.data.vertices), 1)))


def weights_bone(ob, bone):
    w = np.zeros(len(BONE_NAMES))
    w[BIDX[bone]] = 1
    weights_rigid(ob, w)


def weights_chain(ob, bones, sig):
    P = np.array([v.co[:] for v in ob.data.vertices]).T
    w = softmax_bones(P, bones, sig)
    Wt = np.zeros((P.shape[1], len(BONE_NAMES)))
    for j, b in enumerate(bones):
        Wt[:, BIDX[b]] = w[j]
    write_groups(ob, prune(Wt))


# ================================================================================================
# Mesh helpers
# ================================================================================================
def mesh_from(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    return W.new_obj(name, me)


def tube(name, pts, radii, ring=8, up=(0, 0, 1), cap0=True, cap1=True, wobble=0.0, lobes=0):
    """Tube through points; radii are r or (r_side, r_up) per point."""
    pts = [Vector(p) for p in pts]
    verts, faces = [], []
    upv = Vector(up)
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(upv)
        if side.length < 1e-4:
            side = t.cross(Vector((0, 1, 0)))
        side.normalize()
        nrm = side.cross(t).normalized()
        r = radii[i]
        rs, ru = (r, r) if not isinstance(r, (tuple, list)) else r
        for k in range(ring):
            a = 2 * math.pi * k / ring
            f = 1 + wobble * math.sin(lobes * a + 1.7 * i) if lobes else 1
            verts.append(p + side * (rs * f * math.cos(a)) + nrm * (ru * f * math.sin(a)))
    n = len(pts)
    for i in range(n - 1):
        for k in range(ring):
            j = (k + 1) % ring
            faces.append((i * ring + k, i * ring + j, (i + 1) * ring + j, (i + 1) * ring + k))
    if cap0:
        faces.append(tuple(reversed(range(ring))))
    if cap1:
        faces.append(tuple((n - 1) * ring + k for k in range(ring)))
    ob = mesh_from(name, verts, faces)
    fix_normals(ob)
    for p in ob.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return ob


def fix_normals(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()


def strip(name, pts, nrms, width, thick, closed=False, wdir=None):
    """Flat strap through points lying on a surface (normals nrms)."""
    verts, faces = [], []
    n = len(pts)
    for i in range(n):
        t = (pts[(i + 1) % n if closed else min(i + 1, n - 1)] - pts[(i - 1) % n if closed else max(i - 1, 0)]).normalized()
        w = (wdir if wdir is not None else t.cross(nrms[i])).normalized() * (width / 2)
        p, q = pts[i], nrms[i] * thick
        verts += [p - w, p + w, p + w + q, p - w + q]
    segs = n if closed else n - 1
    for i in range(segs):
        a, b = i * 4, ((i + 1) % n) * 4
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append((a + k, a + k2, b + k2, b + k))
    if not closed:
        faces.append((3, 2, 1, 0))
        m = (n - 1) * 4
        faces.append((m, m + 1, m + 2, m + 3))
    ob = mesh_from(name, verts, faces)
    fix_normals(ob)
    return ob


def sheet(name, grid, thick, outward):
    """Grid of points (rows x cols) -> solidified sheet; `outward` is a point inside the body."""
    rows, cols = len(grid), len(grid[0])
    verts = [p for row in grid for p in row]
    faces = [(r * cols + c, r * cols + c + 1, (r + 1) * cols + c + 1, (r + 1) * cols + c)
             for r in range(rows - 1) for c in range(cols - 1)]
    ob = mesh_from(name, verts, faces)
    me = ob.data
    p0 = me.polygons[len(me.polygons) // 2]
    if (p0.center - Vector(outward)).dot(p0.normal) < 0:
        for p in me.polygons:
            p.flip()
    m = ob.modifiers.new('sol', 'SOLIDIFY')
    m.thickness = thick
    m.offset = 1.0
    W.apply_mods(ob)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def box_at(name, center, size, xaxis, yhint=(0, 1, 0), bevel=0.012):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = W.new_obj(name, me)
    x = Vector(xaxis).normalized()
    y = (Vector(yhint) - x * x.dot(Vector(yhint))).normalized()
    z = x.cross(y)
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = Vector(center)
    ob.data.transform(M)
    return ob


def apply_all(ob):
    W.apply_mods(ob)
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


# ================================================================================================
# Materials
# ================================================================================================
def srgb(h):
    c = [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def materials():
    M = {}
    coat = bpy.data.materials.new('coat')
    coat.use_nodes = True
    nt = coat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    ca = nt.nodes.new('ShaderNodeVertexColor')
    ca.layer_name = 'Col'
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    nt.links.new(ca.outputs['Color'], mix.inputs[6])
    mix.inputs[7].default_value = (*srgb(0x6b4226), 1)
    nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.55
    M['coat'] = coat
    M['mane'] = W.plain_material('mane_hair', srgb(0x161210), rough=0.6)
    M['hoof'] = W.plain_material('hoof_horn', srgb(0x2a2420), rough=0.55)
    M['eye'] = W.plain_material('eye', srgb(0x0c0806), rough=0.08)
    M['leather'] = W.plain_material('leather', srgb(0x4a2e1a), rough=0.55)
    M['leather_dark'] = W.plain_material('leather_dark', srgb(0x2a1a10), rough=0.5)
    M['steel'] = W.plain_material('steel', srgb(0x8a8c8e), rough=0.35, metal=0.9)
    M['blanket'] = W.plain_material('blanket_wool', srgb(0x55514a), rough=0.95)
    M['roll'] = W.plain_material('roll_wool', srgb(0x5a5640), rough=0.95)
    M['girth'] = W.plain_material('girth_web', srgb(0x8a7a5c), rough=0.9)
    M['wood'] = W.plain_material('wood', srgb(0x6a4424), rough=0.5)
    M['scabbard'] = W.plain_material('scabbard_steel', srgb(0x3a3d36), rough=0.45, metal=0.6)
    return M


def coat_mask(ob):
    """Vertex-colour mask multiplied with the coat colour: black points on the legs, dark muzzle."""
    me = ob.data
    attr = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        x, y, z = v.co
        m = 1.0
        front = y > 0
        lo, hi = (0.50, 0.66) if front else (0.52, 0.72)
        if z < hi and abs(x) > 0.06:
            t = min(1.0, max(0.0, (hi - z) / (hi - lo)))
            m = 1 - 0.8 * t * t * (3 - 2 * t)
        # muzzle and around the nostrils
        rel = Vector((x, y, z)) - _H0
        u = rel.dot(_HA)
        if u > 0.36 and z > 1.2:
            t = min(1.0, (u - 0.36) / 0.12)
            m = min(m, 1 - 0.55 * t)
        # slightly lighter belly and flank, slightly darker top line
        if 0.7 < z < 1.0 and -0.5 < y < 0.45 and m > 0.9:
            m = min(1.0, m * 1.06)
        if z > 1.45 and -0.9 < y < 0.5:
            m *= 0.9
        g = max(0.0, min(1.0, m))
        attr.data[i].color = (g, g, g, 1.0)
    whiten_noncoat(ob)


def whiten_noncoat(ob):
    me = ob.data
    attr = me.color_attributes['Col']
    for p in me.polygons:
        mat = me.materials[p.material_index]
        if mat is None or mat.name != 'coat':
            for v in p.vertices:
                attr.data[v].color = (1, 1, 1, 1)


# ================================================================================================
# Hair, ears, eyes, hooves
# ================================================================================================
def build_head_parts(skin, M):
    parts = []
    for s in (-1, 1):
        d = Vector((0.42 * s, 0.22, 1.0)).normalized()
        base, _n = skin.surf(Vector(hp(0.04, -0.02)), d)
        base = base - d * 0.012
        tip_dir = (d + Vector((0, 0.15, 0.1))).normalized()
        pts = [base + tip_dir * (0.155 * f) for f in (0, 0.3, 0.6, 0.85, 1.0)]
        radii = [(0.038, 0.026), (0.040, 0.026), (0.032, 0.02), (0.018, 0.011), (0.003, 0.002)]
        ear = tube(f'ear_{s}', pts, radii, ring=8, up=(s, 0, 0))
        W.assign(ear, M['coat'])
        parts.append(ear)
        # eye
        p, n = skin.surf(Vector(hp(0.17, -0.015)), (s, 0.15, 0.1))
        eye = W.sphere(f'eye_{s}', 0.019, p - n * 0.011, segs=10)
        apply_all(eye)
        W.assign(eye, M['eye'])
        parts.append(eye)
    return parts


def build_hooves(M):
    out = []
    for leg in LEGS:
        side = -1 if leg[1] == 'L' else 1
        x = (0.15 if leg[0] == 'F' else 0.17) * side
        top_y, bot_y = (0.625, 0.652) if leg[0] == 'F' else (-0.58, -0.555)
        pts = [(x, bot_y, 0.0), (x, (bot_y * 2 + top_y) / 3, 0.035), (x, top_y + 0.004, 0.075), (x, top_y, 0.10)]
        radii = [(0.063, 0.074), (0.06, 0.068), (0.055, 0.058), (0.05, 0.052)]
        h = tube(f'hoof_{leg}', pts, radii, ring=12, up=(0, 1, 0))
        W.assign(h, M['hoof'])
        weights_bone(h, f'leg_{leg}_hoof')
        out.append(h)
    return out


def build_mane(skin, M):
    """Mane lying on the right side of the neck, from the poll to the withers, and the forelock."""
    a0, a1 = Vector((0, 0.95, 1.97)), Vector((0, 0.40, 1.63))
    dirc = (a0 - a1).normalized()
    up = Vector((0, -dirc.z, dirc.y))
    if up.z < 0:
        up = -up
    rows = 26
    grid = []
    for r in range(rows):
        f = r / (rows - 1)
        c = a1.lerp(a0, f) - up * 0.14
        hang = 1.0 - 0.35 * f  # shorter toward the poll
        jag = 0.12 * math.sin(r * 2.3) + 0.08 * math.sin(r * 5.1)
        row = []
        for k, a in enumerate((-14, 6, 26, 46, 64, 78)):
            aa = rad(a) if k < 4 else rad(a * hang * (1 + jag))
            d = up * math.cos(aa) + Vector((1, 0, 0)) * math.sin(aa)
            p, n = skin.surf(c, d)
            off = 0.012 + 0.01 * k
            q = p + n * off
            if k >= 4:  # the hair hangs a little away from the neck
                q += Vector((0.012 * (k - 3), 0, -0.01 * (k - 3)))
            row.append(q)
        grid.append(row)
    mane = sheet('mane', grid, 0.012, c)
    W.assign(mane, M['mane'])
    # forelock: from the poll between the ears down the forehead
    fg = []
    for r in range(7):
        u = -0.01 + 0.03 * r
        c = Vector(hp(u, 0.0))
        row = []
        nar = 1.0 - 0.75 * r / 6
        for a in (-20, -10, 0, 10, 20):
            a = a * nar
            d = (-_HN) * math.cos(rad(a)) + Vector((1, 0, 0)) * math.sin(rad(a))
            p, n = skin.surf(c, d)
            row.append(p + n * (0.012 + 0.004 * (2 - abs(a) / 10)))
        fg.append(row)
    fore = sheet('forelock', fg, 0.01, Vector(hp(0.1, 0.05)))
    W.assign(fore, M['mane'])
    return [mane, fore]


def build_tail(M):
    pts = [(0, -0.90, 1.40), (0, -0.975, 1.28), (0, -1.015, 1.10), (0, -1.03, 0.90), (0, -1.035, 0.72),
           (0, -1.03, 0.58), (0, -1.02, 0.52)]
    radii = [(0.05, 0.05), (0.06, 0.065), (0.07, 0.08), (0.085, 0.095), (0.095, 0.1), (0.085, 0.09), (0.03, 0.03)]
    t = tube('tail_hair', pts, radii, ring=12, up=(1, 0, 0), wobble=0.18, lobes=5)
    W.assign(t, M['mane'])
    weights_chain(t, ['spine_01', 'tail_01', 'tail_02', 'tail_03'], 0.08)
    return t


# ================================================================================================
# Tack
# ================================================================================================
def build_tack(skin, M):
    T = []  # (object, 'transfer' | weight vector)

    def back_z(y):
        p, _n = skin.surf((0, y, 1.3), (0, 0, 1))
        return p.z

    # folded blanket under the saddle -------------------------------------------------------------
    ys = [-0.25 + 0.05 * i for i in range(15)]
    grid = []
    for y in ys:
        zc = 1.18
        row = []
        for a in range(-64, 65, 8):
            d = Vector((math.sin(rad(a)), 0, math.cos(rad(a))))
            p, n = skin.surf((0, y, zc), d)
            row.append(p + n * 0.004)
        grid.append(row)
    bl = sheet('blanket', grid, 0.024, (0, 0.1, 1.18))
    W.assign(bl, M['blanket'])
    T.append((bl, 'transfer'))

    # saddle seat (lofted along the back) ------------------------------------------------------------
    prof = [(0.37, 1.745, 0.13), (0.33, 1.71, 0.24), (0.26, 1.655, 0.31), (0.17, 1.632, 0.34), (0.08, 1.628, 0.34),
            (0.0, 1.64, 0.33), (-0.07, 1.665, 0.30), (-0.13, 1.70, 0.26), (-0.165, 1.725, 0.2)]
    secs = []
    for y, top, w in prof:
        bot = back_z(y) + 0.02
        secs.append((y, max(top, bot + 0.05), bot, w))
    seat = W.loft('seat', secs, ring=16, power=2.4)
    seat.rotation_euler = (0, 0, rad(90))
    apply_all(seat)
    # the loft ran along X: after the turn x -> y, y -> -x; nothing else to fix
    W.assign(seat, M['leather'])
    T.append((seat, 'transfer'))
    seat_top = min(s[1] for s in secs)
    seat_y = [s[0] for s in secs if s[1] == seat_top][0]

    # pommel arch and cantle -----------------------------------------------------------------------
    arch = []
    for a in range(-60, 61, 15):
        d = Vector((math.sin(rad(a)), 0, math.cos(rad(a))))
        p, n = skin.surf((0, 0.37, 1.35), d)
        arch.append(p + n * 0.06)
    pom = tube('pommel', arch, [0.024] * len(arch), ring=8, up=(0, 1, 0))
    W.assign(pom, M['leather_dark'])
    T.append((pom, 'transfer'))
    can = []
    for a in range(-55, 56, 11):
        d = Vector((math.sin(rad(a)), 0, math.cos(rad(a))))
        p, n = skin.surf((0, -0.165, 1.36), d)
        can.append(p + n * (0.09 + 0.05 * math.cos(rad(a * 1.6))))
    cant = tube('cantle', can, [(0.02, 0.035)] * len(can), ring=8, up=(0, 1, 0))
    W.assign(cant, M['leather_dark'])
    T.append((cant, 'transfer'))

    # side flaps (skirts) ---------------------------------------------------------------------------
    for s in (-1, 1):
        g = []
        for y in [0.0 + 0.045 * i for i in range(8)]:
            row = []
            for a in range(32, 92, 8):
                d = Vector((s * math.sin(rad(a)), 0, math.cos(rad(a))))
                p, n = skin.surf((0, y, 1.18), d)
                row.append(p + n * 0.032)
            g.append(row)
        fl = sheet(f'flap_{s}', g, 0.007, (0, 0.15, 1.18))
        W.assign(fl, M['leather'])
        T.append((fl, 'transfer'))

    # girth (canvas web) round the barrel behind the elbows ----------------------------------------------
    pts, nrm = [], []
    for a in range(70, 291, 7):
        d = Vector((math.sin(rad(a)), 0, math.cos(rad(a))))
        p, n = skin.surf((0, 0.36, 1.18), d)
        pts.append(p + n * 0.005)
        nrm.append(n)
    gi = strip('girth', pts, nrm, 0.075, 0.009, wdir=Vector((0, 1, 0)))
    W.assign(gi, M['girth'])
    T.append((gi, 'transfer'))

    # breast collar across the chest, up to the saddle ---------------------------------------------------
    pts, nrm = [], []
    for a in range(-80, 81, 8):
        d = Vector((math.sin(rad(a)), math.cos(rad(a)), 0))
        p, n = skin.surf((0, 0.45, 1.20), d)
        pts.append(p + n * 0.006)
        nrm.append(n)
    bc = strip('breast_collar', pts, nrm, 0.045, 0.008, wdir=Vector((0, 0, 1)))
    W.assign(bc, M['leather'])
    T.append((bc, 'transfer'))
    for s in (-1, 1):
        sp, sn = [], []
        end = pts[0] if s < 0 else pts[-1]
        for f in range(6):
            q = end.lerp(Vector((0.17 * s, 0.30, 1.56)), f / 5)
            p, n = skin.surf((0, q.y, q.z), (s, 0, 0.35 * (q.z - 1.2)))
            sp.append(p + n * 0.036)
            sn.append(n)
        st = strip(f'collar_strap_{s}', sp, sn, 0.03, 0.007)
        W.assign(st, M['leather'])
        T.append((st, 'transfer'))

    # stirrup leathers and stirrups -------------------------------------------------------------------------
    saddle_pt = Vector((0, seat_y, seat_top + 0.09))
    tread_z = saddle_pt.z - 0.74
    stirrups = {}
    for s in (-1, 1):
        y = 0.20
        p_hi, n_hi = skin.surf((0, y + 0.02, 1.5), (s, 0, 0.35))
        p_lo, n_lo = skin.surf((0, y, 1.28), (s, 0, -0.1))
        a = p_hi + n_hi * 0.045
        b = p_lo + n_lo * 0.045
        eye = Vector((b.x + 0.012 * s, y, tread_z + 0.155))
        sp = [a, a.lerp(b, 0.5), b, b.lerp(eye, 0.5), eye]
        sn = [n_hi, n_hi.lerp(n_lo, 0.5).normalized(), n_lo, Vector((s, 0, 0)), Vector((s, 0, 0))]
        le = strip(f'stirrup_leather_{s}', sp, sn, 0.028, 0.006)
        W.assign(le, M['leather'])
        T.append((le, 'rigid'))
        cx = eye.x
        arc = [(cx - 0.062, y, tread_z + 0.01), (cx - 0.064, y, tread_z + 0.08), (cx - 0.045, y, tread_z + 0.135),
               (cx, y, tread_z + 0.152), (cx + 0.045, y, tread_z + 0.135), (cx + 0.064, y, tread_z + 0.08),
               (cx + 0.062, y, tread_z + 0.01)]
        bar = tube(f'stirrup_arch_{s}', arc, [(0.008, 0.012)] * len(arc), ring=6, up=(0, 1, 0))
        tr = box_at(f'stirrup_tread_{s}', (cx, y, tread_z - 0.004), (0.135, 0.075, 0.012), (1, 0, 0), bevel=0.003)
        for o in (bar, tr):
            W.assign(o, M['steel'])
            T.append((o, 'rigid'))
        stirrups[s] = Vector((cx, y, tread_z + 0.004))

    # saddlebags: front pair on the shoulders, rear pair behind the cantle ---------------------------------
    for s in (-1, 1):
        for (y, z, size) in ((0.45, 1.47, (0.075, 0.21, 0.22)), (-0.29, 1.40, (0.085, 0.25, 0.24))):
            p, n = skin.surf((0, y, z), (s, 0, 0.15))
            nx = Vector((n.x, 0, 0.25 * n.z)).normalized()
            c = p + nx * (size[0] / 2 + 0.03)
            bag = box_at(f'bag_{s}_{y}', c, size, nx, bevel=0.02)
            W.assign(bag, M['leather'])
            T.append((bag, 'rigid'))
            flap = box_at(f'bagflap_{s}_{y}', c + nx * (size[0] / 2) + Vector((0, 0, size[2] * 0.22)),
                          (0.012, size[1] * 0.96, size[2] * 0.6), nx, bevel=0.004)
            W.assign(flap, M['leather_dark'])
            T.append((flap, 'rigid'))
            strap = box_at(f'bagstrap_{s}_{y}', c + nx * (size[0] / 2 + 0.008) + Vector((0, 0, size[2] * 0.15)),
                           (0.008, 0.025, size[2] * 0.8), nx, bevel=0.002)
            W.assign(strap, M['leather_dark'])
            T.append((strap, 'rigid'))
            buckle = box_at(f'buckle_{s}_{y}', c + nx * (size[0] / 2 + 0.014) + Vector((0, 0, -size[2] * 0.08)),
                            (0.006, 0.03, 0.03), nx, bevel=0.002)
            W.assign(buckle, M['steel'])
            T.append((buckle, 'rigid'))

    # greatcoat roll behind the cantle (horseshoe over the rear bags) -----------------------------------------
    rp = []
    for a in range(-76, 77, 12):
        d = Vector((math.sin(rad(a)), 0, math.cos(rad(a))))
        p, n = skin.surf((0, -0.245, 1.25), d)
        rp.append(p + n * (0.028 + 0.06))
    roll = tube('coat_roll_wool', rp, [0.06] * len(rp), ring=10, up=(0, 1, 0))
    W.assign(roll, M['roll'])
    T.append((roll, 'transfer'))
    for k in (2, 6, 10):
        q0, q1 = rp[k], rp[k + 1]
        d = (q1 - q0).normalized()
        band = tube(f'roll_strap_{k}', [q0.lerp(q1, 0.4) - d * 0.012, q0.lerp(q1, 0.4) + d * 0.012],
                    [0.064, 0.064], ring=10, up=(0, 1, 0))
        W.assign(band, M['leather_dark'])
        T.append((band, 'transfer'))

    # carbine scabbard (right, behind the rider's leg, muzzle down) with the carbine's butt ----------------
    top, bot = Vector((0, -0.10, 1.40)), Vector((0, -0.50, 0.98))
    sp = []
    for f in (0, 0.33, 0.66, 1.0):
        q = top.lerp(bot, f)
        p, n = skin.surf((0, q.y, q.z), (1, 0, 0))
        sp.append(Vector((p.x + 0.05, q.y, q.z)))
    sc = tube('carbine_scabbard', sp, [(0.032, 0.05), (0.03, 0.046), (0.028, 0.04), (0.024, 0.032)], ring=8, up=(1, 0, 0))
    W.assign(sc, M['leather'])
    T.append((sc, 'rigid'))
    ax = (sp[0] - sp[-1]).normalized()
    butt = tube('carbine_butt', [sp[0] - ax * 0.02, sp[0] + ax * 0.1, sp[0] + ax * 0.26, sp[0] + ax * 0.30],
                [(0.018, 0.024), (0.02, 0.03), (0.02, 0.055), (0.018, 0.05)], ring=8, up=(1, 0, 0))
    W.assign(butt, M['wood'])
    T.append((butt, 'rigid'))

    # sabre wz. 34 on the left of the saddle, hilt forward -----------------------------------------------
    s0, s1 = Vector((0, 0.32, 1.40)), Vector((0, -0.46, 1.10))
    sp = []
    for f in (0, 0.5, 1.0):
        q = s0.lerp(s1, f)
        p, n = skin.surf((0, q.y, q.z), (-1, 0, 0))
        sp.append(Vector((p.x - 0.055, q.y, q.z)))
    sab = tube('sabre_scabbard', sp + [sp[-1] + (sp[-1] - sp[-2]).normalized() * 0.04],
               [(0.012, 0.024), (0.011, 0.022), (0.01, 0.02), (0.004, 0.008)], ring=6, up=(-1, 0, 0))
    W.assign(sab, M['scabbard'])
    T.append((sab, 'rigid'))
    ax = (sp[0] - sp[-1]).normalized()
    grip = tube('sabre_grip', [sp[0], sp[0] + ax * 0.11 + Vector((0, 0, 0.01))], [(0.013, 0.016), (0.012, 0.015)], ring=6)
    W.assign(grip, M['leather_dark'])
    T.append((grip, 'rigid'))
    guard = tube('sabre_guard', [sp[0] + ax * 0.005, sp[0] + ax * 0.02 + Vector((0, 0, 0.05)),
                                 sp[0] + ax * 0.08 + Vector((0, 0, 0.065)), sp[0] + ax * 0.12 + Vector((0, 0, 0.02))],
                 [0.005] * 4, ring=5)
    W.assign(guard, M['steel'])
    T.append((guard, 'rigid'))

    # bridle -------------------------------------------------------------------------------------------------
    head_parts = []

    def head_loop(name, center, e1, e2, a0, a1, step, width, keep=None, inside=False):
        pts, nrm = [], []
        closed = a1 - a0 >= 359
        a = a0
        while a < a1 - 1e-6 if closed else a <= a1 + 1e-6:
            d = e1 * math.cos(rad(a)) + e2 * math.sin(rad(a))
            p, n = skin.surf(center, d, inside)
            if keep is None or keep(p):
                pts.append(p + n * 0.006)
                nrm.append(n)
            a += step
        ob = strip(name, pts, nrm, width, 0.006, closed=closed)
        W.assign(ob, M['leather_dark'])
        head_parts.append(ob)
        return pts

    X = Vector((1, 0, 0))
    up_head = -_HN
    # noseband (cavesson)
    head_loop('noseband', Vector(hp(0.37, 0.02)), up_head, X, 0, 360, 15, 0.03, inside=True)
    # browband over the forehead, below the ears
    head_loop('browband', Vector(hp(0.06, -0.01)), up_head, X, -80, 80, 16, 0.025)
    # throatlatch round the throat
    tl = Vector(hp(0.06, 0.04))
    head_loop('throatlatch', tl, _HN, X, -110, 110, 10, 0.02, keep=lambda p: (p - tl).length < 0.15, inside=True)
    # crownpiece and cheekpieces: plane through the poll and both corners of the mouth
    mouth = Vector(hp(0.45, 0.065))
    poll = Vector(hp(0.02, -0.06))
    e1 = (poll - mouth).normalized()
    cheek = head_loop('cheekpieces', mouth, e1, X, -88, 88, 8, 0.024)
    # bit and rings
    rings = []
    for s in (-1, 1):
        p, n = skin.surf(mouth, (s, 0, 0))
        c = p + Vector((0.012 * s, 0, 0))
        ring = [c + Vector((0, 0.03 * math.cos(rad(a)), 0.03 * math.sin(rad(a)))) for a in range(0, 360, 36)]
        ob = tube(f'bit_ring_{s}', ring + [ring[0]], [0.0045] * 11, ring=5, up=(1, 0, 0), cap0=False, cap1=False)
        W.assign(ob, M['steel'])
        head_parts.append(ob)
        rings.append(c + Vector((0, -0.028, -0.006)))
    bit = tube('bit', [rings[0] + Vector((0, 0.028, 0.006)), rings[1] + Vector((0, 0.028, 0.006))], [0.006, 0.006], ring=6,
               up=(0, 0, 1))
    W.assign(bit, M['steel'])
    head_parts.append(bit)
    for o in head_parts:
        T.append((o, 'transfer'))

    # reins: from the rings along the neck to the rider's hands ----------------------------------------------
    hands = Vector((0, 0.44, 1.80))
    reins = []
    for k, s in enumerate((-1, 1)):
        r0 = rings[k]
        h = hands + Vector((0.045 * s, 0, 0))
        mid, mn = skin.surf((0, 0.74, 1.55), (s, 0, 0.45))
        ctrl = mid + mn * 0.05
        pts = []
        for i in range(13):
            f = i / 12
            pts.append(r0 * (1 - f) ** 2 + ctrl * 2 * f * (1 - f) + h * f * f)
        ob = tube(f'rein_{s}', pts, [(0.008, 0.004)] * len(pts), ring=5, up=(s, 0, 0))
        W.assign(ob, M['leather'])
        weights_chain(ob, ['spine_03', 'neck_01', 'neck_02', 'head'], 0.12)
        reins.append(ob)

    for o, mode in T:
        apply_all(o)
        if mode == 'transfer':
            weights_transfer(o, skin)
        else:
            weights_rigid(o, skin.at((0, 0.12, 1.45)))
    return [o for o, _ in T] + reins, saddle_pt, stirrups, hands


# ================================================================================================
# Armature and animation
# ================================================================================================
def build_armature():
    arm = bpy.data.armatures.new('horse_pl_rig')
    rig = bpy.data.objects.new('horse_pl', arm)
    bpy.context.scene.collection.objects.link(rig)
    W.select_only(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    for n, h, t, p in BONES:
        eb = arm.edit_bones.new(n)
        eb.head = Vector(h)
        eb.tail = Vector(t)
        eb.roll = 0
        if p:
            eb.parent = arm.edit_bones[p]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return rig


def Rx(a):
    return Matrix.Rotation(a, 4, 'X')


def Ry(a):
    return Matrix.Rotation(a, 4, 'Y')


def Rz(a):
    return Matrix.Rotation(a, 4, 'Z')


class Animator:
    def __init__(self, rig):
        self.rig = rig
        self.REST = {b.name: b.matrix_local.copy() for b in rig.data.bones}
        self.PAR = {n: p for n, _h, _t, p in BONES}
        self.H = {b.name: b.head_local.copy() for b in rig.data.bones}
        self.Tl = {b.name: b.tail_local.copy() for b in rig.data.bones}
        self.LEN = {b.name: b.length for b in rig.data.bones}

    def about(self, bone, R):
        h = self.H[bone]
        return Matrix.Translation(h) @ R @ Matrix.Translation(-h)

    def D(self, P, bone):
        par = self.PAR[bone]
        return P[par] @ self.REST[par].inverted() if par else Matrix.Identity(4)

    def fk(self, Mloc, skip_legs=True):
        P = {}
        for n in BONE_NAMES:
            if skip_legs and n.startswith('leg_'):
                continue
            P[n] = self.D(P, n) @ Mloc.get(n, Matrix.Identity(4)) @ self.REST[n]
        return P

    @staticmethod
    def yz(v):
        return np.array([v.y, v.z])

    @staticmethod
    def rot2(v, a):
        c, s = math.cos(a), math.sin(a)
        return np.array([v[0] * c - v[1] * s, v[0] * s + v[1] * c])

    def leg_consts(self, leg):
        u, lo, ca, ho = (f'leg_{leg}_{p}' for p in ('upper', 'lower', 'cannon', 'hoof'))
        return dict(u=u, lo=lo, ca=ca, ho=ho, x=self.H[u].x,
                    H0=self.yz(self.H[u]), U0=self.yz(self.Tl[u]) - self.yz(self.H[u]),
                    l1=self.LEN[lo], l2=self.LEN[ca],
                    fe0=self.yz(self.H[ho]), toe0=self.yz(self.Tl[ho]),
                    side=1.0 if leg[0] == 'F' else -1.0, k=0.55 if leg[0] == 'F' else 0.45)

    def joint(self, P, c):
        Dm = self.D(P, c['u'])
        J = Dm @ self.H[c['u']]
        fwd = Dm.to_3x3() @ Vector((0, 1, 0))
        return np.array([J.y, J.z]), math.atan2(fwd.z, fwd.y)

    def fetlock_target(self, c, toe, flex):
        return toe + self.rot2(c['fe0'] - c['toe0'], -flex)

    def theta_base(self, c, J, phi, toe):
        dev = math.atan2(toe[0] - J[0], J[1] - toe[1]) - math.atan2(c['toe0'][0] - c['H0'][0], c['H0'][1] - c['toe0'][1])
        return c['k'] * dev - 0.5 * phi

    def need_drop(self, c, J, phi, toe, flex):
        F = self.fetlock_target(c, toe, flex)
        L = (c['l1'] + c['l2']) * 0.999
        th = np.radians(np.linspace(-40, 40, 81))
        ds = np.linspace(0, 0.3, 121)
        cth = np.cos(phi + th)
        sth = np.sin(phi + th)
        Ey = J[0] + c['U0'][0] * cth - c['U0'][1] * sth
        Ez = J[1] + c['U0'][0] * sth + c['U0'][1] * cth
        dist = np.sqrt((F[0] - Ey[None, :]) ** 2 + (F[1] - (Ez[None, :] - ds[:, None])) ** 2)
        ok = (dist <= L).any(1)
        i = np.argmax(ok) if ok.any() else len(ds) - 1
        return ds[i]

    def solve_leg(self, P, c, toe, flex, Mup=None):
        J, phi = self.joint(P, c)
        F = self.fetlock_target(c, toe, flex)
        L = c['l1'] + c['l2']
        tb = self.theta_base(c, J, phi, toe)
        best, bt = None, tb
        for d in np.radians(np.linspace(-40, 40, 161)):
            th = d
            E = J + self.rot2(c['U0'], phi + th)
            ex = max(0.0, np.linalg.norm(F - E) - L * 0.999)
            cost = ex * 100 + (th - tb) ** 2
            if best is None or cost < best:
                best, bt = cost, th
        th = bt
        Dm = self.D(P, c['u'])
        P[c['u']] = Dm @ self.about(c['u'], Rx(th)) @ self.REST[c['u']]
        E = J + self.rot2(c['U0'], phi + th)
        v = F - E
        d = float(np.linalg.norm(v))
        l1, l2 = c['l1'], c['l2']
        d = min(max(d, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-5)
        uu = v / max(np.linalg.norm(v), 1e-6)
        w = np.array([-uu[1], uu[0]])
        A = math.acos(max(-1, min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
        K = E + l1 * (math.cos(A) * uu + c['side'] * math.sin(A) * w)
        Fp = K + l2 * (E + uu * d - K) / max(np.linalg.norm(E + uu * d - K), 1e-6)
        toe_p = Fp + self.rot2(c['toe0'] - c['fe0'], -flex)
        x = c['x']
        for bone, a, b in ((c['lo'], E, K), (c['ca'], K, Fp), (c['ho'], Fp, toe_p)):
            h0, t0 = self.yz(self.H[bone]), self.yz(self.Tl[bone])
            delta = math.atan2(*(b - a)[::-1]) - math.atan2(*(t0 - h0)[::-1])
            R = self.REST[bone].to_3x3().to_4x4()
            P[bone] = Matrix.Translation(Vector((x, a[0], a[1]))) @ Rx(delta) @ R

    def basis(self, P):
        out = {}
        for n in BONE_NAMES:
            Dm = self.D(P, n)
            out[n] = (Dm @ self.REST[n]).inverted() @ P[n]
        return out

    def key(self, name, frames, loop=True):
        rig = self.rig
        act = bpy.data.actions.new(name)
        rig.animation_data_create()
        rig.animation_data.action = act
        prev = {}
        n = len(frames)
        rng = list(range(n)) + ([0] if loop else [])
        for f, idx in enumerate(rng):
            B = self.basis(frames[idx])
            for pb in rig.pose.bones:
                m = B[pb.name]
                q = m.to_quaternion()
                if pb.name in prev and prev[pb.name].dot(q) < 0:
                    q.negate()
                prev[pb.name] = q.copy()
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=f)
                if pb.name in ('root', 'spine_01'):
                    pb.location = m.to_translation()
                    pb.keyframe_insert('location', frame=f)
        act.use_fake_user = True
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, act)
        st.name = name
        rig.animation_data.action = None
        for pb in rig.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        return len(rng) - 1


GAITS = {
    # N frames per cycle at 30 fps; duty factor; hoof lift; swing flex (fore, hind) in degrees; footfalls
    'idle': dict(N=90, speed=0.0, duty=1.0, lift=(0, 0), flex=(0, 0), ph={'FL': 0, 'FR': 0, 'HL': 0, 'HR': 0}),
    'walk': dict(N=28, speed=1.7, duty=0.60, lift=(0.10, 0.09), flex=(60, 50), ph={'HL': 0.0, 'FL': 0.25, 'HR': 0.5, 'FR': 0.75}),
    'trot': dict(N=20, speed=4.0, duty=0.38, lift=(0.20, 0.17), flex=(100, 85), ph={'FL': 0.0, 'HR': 0.0, 'FR': 0.5, 'HL': 0.5}),
    'canter': dict(N=15, speed=7.0, duty=0.30, lift=(0.26, 0.22), flex=(115, 100), ph={'HR': 0.0, 'HL': 0.2, 'FR': 0.2, 'FL': 0.4}),
    'gallop': dict(N=14, speed=12.0, duty=0.20, lift=(0.30, 0.26), flex=(130, 110), ph={'HR': 0.0, 'HL': 0.1, 'FR': 0.32, 'FL': 0.42}),
}


def hoof_path(g, leg, t, toe0):
    tau = (t - g['ph'][leg]) % 1.0
    beta = g['duty']
    S = g['speed'] * g['N'] / FPS
    L = S * beta
    fi = 0 if leg[0] == 'F' else 1
    brk = rad(22) if g['speed'] > 0 else 0
    if tau < beta:
        s = tau / beta
        y = toe0[0] + L * (0.5 - s)
        flex = brk * max(0.0, (s - 0.75) / 0.25) ** 2
        return np.array([y, 0.0]), flex, True
    s = (tau - beta) / (1 - beta)
    e = s - math.sin(2 * math.pi * s) / (2 * math.pi)
    y = toe0[0] - L / 2 + L * e
    z = g['lift'][fi] * math.sin(math.pi * s ** 0.85)
    flex = rad(g['flex'][fi]) * math.sin(math.pi * s) ** 0.8 + brk * (1 - s) ** 4
    return np.array([y, z]), flex, False


def body_motion(name, t):
    """Designed body bob (m), pitch, and local rotations of spine, neck, head, tail."""
    c2 = lambda ph, n=1: math.cos(2 * math.pi * (n * t - ph))  # noqa: E731
    s2 = lambda ph, n=1: math.sin(2 * math.pi * (n * t - ph))  # noqa: E731
    M = {}
    bob, pitch = 0.0, 0.0
    if name == 'idle':
        M['spine_02'] = Rx(rad(0.5) * s2(0))
        M['neck_01'] = Rx(rad(-4 + 2 * s2(0.1))) @ Rz(rad(4) * s2(0.3))
        M['neck_02'] = Rx(rad(1.5) * s2(0.25))
        M['head'] = Rx(rad(2) * s2(0.4)) @ Rz(rad(3) * s2(0.5))
        M['tail_01'] = Rz(rad(9) * s2(0, 2)) @ Rx(rad(4))
        M['tail_02'] = Rz(rad(12) * s2(0.08, 2))
        M['tail_03'] = Rz(rad(16) * s2(0.16, 2))
    elif name == 'walk':
        M['neck_01'] = Rx(rad(-3 + 3.5 * c2(0.35, 2)))
        M['head'] = Rx(rad(-1.5 * c2(0.35, 2)))
        M['tail_01'] = Rz(rad(5) * s2(0.2)) @ Rx(rad(2))
        M['tail_02'] = Rz(rad(6) * s2(0.3))
        M['tail_03'] = Rz(rad(8) * s2(0.4))
    elif name == 'trot':
        bob = 0.025 * c2(0.475, 2)
        M['neck_01'] = Rx(rad(-2 + 1.5 * c2(0.2, 2)))
        M['tail_01'] = Rx(rad(-8 + 3 * c2(0.1, 2)))
        M['tail_02'] = Rx(rad(-4 + 4 * c2(0.2, 2)))
        M['tail_03'] = Rx(rad(4 * c2(0.3, 2)))
    elif name == 'canter':
        bob = 0.03 * c2(0.85)
        pitch = rad(4) * c2(0.12)
        M['spine_02'] = Rx(rad(2) * c2(0.85))
        M['neck_01'] = Rx(rad(-5 - 6 * c2(0.62)))
        M['head'] = Rx(rad(3 * c2(0.62)))
        M['tail_01'] = Rx(rad(-16 + 4 * c2(0.2)))
        M['tail_02'] = Rx(rad(-8 + 6 * c2(0.35)))
        M['tail_03'] = Rx(rad(-2 + 8 * c2(0.5)))
    elif name == 'gallop':
        bob = 0.04 * c2(0.85)
        pitch = rad(3.5) * c2(0.1)
        M['spine_02'] = Rx(rad(3.5) * c2(0.85))
        M['spine_03'] = Rx(rad(-2) * c2(0.85))
        M['neck_01'] = Rx(rad(-14 - 8 * c2(0.6)))
        M['neck_02'] = Rx(rad(-4 - 3 * c2(0.65)))
        M['head'] = Rx(rad(10 + 4 * c2(0.7)))
        M['tail_01'] = Rx(rad(-32 + 5 * c2(0.2)))
        M['tail_02'] = Rx(rad(-22 + 8 * c2(0.35)))
        M['tail_03'] = Rx(rad(-10 + 10 * c2(0.5)))
    return bob, pitch, M


def gait_frames(A, name):
    g = GAITS[name]
    N = g['N']
    cons = {leg: A.leg_consts(leg) for leg in LEGS}
    pivot = Vector((0, -0.05, 1.20 - 0)) + Vector((0, -OFF_Y, 0))
    raw = []
    for f in range(N):
        t = f / N
        bob, pitch, M = body_motion(name, t)
        M = {k: A.about(k, v) for k, v in M.items()}
        M['spine_01'] = Matrix.Translation((0, 0, bob)) @ A.about('spine_01', Matrix.Identity(4)) @ \
            Matrix.Translation(pivot) @ Rx(pitch) @ Matrix.Translation(-pivot)
        P = A.fk(M)
        legs = {leg: hoof_path(g, leg, t, cons[leg]['toe0']) for leg in LEGS}
        drop = 0.0
        for leg, (toe, flex, stance) in legs.items():
            if stance:
                c = cons[leg]
                J, phi = A.joint(P, c)
                drop = max(drop, A.need_drop(c, J, phi, toe, flex))
        raw.append((M, legs, drop))
    drops = np.array([r[2] for r in raw])
    if N > 2:
        mx = np.maximum(np.maximum(drops, np.roll(drops, 1)), np.roll(drops, -1))
        drops = 0.25 * np.roll(mx, 1) + 0.5 * mx + 0.25 * np.roll(mx, -1)
    frames = []
    for (M, legs, _d), d in zip(raw, drops):
        M = dict(M)
        M['spine_01'] = Matrix.Translation((0, 0, -d)) @ M['spine_01']
        P = A.fk(M)
        for leg in LEGS:
            toe, flex, _s = legs[leg]
            A.solve_leg(P, cons[leg], toe, flex)
        frames.append(P)
    return frames


def smooth01(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def death_frames(A):
    N = 72
    pivot = Vector((0, -0.05 - OFF_Y, 1.17))
    out = []
    for f in range(N + 1):
        ts = f / FPS
        a = smooth01(ts / 0.45)                       # forelegs buckle
        b = min(1.0, max(0.0, (ts - 0.35) / 0.85))     # falls on its left side
        bf = b * b                                     # accelerating (gravity)
        bounce = 0.035 * math.sin(min(1.0, max(0.0, (ts - 1.2) / 0.35)) * math.pi) * (1 if ts < 1.55 else 0)
        kick = math.exp(-max(0.0, ts - 1.25) * 3.0) * (1 if ts > 1.25 else 0)
        roll = -rad(87) * bf
        pitch = -rad(9) * a * (1 - b) - rad(2) * b
        tz = -0.16 * a * (1 - bf) - 0.82 * bf + bounce
        tx = -0.38 * bf
        M = {}
        M['spine_01'] = Matrix.Translation((tx, 0, tz)) @ Matrix.Translation(pivot) @ Ry(roll) @ Rx(pitch) @ \
            Matrix.Translation(-pivot)
        M['spine_02'] = Rx(rad(-3) * a)
        e = smooth01((ts - 0.6) / 0.9)
        M['neck_01'] = Rx(rad(-14 * a * (1 - e) - 4 * e)) @ Rz(rad(20) * e)
        M['neck_02'] = Rx(rad(-6) * a) @ Rz(rad(12) * e)
        M['head'] = Rx(rad(12) * e) @ Rz(rad(14) * e)
        M['tail_01'] = Rz(rad(-18) * e) @ Rx(rad(6) * e)
        M['tail_02'] = Rz(rad(-14) * e)
        M['tail_03'] = Rz(rad(-10) * e)
        for s in 'LR':
            sag = Ry(rad(12 if s == 'R' else -4) * e)
            pk = math.sin(ts * 15 + (0 if s == 'L' else 1.3)) * kick
            M[f'leg_F{s}_upper'] = sag @ Rx(rad(10 * a * (1 - e) + 8 * e))
            M[f'leg_F{s}_lower'] = Rx(rad(14 * a * (1 - e) + 6 * e + 6 * pk))
            M[f'leg_F{s}_cannon'] = Rx(rad(-100 * a * (1 - e) - 25 * e - 12 * pk))
            M[f'leg_F{s}_hoof'] = Rx(rad(-35 * a * (1 - e) - 20 * e))
            hb = smooth01((ts - 0.3) / 0.6)
            M[f'leg_H{s}_upper'] = sag @ Rx(rad(22 * hb * (1 - e) + 14 * e + 5 * pk))
            M[f'leg_H{s}_lower'] = Rx(rad(-24 * hb * (1 - e) - 18 * e))
            M[f'leg_H{s}_cannon'] = Rx(rad(30 * hb * (1 - e) + 16 * e - 10 * pk))
            M[f'leg_H{s}_hoof'] = Rx(rad(-15 * e))
        Mloc = {k: (A.about(k, v) if k != 'spine_01' else v) for k, v in M.items()}
        Mloc['spine_01'] = M['spine_01']
        out.append(A.fk(Mloc, skip_legs=False))
    return out


def animations(rig):
    A = Animator(rig)
    lengths = {}
    for name in ('idle', 'walk', 'trot', 'canter', 'gallop'):
        fr = gait_frames(A, name)
        lengths[name] = A.key(name, fr, loop=True) / FPS
    lengths['death'] = A.key('death', death_frames(A), loop=False) / FPS
    print('CLIPS', lengths)
    return lengths


# ================================================================================================
# Build
# ================================================================================================
def shift(ob):
    ob.data.transform(Matrix.Translation((0, -OFF_Y, 0)))


def bind(ob, rig):
    ob.parent = rig
    m = ob.modifiers.new('arm', 'ARMATURE')
    m.object = rig


def build():
    W.reset()
    bpy.context.scene.render.fps = FPS
    M = materials()
    define_body()
    body = mesh_body()
    Wb = body_weights(body)
    write_groups(body, Wb)
    skin = Skin(body, Wb)

    parts = build_head_parts(skin, M)
    for p in parts:
        weights_bone(p, 'head')
    hooves = build_hooves(M)
    hair = build_mane(skin, M)
    for h in hair:
        weights_transfer(h, skin)
    tail = build_tail(M)
    tack, saddle_pt, stirrups, hands = build_tack(skin, M)

    W.assign(body, M['coat'])
    # join ears into the body before the coat mask so they get it too
    horse = W.join('horse', [body] + parts + hooves + hair + [tail])
    coat_mask(horse)
    tackm = W.join('tack', tack)
    for o in (horse, tackm):
        shift(o)

    # skeleton in the model frame
    global BONES, SEG
    BONES = [(n, (h[0], h[1] - OFF_Y, h[2]), (t[0], t[1] - OFF_Y, t[2]), p) for n, h, t, p in BONES]
    rig = build_armature()
    for o in (horse, tackm):
        bind(o, rig)

    # rider points (bone-parented to the back so they ride the gaits)
    sh = Vector((0, -OFF_Y, 0))
    pts = {
        'SADDLE': saddle_pt + sh,
        'STIRRUP_L': stirrups[-1] + sh,
        'STIRRUP_R': stirrups[1] + sh,
        'REINS': hands + sh,
        'CAMERA_FP': Vector((0, saddle_pt.y + 0.06, saddle_pt.z + 0.62)) + sh,
    }
    bpy.context.view_layer.update()
    empties = []
    for n, p in pts.items():
        e = W.empty(n, (0, 0, 0))
        e.parent = rig
        e.parent_type = 'BONE'
        e.parent_bone = 'spine_02'
        bpy.context.view_layer.update()
        e.matrix_world = Matrix.Translation(p)
        empties.append(e)
    print('POINTS', {k: tuple(round(c, 3) for c in v) for k, v in pts.items()})

    # hit boxes (model frame = glTF: +Y up, facing -Z); c centre, h half extents, metres
    def gl(v):
        return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]

    def hb(zone, c, h):
        c = (c[0], c[1] - OFF_Y, c[2])
        return {'zone': zone, 'c': gl(c), 'h': [h[0], h[2], h[1]]}

    boxes = [
        hb('body', (0, -0.06, 1.17), (0.31, 0.87, 0.36)),
        hb('neck', (0, 0.80, 1.60), (0.13, 0.22, 0.26)),
        hb('head', (0, 1.17, 1.66), (0.11, 0.22, 0.22)),
    ]
    for leg in LEGS:
        s = -1 if leg[1] == 'L' else 1
        if leg[0] == 'F':
            boxes.append(hb(f'leg_{leg}', (0.15 * s, 0.56, 0.47), (0.07, 0.08, 0.47)))
        else:
            boxes.append(hb(f'leg_{leg}', (0.17 * s, -0.58, 0.45), (0.075, 0.12, 0.45)))
    rig['hitBoxes'] = json.dumps(boxes)
    rig['animal'] = 'horse_pl'

    lengths = animations(rig)
    return rig, horse, tackm, empties, lengths


def export(path, objs):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animation_mode='NLA_TRACKS',
                              export_yup=True, export_apply=False, export_skins=True, export_extras=True,
                              export_vertex_color='MATERIAL', export_anim_slide_to_zero=True,
                              export_image_format='JPEG')


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def main():
    rig, horse, tackm, empties, lengths = build()
    os.makedirs(OUT_DIR, exist_ok=True)
    export(OUT, [rig, horse, tackm] + empties)
    # LOD1: everything merged and decimated to about a quarter
    cps = []
    for src in (horse, tackm):
        c = src.copy()
        c.data = src.data.copy()
        c.modifiers.clear()
        bpy.context.scene.collection.objects.link(c)
        cps.append(c)
    W.select_only(cps[0])
    cps[1].select_set(True)
    bpy.ops.object.join()
    lod = bpy.context.view_layer.objects.active
    lod.name = 'horse_lod1'
    lod.data.name = 'horse_lod1'
    lod.parent = None
    m = lod.modifiers.new('dec', 'DECIMATE')
    m.ratio = 0.25
    W.apply_mods(lod)
    whiten_noncoat(lod)
    bind(lod, rig)
    lod.matrix_parent_inverse = Matrix.Identity(4)
    export(OUT_LOD1, [rig, lod] + empties)
    with open(os.path.join(OUT_DIR, 'index.json'), 'w') as fh:
        fh.write(json.dumps({'ids': ['horse_pl']}) + '\n')
    print('EXPORTED', OUT, os.path.getsize(OUT), 'bytes; tris horse', tri_count(horse), 'tack', tri_count(tackm),
          'total', tri_count(horse) + tri_count(tackm), '| lod1', tri_count(lod), os.path.getsize(OUT_LOD1), 'bytes')


# ================================================================================================
# Check: re-import the glb, report, render previews
# ================================================================================================
def check(outdir):
    sys.path.insert(0, HERE)
    import preview_lib as PL
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=OUT)
    scn = bpy.context.scene
    rig = [o for o in scn.objects if o.type == 'ARMATURE'][0]
    meshes = [o for o in scn.objects if o.type == 'MESH']
    print('CHECK bones', [b.name for b in rig.data.bones])
    print('CHECK nodes', sorted(o.name for o in scn.objects))
    print('CHECK tris', {m.name: sum(len(p.vertices) - 2 for p in m.data.polygons) for m in meshes})
    print('CHECK materials', sorted({s.material.name for m in meshes for s in m.material_slots if s.material}))
    print('CHECK hitBoxes', rig.get('hitBoxes'))
    acts = {}
    for a in bpy.data.actions:
        r = a.frame_range
        acts[a.name] = (round((r[1] - r[0]) / FPS, 3), r[0], r[1])
    print('CHECK clips', acts)
    for o in scn.objects:
        if o.type == 'EMPTY':
            print('CHECK empty', o.name, 'parent', o.parent.name if o.parent else None, o.parent_bone,
                  tuple(round(c, 3) for c in o.matrix_world.translation))
    os.makedirs(outdir, exist_ok=True)
    cam = PL.setup(bg=(0.55, 0.57, 0.6))
    gm = bpy.data.meshes.new('ground')
    gm.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new('ground', gm)
    scn.collection.objects.link(g)
    gmat = W.plain_material('groundmat', (0.32, 0.3, 0.26), rough=1)
    g.data.materials.append(gmat)
    rig.animation_data_create()

    def use(name):
        act = [a for a in bpy.data.actions if a.name.startswith(name)][0]
        rig.animation_data.action = act
        if hasattr(rig.animation_data, 'action_slot') and act.slots:
            rig.animation_data.action_slot = act.slots[0]
        for t in list(rig.animation_data.nla_tracks):
            t.mute = True
        return act

    use('idle')
    scn.frame_set(0)
    tgt = (0, 0.1, 1.05)
    views = {
        'side_right': ((7.5, 0.1, 1.1), 3.2),
        'side_left': ((-7.5, 0.1, 1.1), 3.2),
        'q34_front_left': ((-4.6, 5.4, 2.2), None),
        'q34_rear_right': ((4.6, -5.4, 2.2), None),
        'front': ((0, 7.5, 1.2), 2.6),
        'back': ((0, -7.5, 1.2), 2.6),
        'top': ((0, 0.1, 8), 3.2),
    }
    for k, (loc, ortho) in views.items():
        PL.shot(cam, os.path.join(outdir, f'{k}.png'), loc, tgt, ortho=ortho, lens=60, res=(1000, 800))
    PL.shot(cam, os.path.join(outdir, 'close_head.png'), (-1.3, 2.4, 2.0), (0, 1.1, 1.65), lens=60, res=(900, 800))
    PL.shot(cam, os.path.join(outdir, 'close_saddle.png'), (-1.9, 0.9, 2.3), (0, 0.0, 1.45), lens=50, res=(900, 800))
    PL.shot(cam, os.path.join(outdir, 'close_saddle_right.png'), (1.9, -0.6, 2.1), (0, -0.1, 1.35), lens=50, res=(900, 800))
    # gait strips
    for name, n in (('walk', 8), ('trot', 8), ('canter', 8), ('gallop', 8), ('death', 8)):
        act = use(name)
        f0, f1 = act.frame_range
        files = []
        for i in range(n):
            fr = f0 + (f1 - f0) * i / (n if name != 'death' else n - 1)
            scn.frame_set(int(fr), subframe=fr - int(fr))
            p = os.path.join(outdir, f'_{name}_{i}.png')
            loc = (7.5, 0.1, 1.1) if name != 'death' else (2.5, 6.5, 3.2)
            PL.shot(cam, p, loc, tgt if name != 'death' else (-0.6, 0.1, 0.5), ortho=3.4 if name != 'death' else None,
                    lens=50, res=(420, 360))
            files.append(p)
        strip_png(files, os.path.join(outdir, f'strip_{name}.png'))
    print('CHECK previews in', outdir)


def strip_png(files, out):
    imgs = [bpy.data.images.load(f) for f in files]
    w, h = imgs[0].size
    arr = np.zeros((h, w * len(imgs), 4), dtype=np.float32)
    for i, im in enumerate(imgs):
        px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
        arr[:, i * w:(i + 1) * w] = px
    o = bpy.data.images.new('strip', w * len(imgs), h, alpha=True)
    o.pixels = arr.ravel()
    o.filepath_raw = out
    o.file_format = 'PNG'
    o.save()
    for f in files:
        os.remove(f)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if argv and argv[0] == 'check':
        check(argv[1])
    else:
        main()
