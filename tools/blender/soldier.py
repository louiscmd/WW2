"""Builds the rigged, animated infantry soldier and exports public/models/soldier.glb.

Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/soldier.py

- Body: a joint graph turned into a smooth mesh by Blender's Skin modifier and subdivision (torso, limbs,
  hands with four fingers and a thumb), then the head is shaped (jaw, chin, nose, brow, eye sockets) and
  ears added. Material zones: skin, uniform, legwear (puttees or boot shafts), boots.
- Skeleton: 20 bones, automatic (heat) weights. Helmets, webbing, pouches and kit are rigid parts
  parented to bones; the game shows the set that matches the country.
- Animations (in place, no root motion): idle, walk, run, sprint, crouch_idle, crouch_walk, death. The
  stride of each locomotion cycle is printed so the game can play it at the speed the soldier moves.
Character faces -Y (Blender front); left = +X.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Vector  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier.glb')
FPS = 30

# ------------------------------------------------------------------------------------------------
# Joints (A-pose, arms 45 degrees down), metres
# ------------------------------------------------------------------------------------------------
J = {
    'pelvis': (0, 0.0, 0.93), 'waist': (0, 0.0, 1.07), 'chest': (0, 0.0, 1.27), 'uchest': (0, 0.005, 1.42),
    'neck': (0, 0.005, 1.53), 'headb': (0, 0.0, 1.60), 'head': (0, -0.005, 1.68), 'crown': (0, 0.005, 1.775),
}
for s, x in (('L', 1), ('R', -1)):
    J[f'shoulder.{s}'] = (x * 0.185, 0.0, 1.425)
    J[f'elbow.{s}'] = (x * 0.39, 0.01, 1.215)
    J[f'wrist.{s}'] = (x * 0.575, 0.0, 1.03)
    J[f'palm.{s}'] = (x * 0.625, -0.005, 0.975)
    J[f'hip.{s}'] = (x * 0.095, 0.0, 0.89)
    J[f'knee.{s}'] = (x * 0.105, -0.01, 0.50)
    J[f'ankle.{s}'] = (x * 0.11, 0.02, 0.095)
    J[f'ball.{s}'] = (x * 0.114, -0.075, 0.042)
    J[f'toe.{s}'] = (x * 0.116, -0.140, 0.040)
    J[f'heel.{s}'] = (x * 0.110, 0.055, 0.045)

# Skin radii (side-to-side, front-to-back)
R = {
    'pelvis': (0.165, 0.115), 'waist': (0.145, 0.102), 'chest': (0.172, 0.112), 'uchest': (0.182, 0.106),
    'neck': (0.056, 0.058), 'headb': (0.072, 0.08), 'head': (0.093, 0.104), 'crown': (0.068, 0.074),
}
for s in 'LR':
    R.update({f'shoulder.{s}': (0.066, 0.062), f'elbow.{s}': (0.046, 0.046), f'wrist.{s}': (0.031, 0.024),
              f'palm.{s}': (0.043, 0.017), f'hip.{s}': (0.096, 0.100), f'knee.{s}': (0.066, 0.068),
              f'ankle.{s}': (0.046, 0.050), f'ball.{s}': (0.050, 0.040), f'toe.{s}': (0.044, 0.030), f'heel.{s}': (0.042, 0.040)})


def body_mesh():
    names = list(J)
    idx = {n: i for i, n in enumerate(names)}
    verts = [J[n] for n in names]
    edges = [('pelvis', 'waist'), ('waist', 'chest'), ('chest', 'uchest'), ('uchest', 'neck'), ('neck', 'headb'),
             ('headb', 'head'), ('head', 'crown')]
    for s in 'LR':
        edges += [('uchest', f'shoulder.{s}'), (f'shoulder.{s}', f'elbow.{s}'), (f'elbow.{s}', f'wrist.{s}'),
                  (f'wrist.{s}', f'palm.{s}'), ('pelvis', f'hip.{s}'), (f'hip.{s}', f'knee.{s}'),
                  (f'knee.{s}', f'ankle.{s}'), (f'ankle.{s}', f'ball.{s}'), (f'ball.{s}', f'toe.{s}'), (f'ankle.{s}', f'heel.{s}')]
    radii = [R[n] for n in names]
    # Fingers curled into a grip around a ~35 mm handle (a rifle wrist, a fore-end, a pistol grip):
    # each finger has three phalanges bending toward the palm (n), the thumb wraps from the front.
    # d: wrist -> knuckles, n: palm normal (toward the body in this A-pose), w: across the knuckles.
    for s, x in (('L', 1), ('R', -1)):
        palm = Vector(J[f'palm.{s}'])
        wrist = Vector(J[f'wrist.{s}'])
        d = (palm - wrist).normalized()
        n = Vector((-x * abs(d.z), 0, -abs(d.x))).normalized()
        n = (n - d * n.dot(d)).normalized()
        w = d.cross(n).normalized()
        bend = lambda deg: (d * math.cos(math.radians(deg)) + n * math.sin(math.radians(deg))).normalized()
        for k, off in enumerate((-0.026, -0.009, 0.008, 0.024)):
            ln = (0.085, 0.092, 0.087, 0.07)[k]
            base = palm + d * 0.03 + w * off * x
            p1 = base + bend(48) * ln * 0.45
            p2 = p1 + bend(118) * ln * 0.31
            tip = p2 + bend(170) * ln * 0.24
            i0 = len(verts)
            verts += [tuple(base), tuple(p1), tuple(p2), tuple(tip)]
            radii += [(0.0105, 0.0098), (0.0098, 0.009), (0.0088, 0.0082), (0.0076, 0.007)]
            edges += [(idx[f'palm.{s}'], i0), (i0, i0 + 1), (i0 + 1, i0 + 2), (i0 + 2, i0 + 3)]
        front = -w * x  # the thumb side of the hand
        t0 = wrist + d * 0.025 + front * 0.024 + n * 0.006
        t1 = t0 + d * 0.028 + front * 0.012 + n * 0.014
        t2 = t1 + d * 0.022 + n * 0.022 - front * 0.004
        t3 = t2 + d * 0.012 + n * 0.016 - front * 0.008
        i0 = len(verts)
        verts += [tuple(t0), tuple(t1), tuple(t2), tuple(t3)]
        radii += [(0.0135, 0.0125), (0.0115, 0.0105), (0.0095, 0.009), (0.008, 0.0075)]
        edges += [(idx[f'wrist.{s}'], i0), (i0, i0 + 1), (i0 + 1, i0 + 2), (i0 + 2, i0 + 3)]
    e_idx = [(idx[a], idx[b]) if isinstance(a, str) else (a, b) for a, b in edges]
    me = bpy.data.meshes.new('body')
    me.from_pydata(verts, e_idx, [])
    ob = W.new_obj('body', me)
    sk = ob.modifiers.new('skin', 'SKIN')
    sk.branch_smoothing = 0.6
    sk.use_smooth_shade = True
    for i, r in enumerate(radii):
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[idx['pelvis']].use_root = True
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    W.apply_mods(ob)
    return ob


def shape_head(ob):
    """Gaussian pushes on the head vertices: jaw, chin, nose, brow, eye sockets, cheekbones."""
    def g(p, c, r):
        return math.exp(-((p - Vector(c)).length / r) ** 2)
    for v in ob.data.vertices:
        p = v.co
        if p.z < 1.54 or abs(p.x) > 0.13:
            continue
        # Narrow jaw and neck below the cheekbones
        if p.z < 1.665:
            k = max(0.0, (1.665 - p.z) / 0.1)
            p.x *= 1 - 0.18 * k
        p.y -= 0.016 * g(p, (0, -0.095, 1.668), 0.016)  # nose bridge and tip
        p.y -= 0.010 * g(p, (0, -0.098, 1.652), 0.012)
        p.y -= 0.008 * g(p, (0, -0.09, 1.712), 0.03)    # brow ridge
        for x in (-0.034, 0.034):
            p.y += 0.009 * g(p, (x, -0.095, 1.69), 0.016)  # eye sockets
            p.y -= 0.004 * g(p, (x * 1.5, -0.085, 1.665), 0.02)  # cheekbones
        p.y -= 0.010 * g(p, (0, -0.088, 1.605), 0.02)   # chin
        p.y += 0.004 * g(p, (0, -0.1, 1.632), 0.012)    # mouth line
    ob.data.update()


def assign_zones(ob, mats):
    """Material index by position: 0 skin (head, neck, hands), 1 uniform, 2 legwear, 3 boots."""
    ob.data.materials.clear()
    for m in mats:
        ob.data.materials.append(m)
    for p in ob.data.polygons:
        c = p.center
        if c.z > 1.525 or abs(c.x) > 0.565:
            p.material_index = 0
        elif c.z < 0.115:
            p.material_index = 3
        elif c.z < 0.40:
            p.material_index = 2
        else:
            p.material_index = 1


# ------------------------------------------------------------------------------------------------
# Skeleton
# ------------------------------------------------------------------------------------------------
BONES = [
    # name, head joint, tail joint, parent
    ('hips', 'pelvis', 'waist', None), ('spine', 'waist', 'chest', 'hips'), ('chest', 'chest', 'uchest', 'spine'),
    ('neck', 'neck', 'headb', 'chest'), ('head', 'headb', 'crown', 'neck'),
]
for s in 'LR':
    BONES += [
        (f'shoulder.{s}', 'uchest', f'shoulder.{s}', 'chest'), (f'upperarm.{s}', f'shoulder.{s}', f'elbow.{s}', f'shoulder.{s}'),
        (f'forearm.{s}', f'elbow.{s}', f'wrist.{s}', f'upperarm.{s}'), (f'hand.{s}', f'wrist.{s}', None, f'forearm.{s}'),
        (f'thigh.{s}', f'hip.{s}', f'knee.{s}', 'hips'), (f'shin.{s}', f'knee.{s}', f'ankle.{s}', f'thigh.{s}'),
        (f'foot.{s}', f'ankle.{s}', f'toe.{s}', f'shin.{s}'),
    ]


def skeleton():
    arm = bpy.data.armatures.new('rig')
    rig = W.new_obj('rig', arm)
    W.select_only(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    for name, h, t, parent in BONES:
        b = eb.new(name)
        b.head = Vector(J[h]) if h != 'uchest' else Vector((0, 0, 1.44))
        if t is None:  # hand: along the forearm for 0.16 m
            s = name[-1]
            d = (Vector(J[f'palm.{s}']) - Vector(J[f'wrist.{s}'])).normalized()
            b.tail = b.head + d * 0.16
        else:
            b.tail = Vector(J[t])
        # Local Z forward (-Y): a positive rotation about local X then swings the bone forward.
        b.align_roll(Vector((0, -1, 0)))
        if parent:
            b.parent = eb[parent]
            b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
    return rig


def bind(body, rig):
    W.select_only(body)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')


def attach(ob, rig, bone):
    """Rigid part following one bone: a vertex group named after the bone with full weight, so the part is
    skinned (it can later be merged with other parts into one skinned mesh)."""
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
    ob['bone'] = bone


# Which parts merge into which exported mesh (the game shows the meshes a country uses).
GROUPS = {
    'body': ('belt', 'buckle', 'collar', 'tunic_skirt', 'pocket_', 'ear_', 'canteen', 'shovel'),
    'de_kit': ('de_',),
    'pl_kit': ('pl_',),
    'pack': ('pack',),
    'breadbag': ('breadbag',),
    'helmet_m35': ('helmet_m35',),
    'helmet_wz31': ('helmet_wz31',),
}


def merge_groups(body, parts, rig):
    """Joins parts into skinned meshes per group; returns the exported mesh objects."""
    out = []
    # Decide membership before joining (joining removes the merged objects).
    groups = {g: [p for p in parts if p.name.startswith(pre)] for g, pre in GROUPS.items()}
    groups['body'] = [body] + groups['body']
    for gname, members in groups.items():
        if not members:
            continue
        W.select_only(members[0])
        for m in members[1:]:
            m.select_set(True)
        bpy.context.view_layer.objects.active = members[0]
        if len(members) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = gname
        ob.data.name = gname
        if gname != 'body':
            ob.parent = rig
            mod = ob.modifiers.new('rig', 'ARMATURE')
            mod.object = rig
        out.append(ob)
    return out


def fp_arms(body):
    """First-person arms: a copy of the skinned body keeping only the arms from below the shoulder."""
    arms = body.copy()
    arms.data = body.data.copy()
    arms.name = 'fp_arms'
    arms.data.name = 'fp_arms'
    bpy.context.scene.collection.objects.link(arms)
    bm = bmesh.new()
    bm.from_mesh(arms.data)
    kill = [v for v in bm.verts if not (abs(v.co.x) > 0.20 and v.co.z > 0.78 and v.co.z < 1.46)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(arms.data)
    bm.free()
    return arms


# ------------------------------------------------------------------------------------------------
# Kit: helmets, webbing, pouches, bags
# ------------------------------------------------------------------------------------------------
def kit(rig, mats):
    parts = []

    def part(ob, bone, mat, name):
        W.apply_mods(ob)
        W.select_only(ob)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        ob.name = name
        W.assign(ob, mat)
        W.shade_smooth(ob, 50)
        attach(ob, rig, bone)
        parts.append(ob)
        return ob

    hz = 1.752  # helmet seat height: the brim sits just above the eyebrows
    # German M35 Stahlhelm: deep dome, flared skirt and short visor
    m35 = W.lathe('m35', [(hz + 0.135, 0.0), (hz + 0.13, 0.04), (hz + 0.11, 0.085), (hz + 0.07, 0.112), (hz + 0.02, 0.122),
                          (hz - 0.02, 0.124), (hz - 0.05, 0.132), (hz - 0.075, 0.145), (hz - 0.08, 0.148)], segs=36, axis='Z', closed=False)
    m35.scale = (1.0, 1.12, 1.0)
    m35.location.y = 0.006
    sol = m35.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.004
    part(m35, 'head', mats['helmet'], 'helmet_m35')
    # Polish wz. 31: rounder dome with a narrow, even brim
    wz31 = W.lathe('wz31', [(hz + 0.14, 0.0), (hz + 0.135, 0.045), (hz + 0.11, 0.092), (hz + 0.06, 0.118), (hz + 0.0, 0.126),
                            (hz - 0.03, 0.128), (hz - 0.035, 0.150), (hz - 0.04, 0.152)], segs=36, axis='Z', closed=False)
    wz31.scale = (1.0, 1.1, 1.0)
    wz31.location.y = 0.004
    sol = wz31.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.004
    part(wz31, 'head', mats['helmet'], 'helmet_wz31')
    # Belt with buckle
    bl = W.lathe('belt2', [(0.985, 0.0), (0.985, 1.0), (1.03, 1.0), (1.03, 0.0)], segs=40, axis='Z', closed=False)
    bl.scale = (0.158, 0.118, 1.0)
    part(bl, 'hips', mats['leather'], 'belt')
    buckle = W.box('buckle', (0.05, 0.008, 0.038), (0, -0.122, 1.008), bevel=0.003)
    part(buckle, 'hips', mats['metal'], 'buckle')
    # Ammunition pouches: German 3+3, Polish 2 (country set chosen in game by name prefix)
    for side in (-1, 1):
        for k in range(3):
            p = W.box(f'pouch_de{side}{k}', (0.038, 0.03, 0.06), (side * (0.045 + k * 0.042), -0.13, 0.975), bevel=0.008)
            W.add_mods(p, subsurf=1)
            part(p, 'hips', mats['leather'], f'de_pouch_{side}_{k}')
        p = W.box(f'pouch_pl{side}', (0.07, 0.034, 0.065), (side * 0.075, -0.13, 0.975), bevel=0.01)
        W.add_mods(p, subsurf=1)
        part(p, 'hips', mats['leather'], f'pl_pouch_{side}')
    # Y-straps / braces over the shoulders
    for side in (-1, 1):
        st = W.box(f'strap{side}', (0.03, 0.012, 0.42), (side * 0.085, -0.108, 1.24), bevel=0.003, rot=(math.radians(-6), math.radians(side * -8), 0))
        part(st, 'chest', mats['leather'], f'de_strap_{side}')
        st2 = W.box(f'strapb{side}', (0.03, 0.012, 0.42), (side * 0.09, 0.11, 1.24), bevel=0.003, rot=(math.radians(6), math.radians(side * 8), 0))
        part(st2, 'chest', mats['leather'], f'de_strapb_{side}')
    # Bread bag (left hip) and canteen, entrenching tool (right hip)
    bag = W.box('bread', (0.05, 0.2, 0.17), (0.17, 0.02, 0.92), bevel=0.02)
    W.add_mods(bag, subsurf=1)
    part(bag, 'hips', mats['canvas'], 'breadbag')
    cant = W.sphere('canteen', 0.06, (0.2, 0.08, 0.90), segs=16)
    cant.scale = (0.6, 1.0, 1.35)
    part(cant, 'hips', mats['canvas'], 'canteen')
    shovel = W.box('shovel', (0.03, 0.15, 0.2), (-0.17, 0.05, 0.9), bevel=0.012)
    part(shovel, 'hips', mats['leather'], 'shovel')
    # German gas mask canister (fluted cylinder) on the back; Polish gas mask bag at the side
    can = W.lathe('gascan', [(0, 0), (0, 0.055), (0.03, 0.058), (0.24, 0.058), (0.26, 0.05), (0.26, 0)], segs=24)
    can.location = (0.07, 0.15, 1.0)
    can.rotation_euler = (0, math.radians(-90), 0)
    part(can, 'spine', mats['metal_paint'], 'de_gasmask')
    gb = W.box('gasbag', (0.06, 0.16, 0.18), (-0.18, -0.02, 0.92), bevel=0.02)
    W.add_mods(gb, subsurf=1)
    part(gb, 'hips', mats['canvas'], 'pl_gasmask')
    # Backpack (Polish tornister) / German A-frame bundle
    pack = W.box('pack', (0.3, 0.12, 0.32), (0, 0.17, 1.26), bevel=0.02)
    W.add_mods(pack, subsurf=1)
    part(pack, 'chest', mats['canvas'], 'pack')
    # Collar of the tunic
    col = W.lathe('collar', [(1.505, 0.075), (1.505, 0.078), (1.555, 0.066), (1.555, 0.063)], segs=28, axis='Z', closed=False)
    col.scale = (1.0, 1.08, 1.0)
    sol = col.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.008
    part(col, 'chest', mats['uniform'], 'collar')
    # Tunic skirt below the belt (flared) and the four pockets of the field tunic
    skirt = W.lathe('skirt', [(0.99, 1.0), (0.93, 1.06), (0.86, 1.12), (0.80, 1.15)], segs=36, axis='Z', closed=False)
    skirt.scale = (0.165, 0.118, 1.0)
    sol = skirt.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.006
    part(skirt, 'hips', mats['uniform'], 'tunic_skirt')
    for x in (-1, 1):
        pk = W.box(f'pocket{x}', (0.075, 0.012, 0.085), (x * 0.075, -0.112, 1.31), bevel=0.006)
        part(pk, 'chest', mats['uniform'], f'pocket_chest_{x}')
        fl = W.box(f'flap{x}', (0.08, 0.014, 0.03), (x * 0.075, -0.118, 1.355), bevel=0.006)
        part(fl, 'chest', mats['uniform'], f'pocket_flap_{x}')
        lp = W.box(f'lpocket{x}', (0.09, 0.012, 0.10), (x * 0.09, -0.132, 0.90), bevel=0.008, rot=(math.radians(-8), 0, 0))
        part(lp, 'hips', mats['uniform'], f'pocket_skirt_{x}')
    # Ears
    for x in (-1, 1):
        e = W.sphere(f'ear{x}', 0.028, (x * 0.094, 0.005, 1.668), segs=12)
        e.scale = (0.35, 0.7, 1.0)
        part(e, 'head', mats['skin'], f'ear_{x}')
    return parts


# ------------------------------------------------------------------------------------------------
# Animation
# ------------------------------------------------------------------------------------------------
def key_pose(rig, frame, rot, hips_z=0.0, hips_y=0.0):
    for pb in rig.pose.bones:
        pb.rotation_euler = Euler(rot.get(pb.name, (0, 0, 0)), 'XYZ')
        pb.keyframe_insert('rotation_euler', frame=frame)
    hb = rig.pose.bones['hips']
    hb.location = (0, hips_y, hips_z)
    hb.keyframe_insert('location', frame=frame)


def gait(t, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist):
    """One frame of a locomotion cycle (t in 0..1). Left leg leads at t=0. Returns (rotations, hips_z)."""
    rot = {}
    for s, ph in (('L', 0.0), ('R', 0.5)):
        a = 2 * math.pi * (t + ph)
        sw = math.sin(a)
        thigh = (thigh_f if sw > 0 else thigh_b) * sw
        # The knee bends most while the leg swings forward (thigh moving forward: cos > 0).
        swing = max(0.0, math.cos(a - 0.6))
        knee = -(knee_stance + knee_swing * swing ** 1.4)
        foot = -0.5 * (thigh + knee) * 0.6 + (0.25 if math.cos(a) < -0.6 else 0.0) * 0.0
        rot[f'thigh.{s}'] = (thigh, 0, 0)
        rot[f'shin.{s}'] = (knee, 0, 0)
        rot[f'foot.{s}'] = (foot, 0, 0)
    tw = twist * math.sin(2 * math.pi * t)
    rot['hips'] = (lean * 0.3, 0, tw)
    rot['spine'] = (lean * 0.4, 0, -tw * 0.8)
    rot['chest'] = (lean * 0.3, 0, -tw * 0.5)
    rot['neck'] = (-lean * 0.6, 0, 0)
    hz = -bob * (0.5 + 0.5 * math.cos(4 * math.pi * t))
    return rot, hz


ARMS_READY = {
    # Arms relaxed toward a low ready; the game places the hands on the real weapon with IK.
    'upperarm.L': (math.radians(20), 0, math.radians(-30)), 'forearm.L': (math.radians(45), 0, 0),
    'upperarm.R': (math.radians(10), 0, math.radians(30)), 'forearm.R': (math.radians(50), 0, 0),
}


def action(rig, name, frames, fn, loop=True):
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in range(frames + (1 if loop else 0)):
        t = (f % frames) / frames if loop else f / frames
        rot, hz, hy = fn(t)
        rot = {**ARMS_READY, **rot}
        key_pose(rig, f + 1, rot, hz, hy)
    act.use_fake_user = True
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, act)
    strip.name = name
    rig.animation_data.action = None
    return act


def animations(rig):
    stride = {}
    leg = 0.83

    def loco(name, secs, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist):
        frames = int(round(secs * FPS))
        action(rig, name, frames, lambda t: (*gait(t, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist), 0.0))
        # Distance covered by the stance foot per cycle (two steps) -> natural speed
        step = leg * (math.sin(thigh_f) + math.sin(thigh_b))
        stride[name] = (2 * step) / secs

    action(rig, 'idle', 60, lambda t: ({'chest': (math.radians(1.5) * math.sin(2 * math.pi * t), 0, 0), 'spine': (math.radians(2), 0, 0)}, 0.0, 0.0))
    loco('walk', 1.05, math.radians(24), math.radians(18), math.radians(55), math.radians(6), math.radians(4), 0.022, math.radians(5))
    loco('run', 0.70, math.radians(42), math.radians(26), math.radians(95), math.radians(14), math.radians(12), 0.04, math.radians(7))
    loco('sprint', 0.58, math.radians(52), math.radians(30), math.radians(115), math.radians(18), math.radians(20), 0.05, math.radians(8))

    def crouch_rot(extra):
        r = {}
        for s in 'LR':
            r[f'thigh.{s}'] = (math.radians(78), 0, math.radians(8 if s == 'L' else -8))
            r[f'shin.{s}'] = (math.radians(-112), 0, 0)
            r[f'foot.{s}'] = (math.radians(32), 0, 0)
        r['hips'] = (math.radians(14), 0, 0)
        r['spine'] = (math.radians(12), 0, 0)
        r['neck'] = (math.radians(-20), 0, 0)
        r.update(extra)
        return r

    action(rig, 'crouch_idle', 60, lambda t: (crouch_rot({'chest': (math.radians(6 + 1.5 * math.sin(2 * math.pi * t)), 0, 0)}), -0.37, 0.05))

    def crouch_walk(t):
        rot, _ = gait(t, math.radians(28), math.radians(22), math.radians(45), math.radians(0), 0, 0, math.radians(4))
        base = crouch_rot({})
        for s in 'LR':
            base[f'thigh.{s}'] = (base[f'thigh.{s}'][0] + rot[f'thigh.{s}'][0] * 0.7, 0, base[f'thigh.{s}'][2])
            base[f'shin.{s}'] = (base[f'shin.{s}'][0] + rot[f'shin.{s}'][0] * 0.5 + math.radians(10), 0, 0)
        return base, -0.36 + 0.015 * math.cos(4 * math.pi * t), 0.05

    action(rig, 'crouch_walk', int(1.15 * FPS), crouch_walk)
    stride['crouch_walk'] = 2 * leg * (math.sin(math.radians(28 * 0.7)) + math.sin(math.radians(22 * 0.7))) / 1.15

    def death(t):
        k = min(1.0, t * 1.6)
        r = {'spine': (math.radians(-20 * k), 0, math.radians(10 * k)), 'neck': (math.radians(-25 * k), 0, 0)}
        for s in 'LR':
            r[f'thigh.{s}'] = (math.radians(40 * min(1, t * 3)) * (1 - t * 0.6), 0, 0)
            r[f'shin.{s}'] = (math.radians(-80 * min(1, t * 3)) * (1 - t * 0.5), 0, 0)
        r['hips'] = (math.radians(-88 * k * k), 0, 0)
        return r, -0.80 * k ** 1.5, 0.25 * k

    action(rig, 'death', 36, death, loop=False)
    print('STRIDE', {k: round(v, 3) for k, v in stride.items()})


# ------------------------------------------------------------------------------------------------
def main():
    W.reset()
    mats = {
        'skin': W.plain_material('skin', (0.62, 0.36, 0.24), rough=0.55),
        'uniform': W.plain_material('uniform', (0.5, 0.5, 0.5), rough=0.92),
        'legwear': W.plain_material('legwear', (0.5, 0.5, 0.5), rough=0.9),
        'boots': W.plain_material('boots', (0.03, 0.025, 0.02), rough=0.45),
        'helmet': W.plain_material('helmet', (0.5, 0.5, 0.5), rough=0.75, metal=0.2),
        'leather': W.plain_material('leather', (0.5, 0.5, 0.5), rough=0.55),
        'canvas': W.plain_material('canvas', (0.5, 0.5, 0.5), rough=0.95),
        'metal': W.plain_material('metal', (0.45, 0.45, 0.43), rough=0.35, metal=1.0),
        'metal_paint': W.plain_material('metal_paint', (0.5, 0.5, 0.5), rough=0.7, metal=0.3),
    }
    body = body_mesh()
    shape_head(body)
    assign_zones(body, [mats['skin'], mats['uniform'], mats['legwear'], mats['boots']])
    for p in body.data.polygons:
        p.use_smooth = True
    rig = skeleton()
    bind(body, rig)
    arms = fp_arms(body)
    parts = kit(rig, mats)
    meshes = merge_groups(body, parts, rig)
    animations(rig)
    objs = [rig] + meshes + [arms]
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animation_mode='NLA_TRACKS',
                              export_yup=True, export_apply=False, export_skins=True)
    print('EXPORTED soldier', [(m.name, len(m.data.polygons), len(m.data.materials)) for m in meshes])


main()
