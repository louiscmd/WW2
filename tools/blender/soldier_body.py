"""Base body for the soldier: Blender Studio's CC0 realistic male base mesh (Human Base Meshes bundle 1.4,
'Body Male - Realistic' by Dan Ulrich), stored in tools/blender/src/human_male_cc0.blend.

This module loads it, scales it to the soldier's height, finds joint centres from the mesh (cross-section
centroids and standard anthropometric ratios) and closes the hands into a grip. soldier.py builds the
clothing, kit, rig and animation on top of it.

Coordinates: Blender, metres, character faces -Y, left = +X, feet on z = 0.
"""
import math
import os

import bpy
from mathutils import Matrix, Vector

SRC = os.path.join(os.path.dirname(__file__), 'src', 'human_male_cc0.blend')
HEIGHT = 1.75  # crown of the head; an average conscript was 1.68-1.74 m


def _select_only(o):
    for ob in bpy.context.scene.objects:
        ob.select_set(ob == o)
    bpy.context.view_layer.objects.active = o


def load_base(hi_level=2):
    """Appends the body and eyes. Returns (body, hi, eyes): `body` is the base level (the game mesh), `hi`
    a copy with the sculpted multires detail applied at `hi_level` (for baking normal maps), both scaled to
    HEIGHT with the feet on z = 0."""
    with bpy.data.libraries.load(SRC, link=False) as (src, dst):
        dst.objects = list(src.objects)
    objs = [o for o in dst.objects if o]
    for o in objs:
        bpy.context.scene.collection.objects.link(o)
    body = next(o for o in objs if '.eye' not in o.name)
    eyes = [o for o in objs if '.eye.' in o.name]
    bpy.context.view_layer.update()
    for e in eyes:
        mw = e.matrix_world.copy()
        e.parent = None
        e.matrix_world = mw
    # Detail copy first (multires applied in the original space), then the base level.
    hi = body.copy()
    hi.data = body.data.copy()
    bpy.context.scene.collection.objects.link(hi)
    for ob, lvl in ((hi, hi_level), (body, 0)):
        _select_only(ob)
        mr = next((m for m in ob.modifiers if m.type == 'MULTIRES'), None)
        if mr:
            mr.levels = lvl
            if lvl == 0:
                ob.modifiers.remove(mr)
            else:
                bpy.ops.object.modifier_apply(modifier=mr.name)
    zmin = min((body.matrix_world @ v.co).z for v in body.data.vertices)
    zmax = max((body.matrix_world @ v.co).z for v in body.data.vertices)
    k = HEIGHT / (zmax - zmin)
    cx = body.matrix_world.translation.x
    for o in [body, hi] + eyes:
        mw = o.matrix_world.copy()
        mw.translation.x -= cx
        mw.translation.z -= zmin
        o.matrix_world = Matrix.Scale(k, 4) @ mw
    bpy.context.view_layer.update()
    for o in [body, hi] + eyes:
        _select_only(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    body.name = body.data.name = 'body'
    hi.name = hi.data.name = 'body_hi'
    eyes.sort(key=lambda e: -e.location.x if e.location.length else -(e.data.vertices[0].co.x))
    for e, s in zip(eyes, 'LR'):
        e.name = e.data.name = f'eye.{s}'
    return body, hi, eyes


def _centroid(pts):
    s = Vector()
    for p in pts:
        s += p
    return s / max(1, len(pts))


def find_joints(body):
    """Left-side and centre joint centres of the base mesh."""
    P = [v.co.copy() for v in body.data.vertices]
    H = max(p.z for p in P)
    J = {}
    crotch = min(p.z for p in P if abs(p.x) < 0.012 and p.z > 0.3 * H)
    leg = [p for p in P if 0.012 < p.x < 0.21 and p.z < crotch]

    def leg_at(z):
        s = [p for p in leg if abs(p.z - z) < 0.006]
        c = _centroid(s)
        return Vector((c.x, (max(p.y for p in s) + min(p.y for p in s)) / 2, z))
    thigh = leg_at(crotch - 0.06)
    J['hip'] = Vector((thigh.x + 0.004, thigh.y, crotch + 0.075))
    J['knee'] = leg_at(0.285 * H)
    J['knee'].y -= 0.005
    J['ankle'] = leg_at(0.045 * H)
    J['ankle'].y += 0.01
    J['pelvis'] = Vector((0, J['hip'].y, J['hip'].z + 0.04))
    foot = [p for p in P if 0.012 < p.x < 0.3 and p.z < 0.06]
    toe_y = min(p.y for p in foot)
    heel_y = max(p.y for p in foot)
    tx = _centroid([p for p in foot if p.y < toe_y + 0.03]).x
    J['toe'] = Vector((tx, toe_y + 0.012, 0.022))
    J['ball'] = Vector((tx - 0.004, toe_y + 0.06, 0.028))
    J['heel'] = Vector((J['ankle'].x, heel_y - 0.025, 0.035))

    def back(z, half_w=0.12):
        return max(p.y for p in P if abs(p.z - z) < 0.006 and abs(p.x) < half_w)

    def mid(z, half_w):
        s = [p for p in P if abs(p.z - z) < 0.006 and abs(p.x) < half_w]
        return (max(p.y for p in s) + min(p.y for p in s)) / 2
    # Lumbar and thoracic joints sit 6-8 cm in front of the skin of the back.
    for name, z, depth in (('waist', J['pelvis'].z + 0.13, 0.075), ('chest', J['pelvis'].z + 0.30, 0.08),
                           ('uchest', 0.81 * H, 0.085)):
        J[name] = Vector((0, back(z) - depth, z))
    J['neck'] = Vector((0, back(0.865 * H, 0.05) - 0.05, 0.865 * H))
    J['headb'] = Vector((0, back(0.905 * H, 0.06) - 0.075, 0.905 * H))
    J['head'] = Vector((0, mid(0.945 * H, 0.09), 0.945 * H))
    J['crown'] = Vector((0, J['head'].y, H))
    # Arm. Fingertip: lowest vertex outside the hip line.
    arm = [p for p in P if p.x > 0.215 and p.z > 0.33 * H]
    tip = min(arm, key=lambda p: p.z)
    J['tip'] = tip
    upper = [p for p in P if p.x > 0.2 and abs(p.z - 0.74 * H) < 0.006]
    J['shoulder'] = Vector((0.104 * H, _centroid(upper).y, 0.805 * H))
    # Wrist: narrowest section perpendicular to the shoulder->tip line, 55-80 % of the way down.
    ax = (tip - J['shoulder'])
    L = ax.length
    ax.normalize()
    best = None
    for i in range(50):
        t = L * (0.55 + 0.25 * i / 50)
        c = J['shoulder'] + ax * t
        s = [p for p in arm if abs((p - c).dot(ax)) < 0.004 and (p - c).length < 0.09]
        if len(s) < 8:
            continue
        e1 = ax.orthogonal().normalized()
        e2 = ax.cross(e1)
        w = (max(p.dot(e1) for p in s) - min(p.dot(e1) for p in s)) + (max(p.dot(e2) for p in s) - min(p.dot(e2) for p in s))
        if best is None or w < best[0]:
            best = (w, _centroid(s))
    # The narrowest section is just above the wrist joint (distal forearm); the joint itself sits about
    # 3 cm lower, which gives a 0.19 m hand and a 0.25 m forearm for a 1.75 m man.
    J['wrist'] = best[1] + (tip - best[1]).normalized() * 0.03
    # Elbow: upper arm 0.186 H, forearm 0.146 H (Drillis & Contini) along the shoulder->wrist line, then
    # on the arm's centreline at that height, nudged back toward the olecranon.
    e = J['shoulder'] + (J['wrist'] - J['shoulder']) * 0.56
    s = [p for p in arm if abs(p.z - e.z) < 0.006]
    c = _centroid(s)
    J['elbow'] = Vector((c.x, c.y + 0.008, e.z))
    J['palm'] = J['wrist'] + (tip - J['wrist']) * 0.45
    return J


SIDE = ('knee', 'ankle', 'hip', 'toe', 'ball', 'heel', 'wrist', 'elbow', 'shoulder', 'palm', 'tip')


def mirror(J):
    """Left joints -> 'name.L' and mirrored 'name.R'; centre joints unchanged."""
    out = {}
    for k, v in J.items():
        if k in SIDE:
            out[f'{k}.L'] = v.copy()
            out[f'{k}.R'] = Vector((-v.x, v.y, v.z))
        else:
            out[k] = v.copy()
    return out


HAND_FRAMES = {}


def compute_hand_frames(body, J):
    """Per side: d (wrist -> fingertips), n (palm normal, out of the palm), w = d x n, from a PCA of the hand
    vertices (longest axis d, thinnest axis n)."""
    P = [v.co.copy() for v in body.data.vertices]
    for s, x in (('L', 1), ('R', -1)):
        wrist = J[f'wrist.{s}']
        pts = [p for p in P if p.x * x > 0.2 and p.z < wrist.z + 0.005 and p.z > J[f'tip.{s}'].z - 0.01]
        c = _centroid(pts)
        cov = Matrix(((0.0,) * 3,) * 3)
        for p in pts:
            q = p - c
            for i in range(3):
                for j in range(3):
                    cov[i][j] += q[i] * q[j]

        def eig(M, v):
            for _ in range(80):
                v = (M @ v).normalized()
            return v
        d = eig(cov, Vector((0, 0, -1)))
        if d.z > 0:
            d = -d
        tr = cov[0][0] + cov[1][1] + cov[2][2]
        n = eig(Matrix.Identity(3) * tr - cov, Vector((-x, 0, 0)))
        n = (n - d * n.dot(d)).normalized()
        if n.x * x > 0:  # the palm faces the thigh
            n = -n
        HAND_FRAMES[s] = (d, n, d.cross(n).normalized(), c)
    return HAND_FRAMES


def _smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def _pca(pts):
    c = _centroid(pts)
    cov = Matrix(((0.0,) * 3,) * 3)
    for p in pts:
        q = p - c
        for i in range(3):
            for j in range(3):
                cov[i][j] += q[i] * q[j]
    v = Vector((0.3, 0.5, 0.8))
    for _ in range(80):
        v = (cov @ v).normalized()
    return c, v


def _islands(subset, adj):
    seen, out = set(), []
    for start in subset:
        if start in seen:
            continue
        comp, stack = [], [start]
        seen.add(start)
        while stack:
            v = stack.pop()
            comp.append(v)
            for u in adj[v]:
                if u in subset and u not in seen:
                    seen.add(u)
                    stack.append(u)
        out.append(comp)
    return out


def grip(meshes, J, hand_len_frac=0.5):
    """Closes both hands round a ~35 mm handle in the rest pose, so the bind pose is a grip.

    A temporary finger skeleton is fitted to each hand (three bones per finger and for the thumb, placed from
    the finger vertices), skinned with automatic weights on the base mesh (weights copied to the detail mesh),
    posed into the grip and applied. Returns {side: (knuckle centre, handle centre)}."""
    body = meshes[0]
    P0 = [v.co.copy() for v in body.data.vertices]
    adj = [[] for _ in P0]
    for e in body.data.edges:
        a, b = e.vertices
        adj[a].append(b)
        adj[b].append(a)
    arm = bpy.data.armatures.new('grip')
    rig = bpy.data.objects.new('grip', arm)
    bpy.context.scene.collection.objects.link(rig)
    _select_only(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    root = eb.new('root')
    root.head, root.tail = Vector((0, 0.3, 0)), Vector((0, 0.3, 1.0))
    poses = {}
    out = {}
    for s, x in (('L', 1), ('R', -1)):
        d, n, w, c = HAND_FRAMES[s]
        wrist, tip = J[f'wrist.{s}'], J[f'tip.{s}']
        hand_len = (tip - wrist).dot(d)
        knuckle = wrist + d * (hand_len * hand_len_frac)
        thumb_dir = w if w.y < 0 else -w
        inhand = [i for i, p in enumerate(P0) if p.x * x > 0.2 and wrist.z + 0.01 > p.z > tip.z - 0.03 and (p - c).length < 0.16]
        hb = eb.new(f'hand.{s}')
        hb.head, hb.tail = wrist, knuckle
        hb.parent = root
        # Digits = connected pieces of the hand mesh beyond the finger webs.
        fingers = []
        for k in range(30):
            frac = 0.5 + k * 0.012
            far = {i for i in inhand if (P0[i] - wrist).dot(d) > hand_len * frac}
            isl = [g for g in _islands(far, adj) if len(g) > 12]
            if len(isl) >= 4:
                fingers = sorted(isl, key=len, reverse=True)[:4]
                break
        # Thumb: the second piece when the hand is cut at about half its length (its tip separates first).
        thumb_isl = None
        for k in range(20):
            frac = 0.40 + k * 0.012
            far = {i for i in inhand if (P0[i] - wrist).dot(d) > hand_len * frac}
            isl = sorted([g for g in _islands(far, adj) if len(g) > 10], key=len, reverse=True)
            if len(isl) == 2:
                thumb_isl = isl[1]
                break
        digits = []
        for isl in fingers + [thumb_isl]:
            pts = [P0[i] for i in isl]
            cc, ax = _pca(pts)
            tipp = max(pts, key=lambda p: (p - wrist).length)
            if ax.dot(tipp - cc) < 0:
                ax = -ax
            digits.append((cc, ax, tipp, pts))
        thumb = digits.pop()
        print('GRIP', s, 'digits', len(digits) + 1, [len(g[3]) for g in digits], len(thumb[3]))
        for b, (cc, ax, tipp, pts) in enumerate(digits):
            # extend the finger axis back to the knuckle line
            base = cc + ax * ((knuckle - cc).dot(d) / max(0.3, ax.dot(d)))
            Lf = (tipp - base).dot(ax)
            prev = hb
            seg = (0.0, 0.47, 0.76, 1.0)
            for j in range(3):
                bn = eb.new(f'f{b}{j}.{s}')
                bn.head = base + ax * Lf * seg[j]
                bn.tail = base + ax * Lf * seg[j + 1]
                bn.align_roll(n)
                bn.parent = prev
                bn.use_connect = j > 0
                prev = bn
                poses[bn.name] = (math.radians((60, 95, 50)[j]), 0.0)
        cc, ax, tipp, pts = thumb
        # the thumb's metacarpal starts near the wrist: back along its axis by its visible length
        tb = tipp - ax * ((tipp - cc).length * 2.0 + 0.045)
        tl = (tipp - tb).length
        tdir = (tipp - tb).normalized()
        prev = hb
        seg = (0.0, 0.4, 0.72, 1.0)
        for j in range(3):
            bn = eb.new(f'th{j}.{s}')
            bn.head = tb + tdir * tl * seg[j]
            bn.tail = tb + tdir * tl * seg[j + 1]
            bn.align_roll(n)
            bn.parent = prev
            bn.use_connect = j > 0
            prev = bn
            if j == 0:
                # aim the thumb at the front of the closed index and middle fingers
                target = knuckle + n * 0.05 - thumb_dir * 0.055 + d * 0.01
                poses[bn.name] = ('aim', (target - bn.head).normalized())
            else:
                poses[bn.name] = (math.radians(8 if j == 1 else 12), 0.0)
        out[s] = (knuckle, knuckle + n * 0.03 - d * 0.01)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Skin the base mesh to the grip skeleton, copy weights to the detail mesh.
    _select_only(body)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # Only the hands may follow the hand and finger bones (heat weights leak across the body otherwise).
    regions = [(J[f'wrist.{s}'], HAND_FRAMES[s][3]) for s in 'LR']
    hand_groups = [g.index for g in body.vertex_groups if g.name != 'root']
    for v in body.data.vertices:
        p = v.co
        near = any(p.z < wr.z + 0.02 and (p - hc).length < 0.16 and abs(p.x) > 0.2 for wr, hc in regions)
        if not near:
            for gi in hand_groups:
                body.vertex_groups[gi].remove([v.index])
    for me in meshes[1:]:
        dt = me.modifiers.new('wt', 'DATA_TRANSFER')
        dt.object = body
        dt.use_vert_data = True
        dt.data_types_verts = {'VGROUP_WEIGHTS'}
        dt.vert_mapping = 'POLYINTERP_NEAREST'
        for g in body.vertex_groups:
            me.vertex_groups.new(name=g.name)
        _select_only(me)
        bpy.ops.object.datalayout_transfer(modifier='wt')
        bpy.ops.object.modifier_apply(modifier='wt')
        am = me.modifiers.new('rig', 'ARMATURE')
        am.object = rig
    for name, (bend, roll) in poses.items():
        pb = rig.pose.bones[name]
        if bend == 'aim':
            pb.rotation_mode = 'QUATERNION'
            rest = rig.data.bones[name].matrix_local.to_3x3()
            local = (rest.inverted() @ roll).normalized()
            pb.rotation_quaternion = Vector((0, 1, 0)).rotation_difference(local)
            continue
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (bend, roll, 0)
    bpy.context.view_layer.update()
    for me in meshes:
        _select_only(me)
        for m in list(me.modifiers):
            if m.type == 'ARMATURE':
                bpy.ops.object.modifier_apply(modifier=m.name)
        me.parent = None
        me.vertex_groups.clear()
    bpy.data.objects.remove(rig)
    return out
