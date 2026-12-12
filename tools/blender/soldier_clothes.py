"""Clothing for the soldier, cut from the base body so it keeps the body's UVs (one texture atlas for the
whole soldier) and deforms with the same weights.

A garment = body faces of the region it covers, smoothed (cloth does not follow muscle definition), pushed
outside the skin by a clearance that varies over the garment (Shrinkwrap 'outside surface'), then given
thickness at its openings. Seams, pockets, buttons and straps are separate parts built in soldier.py.

Regions are found from the joints (see soldier_body.find_joints), so the same code dresses any body type.
"""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def _seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length, t


def classify(p, J):
    """Body part of a point: 'torso', 'neck', 'head', 'arm', 'hand', 'thigh', 'shin', 'foot' and side."""
    x = 1 if p.x >= 0 else -1
    s = 'L' if x > 0 else 'R'
    cands = []
    d, t = _seg_dist(p, J['pelvis'], J['uchest'])
    cands.append((d - 0.11, 'torso', t))
    d, t = _seg_dist(p, J['uchest'], J['neck'])
    cands.append((d - 0.09, 'torso', t))
    d, t = _seg_dist(p, J['neck'], J['headb'])
    cands.append((d - 0.05, 'neck', t))
    d, t = _seg_dist(p, J['headb'], J['crown'])
    cands.append((d - 0.08, 'head', t))
    d, t = _seg_dist(p, J[f'shoulder.{s}'], J[f'elbow.{s}'])
    cands.append((d - 0.045, 'uarm', t))
    d, t = _seg_dist(p, J[f'elbow.{s}'], J[f'wrist.{s}'])
    cands.append((d - 0.038, 'farm', t))
    d, t = _seg_dist(p, J[f'wrist.{s}'], J[f'palm.{s}'])
    cands.append((d - 0.03, 'hand', t))
    d, t = _seg_dist(p, J[f'hip.{s}'], J[f'knee.{s}'])
    cands.append((d - 0.075, 'thigh', t))
    d, t = _seg_dist(p, J[f'knee.{s}'], J[f'ankle.{s}'])
    cands.append((d - 0.05, 'shin', t))
    d, t = _seg_dist(p, J[f'ankle.{s}'], J[f'toe.{s}'])
    cands.append((d - 0.035, 'foot', t))
    best = min(cands, key=lambda c: c[0])
    return best[1], best[2], s


def _extract(body, keep_face, name):
    """New object from the body faces for which keep_face(face_center, face) is True (UVs kept)."""
    ob = body.copy()
    ob.data = body.data.copy()
    ob.name = ob.data.name = name
    for m in list(ob.modifiers):
        ob.modifiers.remove(m)
    ob.vertex_groups.clear()
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    kill = [f for f in bm.faces if not keep_face(f.calc_center_median(), f)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def _select_only(o):
    for ob in bpy.context.scene.objects:
        ob.select_set(ob == o)
    bpy.context.view_layer.objects.active = o


def drape(ob, body, clearance, smooth=0.9, repeat=60, sole=False):
    """Removes muscle detail and keeps the garment at least `clearance(p)` metres outside the skin.
    Boundary loops (cuffs, collar, hems) are pinned while smoothing so openings keep their shape."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    inner = [v for v in bm.verts if not v.is_boundary]
    bm_body = bmesh.new()
    bm_body.from_mesh(body.data)
    bvh = BVHTree.FromBMesh(bm_body)
    clear = {v.index: clearance(v.co) for v in bm.verts}

    def push(k=1.0):
        for v in bm.verts:
            loc, nrm, _, _ = bvh.find_nearest(v.co)
            if loc is None:
                continue
            c = clear[v.index] * k
            if (v.co - loc).dot(nrm) < c:
                v.co = loc + nrm * c
    push()
    # Smooth a few steps at a time and push back outside the skin each time: muscle detail and creases go,
    # hollows are bridged, and nothing can shrink inside the body.
    for _ in range(max(1, repeat // 4)):
        for _ in range(4):
            bmesh.ops.smooth_vert(bm, verts=inner, factor=smooth, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        push()
    if sole:
        # footwear: a flat sole 12 mm thick under the foot, no toes
        for v in bm.verts:
            if v.co.z < 0.035:
                v.co.z = max(0.0, (v.co.z - 0.0) * 0.4)
    bm.to_mesh(ob.data)
    bm.free()
    bm_body.free()
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def cut(ob, point, normal, radius=None, keep=None):
    """Removes what lies on the `normal` side of the plane, a clean hem along it. With `radius`, only
    geometry within that distance of `point` is cut (a cuff, not the whole garment); `keep(co)` can protect
    vertices from removal."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    near = (lambda co: (co - point).length < radius) if radius else (lambda co: True)
    faces = [f for f in bm.faces if all(near(v.co) for v in f.verts)]
    edges = list({e for f in faces for e in f.edges})
    verts = list({v for f in faces for v in f.verts})
    res = bmesh.ops.bisect_plane(bm, geom=verts + edges + faces, plane_co=point, plane_no=normal)
    # remove faces of the cut region on the positive side
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        if not near(c) and radius:
            continue
        if (c - point).dot(normal) > 0 and not (keep and keep(c)):
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()


def transfer_uvs(ob, src):
    """Copies the body's UVs onto a generated part (nearest surface point), so it uses the body atlas."""
    if not ob.data.uv_layers:
        ob.data.uv_layers.new(name='UVMap')
    dt = ob.modifiers.new('uv', 'DATA_TRANSFER')
    dt.object = src
    dt.use_loop_data = True
    dt.data_types_loops = {'UV'}
    dt.loop_mapping = 'POLYINTERP_NEAREST'
    _select_only(ob)
    bpy.ops.object.modifier_apply(modifier=dt.name)


def _convex_hull(pts):
    """2D convex hull (monotone chain), counter-clockwise."""
    pts = sorted(set((round(x, 5), round(y, 5)) for x, y in pts))
    if len(pts) < 3:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def _ray_hull(hull, dx, dy):
    """Distance from the origin to the hull boundary along (dx, dy)."""
    best = 0.0
    n = len(hull)
    for i in range(n):
        x1, y1 = hull[i]
        x2, y2 = hull[(i + 1) % n]
        ex, ey = x2 - x1, y2 - y1
        den = dx * ey - dy * ex
        if abs(den) < 1e-12:
            continue
        t = (x1 * ey - y1 * ex) / den
        u = (x1 * dy - y1 * dx) / den
        if t > 0 and 0 <= u <= 1:
            best = max(best, t)
    return best


def skirt(body, J, top_z, hem_z, clearance=0.03, flare=0.035, segs=48, rows=9, name='skirt'):
    """The tunic below the belt: one tube round the hips and both thighs (not two leg sleeves), its
    section the body's outline at each height plus clearance, flaring a little toward the hem."""
    P = [v.co for v in body.data.vertices]
    cy = J['pelvis'].y
    verts, faces = [], []
    radii = []
    for r in range(rows):
        k = r / (rows - 1)
        z = top_z + (hem_z - top_z) * k
        band = [p for p in P if abs(p.z - z) < 0.012 and abs(p.x) < 0.24]
        # Cloth hangs on the convex outline of the hips and thighs: it spans the hollow between the legs
        # instead of following it (which would fold the skirt inward).
        hull = _convex_hull([(p.x, p.y - cy) for p in band])
        radius = []
        for i in range(segs):
            ang = -math.pi + (i + 0.5) / segs * 2 * math.pi
            radius.append(_ray_hull(hull, math.cos(ang), math.sin(ang)))
        radii.append(radius)
    # vertical smoothing: no row may be narrower than the average of its neighbours (no waist pinch between rows)
    for _ in range(3):
        radii = [[max(radii[r][i], (radii[max(r - 1, 0)][i] + radii[r][i] + radii[min(r + 1, rows - 1)][i]) / 3) for i in range(segs)] for r in range(rows)]
    for r in range(rows):
        k = r / (rows - 1)
        z = top_z + (hem_z - top_z) * k
        for i in range(segs):
            ang = -math.pi + (i + 0.5) / segs * 2 * math.pi
            rr = radii[r][i] + clearance + flare * k
            verts.append((math.cos(ang) * rr, cy + math.sin(ang) * rr, z))
    for r in range(rows - 1):
        for i in range(segs):
            a, b = r * segs + i, r * segs + (i + 1) % segs
            faces.append((a, b, b + segs, a + segs))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for f in me.polygons:
        f.use_smooth = True
    me.flip_normals() if False else None
    # outward normals
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    transfer_uvs(ob, body)
    return ob


def thicken(ob, t=0.004):
    """Cloth thickness: a thin solidify so openings (cuffs, collar, hems) show an edge, applied."""
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = t
    sol.offset = -1.0
    sol.use_rim = True
    sol.use_even_offset = True
    _select_only(ob)
    bpy.ops.object.modifier_apply(modifier=sol.name)


# Where each variant's trousers end (metres above/below a joint) and what covers the leg below them:
# de (Germany 1939): marching boots; pl (Poland 1939): puttees and ankle boots; us (US Army 1944): M1938
# canvas leggings over russet service shoes; de44 (Germany 1944): canvas gaiters (Gamaschen) and ankle boots.
# Pacific 1943 (tools/blender/soldier.py, SOLDIER_NATIONS=jp,usmc): jp (Japanese Special Naval Landing Force):
# wool puttees wound up to just under the knee over split-toe tabi or ankle boots; usmc (US Marines): khaki canvas
# leggings over rough-out "boondocker" shoes, cut like the US Army's.
# uk (British Eighth Army 1942): 37 pattern web anklets over ammunition boots; dak (Afrikakorps 1942): the trousers
# tucked into the high lace-up tropical boots, like the 1939 marching boots.
LEGWEAR = {'pl': 'puttees', 'us': 'leggings', 'de44': 'gaiters', 'jp': 'puttees', 'usmc': 'leggings', 'uk': 'anklets'}
# the cut a Pacific variant shares with an older one (wraps, shoes, trouser ends)
CUT = {'jp': 'pl', 'usmc': 'us'}


def trouser_stop(J, nation):
    if nation in ('de', 'dak'):
        return J['knee.L'].z - 0.20
    if nation == 'uk':
        return J['ankle.L'].z + 0.115
    if nation == 'us':
        return J['knee.L'].z - 0.17
    if nation == 'de44':
        return J['ankle.L'].z + 0.135
    if nation == 'jp':  # puttees wound high, to just under the knee
        return J['knee.L'].z - 0.075
    if nation == 'usmc':
        return J['knee.L'].z - 0.17
    return J['knee.L'].z - 0.10


def garments(body, J, nation):
    """One nation's uniform as {name: object}: 'tunic' (torso and sleeves to the belt), 'skirt' (the tunic
    below the belt), 'trousers', and legwear: 'boots' (Germany 1939, marching boots) or a wrap over the lower
    leg ('puttees', 'leggings' or 'gaiters', see LEGWEAR) and 'shoes'."""
    out = {}
    src = body.copy()
    src.data = body.data.copy()  # untouched copy for the clearance tests and UV transfer
    bpy.context.scene.collection.objects.link(src)
    neck_z = J['neck'].z - 0.03
    crotch = J['hip.L'].z - 0.075
    belt_z = J['waist'].z - 0.005
    # the M1941 field jacket and the Marines' HBT utility jacket are a little shorter
    hem_z = crotch - 0.03 if nation not in ('us', 'usmc') else crotch - 0.005
    if nation == 'uk':  # the battledress blouse ends in its waistband at the belt: the trousers show below it
        hem_z = belt_z - 0.06
    # --- Tunic above the belt: torso and arms, cuffs at the wrist ---
    def tunic_face(c, f):
        part, t, sd = classify(c, J)
        if part in ('torso', 'uarm'):
            return belt_z - 0.04 < c.z < neck_z + 0.03
        if part == 'farm':
            return True
        if part == 'neck':
            return c.z < neck_z + 0.03
        return False
    tunic = _extract(body, tunic_face, f'{nation}_tunic')

    def tunic_clear(p):
        part, t, sd = classify(p, J)
        if part == 'torso':
            return (0.026 if p.y < J['chest'].y else 0.02) + 0.012 * max(0.0, min(1.0, (J['chest'].z - p.z) / 0.2))
        if part == 'uarm':
            return 0.022 + 0.006 * t
        if part == 'farm':
            return 0.024 - 0.01 * t
        return 0.016
    drape(tunic, src, tunic_clear, repeat=80)
    cut(tunic, Vector((0, J['waist'].y, belt_z - 0.025)), Vector((0, 0, -1)), radius=0.26)
    cut(tunic, Vector((0, J['neck'].y, neck_z)), Vector((0, 0, 1)), radius=0.11)
    for sd in 'LR':
        ax = (J[f'wrist.{sd}'] - J[f'elbow.{sd}']).normalized()
        cut(tunic, J[f'wrist.{sd}'] - ax * 0.012, ax, radius=0.09)
    out['tunic'] = tunic
    # --- Skirt of the tunic, belt to hem ---
    out['skirt'] = skirt(src, J, belt_z, hem_z, clearance=0.036, flare=0.02, name=f'{nation}_skirt')
    # --- Trousers: from under the skirt down ---
    stop = trouser_stop(J, nation)

    def trouser_face(c, f):
        part, t, sd = classify(c, J)
        return part in ('thigh', 'shin', 'torso') and stop - 0.03 < c.z < hem_z + 0.06

    trousers = _extract(body, trouser_face, f'{nation}_trousers')

    def trouser_clear(p):
        part, t, sd = classify(p, J)
        if nation in LEGWEAR and p.z < stop + 0.08:
            # gathered and bloused over the top of the puttees (Poland), tucked into leggings or gaiters
            return {'pl': 0.03, 'us': 0.024, 'de44': 0.022, 'jp': 0.028, 'usmc': 0.024, 'uk': 0.026}[nation]
        if p.z > hem_z - 0.02:
            return 0.014  # inside the tunic skirt
        if part == 'thigh':
            return 0.022 + 0.012 * (1 - t) + (0.01 if abs(p.x) < 0.07 else 0.0)
        if part == 'torso':
            return 0.016
        return 0.018
    drape(trousers, src, trouser_clear, repeat=60)
    cut(trousers, Vector((0, 0, hem_z + 0.045)), Vector((0, 0, 1)))
    cut(trousers, Vector((0, 0, stop)), Vector((0, 0, -1)))
    out['trousers'] = trousers
    if nation in ('de', 'dak'):
        top = J['knee.L'].z - 0.12

        def boot_face(c, f):
            part, t, sd = classify(c, J)
            return part == 'foot' or (part == 'shin' and c.z < top + 0.03)
        boots = _extract(body, boot_face, f'{nation}_boots')
        drape(boots, src, lambda p: (0.016 + 0.012 * max(0.0, (p.z - 0.25) / 0.15)) if p.z > J['ankle.L'].z + 0.03 else 0.011, repeat=50, sole=True)
        cut(boots, Vector((0, 0, top)), Vector((0, 0, 1)))
        out['boots'] = boots
    else:
        top = stop + 0.01
        kind = LEGWEAR[nation]
        cn = CUT.get(nation, nation)
        # bottom edge: puttees end at the top of the ankle boot; leggings and gaiters come down over it
        low = J['ankle.L'].z + (0.035 if cn == 'pl' else 0.022)

        def wrap_face(c, f):
            part, t, sd = classify(c, J)
            return part == 'shin' and J['ankle.L'].z - (0.0 if cn == 'pl' else 0.01) < c.z < top + 0.03
        wrap = _extract(body, wrap_face, f'{nation}_{kind}')
        if cn == 'pl':
            clear = lambda p: 0.014 + 0.005 * max(0.0, (p.z - 0.2) / 0.2)
        elif cn == 'us':  # stiff canvas, nearly straight, standing off the calf
            clear = lambda p: 0.017 + 0.004 * max(0.0, (p.z - 0.2) / 0.2) + (0.006 if p.z < J['ankle.L'].z + 0.05 else 0.0)
        else:  # short gaiters strapped round the ankle
            clear = lambda p: 0.016 + (0.006 if p.z < J['ankle.L'].z + 0.05 else 0.0)
        drape(wrap, src, clear, repeat=40)
        cut(wrap, Vector((0, 0, top)), Vector((0, 0, 1)))
        cut(wrap, Vector((0, 0, low)), Vector((0, 0, -1)))
        out[kind] = wrap

        def shoe_face(c, f):
            part, t, sd = classify(c, J)
            return part == 'foot' or (part == 'shin' and c.z < J['ankle.L'].z + 0.08)
        shoes = _extract(body, shoe_face, f'{nation}_shoes')
        drape(shoes, src, lambda p: 0.011, repeat=50, sole=True)
        cut(shoes, Vector((0, 0, J['ankle.L'].z + 0.055)), Vector((0, 0, 1)))
        out['shoes'] = shoes
    bpy.data.objects.remove(src)
    return out


def trim_body(body, J):
    """Keeps only skin that can be seen: head, neck and hands (everything else is under clothing)."""
    def keep(c, f):
        part, t, s = classify(c, J)
        if part in ('head', 'neck', 'hand'):
            return True
        if part == 'farm' and t > 0.88:
            return True  # wrist under the cuff
        if part == 'torso' and c.z > J['neck'].z - 0.06 and abs(c.x) < 0.09:
            return True  # throat inside the collar
        return False
    bm = bmesh.new()
    bm.from_mesh(body.data)
    kill = [f for f in bm.faces if not keep(f.calc_center_median(), f)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(body.data)
    bm.free()
