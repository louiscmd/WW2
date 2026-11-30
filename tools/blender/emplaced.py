"""Emplaced (crew-served) weapons: heavy machine guns on their mounts and light anti-aircraft guns, exported as
glTF into public/models/emplaced/<id>.glb (list: public/models/emplaced/index.json).

Run:  blender -b --factory-startup --python tools/blender/emplaced.py -- [ids...]
Ids:  ckm_wz30, ckm_wz08, mg34_lafette, bofors_wz36, flak30

Node contract (docs/ASSET_PIPELINE.md, "Emplaced weapons"): in the glb the weapon faces -Z (game forward), +Y up,
ground at y = 0, origin on the traverse axis. Fixed parts are meshes `base_<material>` at the root;
`MOUNT_PIVOT` (empty, yaw about its local Y) carries the traversing part (`traverse_<material>` meshes) and
`ELEV_PIVOT` (empty, child of MOUNT_PIVOT, pitch about its local X, positive raises the muzzle), which carries the
elevating part (`elevate_<material>` meshes). Every mesh has a `_lod1` sibling. Empties: MUZZLE, SIGHT_EYE,
SIGHT_FRONT, FEED, GRIP_L/GRIP_R (children of ELEV_PIVOT or MOUNT_PIVOT, see each model), GUNNER and CREW_*
(extras: pose, role). MOUNT_PIVOT extras: traverse and elevation limits in degrees.

Build frame (this script): bore along +X, left +Y, up +Z, ground z = 0, traverse axis through x = y = 0. The
assembly turns it 90 degrees about Z (bore to +Y, the tank/building convention) before export.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
import weapons as WP  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'emplaced')
IDS = ['ckm_wz30', 'ckm_wz08', 'mg34_lafette', 'bofors_wz36', 'flak30']

# Paints (linear RGB). Polish 1930s khaki: a dull olive-brown green. German RAL 7021 Dunkelgrau (from 1937).
KHAKI_PL = (0.080, 0.078, 0.040)
GREY_DE = (0.030, 0.035, 0.040)


# ------------------------------------------------------------------------------------------------
# Assembly
# ------------------------------------------------------------------------------------------------
class Rig:
    """Collects parts by (part, material), bakes one texture set per material shared by all parts (one atlas),
    splits the atlas back into per-part meshes and builds the pivot hierarchy."""

    def __init__(self, name, mount, elev):
        self.name = name
        self.mount = Vector(mount)
        self.elev = Vector(elev)
        self.parts = {'base': {}, 'traverse': {}, 'elevate': {}}
        self.mats = {}
        self.points = []
        self.extras = {}

    def mat(self, key, material, size=1024):
        self.mats[key] = (material, size)

    def add(self, part, key, *objs):
        lst = self.parts[part].setdefault(key, [])
        for o in objs:
            if isinstance(o, (list, tuple)):
                lst.extend(o)
            else:
                lst.append(o)

    def point(self, name, part, loc, **props):
        self.points.append((name, part, Vector(loc), props))

    def build(self, lod_ratio=0.25):
        R = Matrix.Rotation(math.pi / 2, 4, 'Z')
        R3 = R.to_3x3()
        mount_f = R3 @ self.mount
        elev_f = R3 @ self.elev
        pivot_f = {'base': Vector((0, 0, 0)), 'traverse': mount_f, 'elevate': elev_f}
        final = {}
        order = ['base', 'traverse', 'elevate']
        for key, (material, size) in self.mats.items():
            pieces = []
            for pi, part in enumerate(order):
                objs = self.parts[part].get(key)
                if not objs:
                    continue
                ob = W.join(f'{part}_{key}_tmp', objs)
                me = ob.data
                attr = me.attributes.new('part_id', 'INT', 'FACE')
                attr.data.foreach_set('value', [pi] * len(me.polygons))
                pieces.append((pi, ob))
            if not pieces:
                continue
            atlas = W.join(f'atlas_{key}', [p[1] for p in pieces]) if len(pieces) > 1 else pieces[0][1]
            W.shade_smooth(atlas, 40)
            W.assign(atlas, material)
            W.select_only(atlas)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.004)
            bpy.ops.object.mode_set(mode='OBJECT')
            P.bake(atlas, size=size, name=f'{self.name}_{key}')
            for pi, _ in pieces:
                part = order[pi]
                ob = atlas.copy()
                ob.data = atlas.data.copy()
                bpy.context.scene.collection.objects.link(ob)
                bm = bmesh.new()
                bm.from_mesh(ob.data)
                lay = bm.faces.layers.int.get('part_id')
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != pi], context='FACES')
                bm.to_mesh(ob.data)
                bm.free()
                ob.data.attributes.remove(ob.data.attributes['part_id'])
                ob.name = f'{part}_{key}'
                ob.data.name = ob.name
                final.setdefault(part, []).append(ob)
            bpy.data.objects.remove(atlas, do_unlink=True)
        # hierarchy
        mp = W.empty('MOUNT_PIVOT', mount_f)
        ep = W.empty('ELEV_PIVOT', elev_f - mount_f, parent=mp)
        parents = {'base': None, 'traverse': mp, 'elevate': ep}
        for k, v in self.extras.items():
            mp[k] = v
        export = [mp, ep]
        for part, obs in final.items():
            for ob in obs:
                ob.data.transform(Matrix.Translation(-pivot_f[part]) @ R)
                ob.matrix_world = Matrix.Identity(4)
                if parents[part]:
                    ob.parent = parents[part]
                ob.location = (0, 0, 0)
                lod = ob.copy()
                lod.data = ob.data.copy()
                lod.name = f'{ob.name}_lod1'
                lod.data.name = lod.name
                bpy.context.scene.collection.objects.link(lod)
                lod.parent = ob.parent
                W.decimate(lod, lod_ratio)
                export += [ob, lod]
        for name, part, loc, props in self.points:
            e = W.empty(name, R3 @ loc - pivot_f[part], parent=parents[part])
            for k, v in props.items():
                e[k] = v
            export.append(e)
        os.makedirs(OUT, exist_ok=True)
        path = os.path.join(OUT, f'{self.name}.glb')
        for o in bpy.context.scene.objects:
            o.select_set(False)
        for o in export:
            o.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
            export_image_format='JPEG', export_jpeg_quality=86, export_yup=True,
        )
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export if o.type == 'MESH' and not o.name.endswith('_lod1'))
        print('EXPORTED', self.name, tris, 'tris', os.path.getsize(path), 'bytes')


def place(objs, off, rot_y=0.0):
    """Moves gun-local parts into the build frame (optionally pitched about Y first)."""
    M = Matrix.Translation(Vector(off)) @ Matrix.Rotation(rot_y, 4, 'Y')
    bpy.context.view_layer.update()  # matrix_world is stale after setting location/rotation
    for o in objs:
        o.matrix_world = M @ o.matrix_world
    return objs


def ring_xy(name, R, r, a0, a1, center, segs=24, tube=8):
    """Horizontal torus arc (XY plane) about `center`, angles in degrees from +X towards +Y."""
    ob = W.torus_arc(name, R, r, math.radians(-a1), math.radians(-a0), (0, 0, 0), segs=segs, tube=tube)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    ob.location = center
    return ob


def ring_yz(name, R, r, center, segs=24, tube=8):
    """Full torus in the YZ plane (axis X), e.g. a clamp ring round a barrel."""
    ob = W.torus_arc(name, R, r, 0, 2 * math.pi, (0, 0, 0), segs=segs, tube=tube)
    ob.rotation_euler = (0, 0, math.pi / 2)
    ob.location = center
    return ob


def ring_xz(name, R, r, center, segs=24, tube=8):
    """Full torus in the XZ plane (axis Y), e.g. a handwheel facing sideways."""
    ob = W.torus_arc(name, R, r, 0, 2 * math.pi, center, segs=segs, tube=tube)
    return ob


def handwheel(name, center, R, axis='Y', spokes=4, r=0.006, handle=True):
    """Handwheel with spokes and a crank handle, axis along Y or X."""
    parts = []
    c = Vector(center)
    rim = W.torus_arc(f'{name}_rim', R, r, 0, 2 * math.pi, (0, 0, 0), segs=28, tube=8)
    hub = W.cyl(f'{name}_hub', r * 2.2, r * 4, (0, 0, 0), axis='Y', segs=12)
    parts += [rim, hub]
    for i in range(spokes):
        a = 2 * math.pi * i / spokes + math.pi / 4
        parts.append(W.rod(f'{name}_sp{i}', (0, 0, 0), (R * math.cos(a), 0, R * math.sin(a)), r * 0.6, segs=6))
    if handle:
        parts.append(W.rod(f'{name}_h', (R, 0, 0), (R, -0.05, 0), r * 1.1, segs=8))
        parts.append(W.cyl(f'{name}_hk', r * 1.8, 0.04, (R, -0.06, 0), axis='Y', segs=10))
    bpy.context.view_layer.update()
    if axis == 'X':
        for p in parts:
            p.matrix_world = Matrix.Rotation(-math.pi / 2, 4, 'Z') @ p.matrix_world
    bpy.context.view_layer.update()
    for p in parts:
        p.matrix_world = Matrix.Translation(c) @ p.matrix_world
    return parts


def tube_path(name, pts, r, segs=10):
    """Tube following a smooth path through 3D points (hoses, belts' stiff parts)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_endpoint_u = True
    sp.order_u = 3
    cu.bevel_depth = r
    cu.bevel_resolution = 2
    cu.resolution_u = 6
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    W.select_only(ob)
    bpy.ops.object.convert(target='MESH')
    return bpy.context.view_layer.objects.active


def sample_path(pts, step):
    """Points every `step` metres along a polyline smoothed with a Catmull-Rom spline, with tangents."""
    pts = [Vector(p) for p in pts]
    dense = []
    for i in range(len(pts) - 1):
        p0 = pts[max(0, i - 1)]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[min(len(pts) - 1, i + 2)]
        for k in range(12):
            t = k / 12
            t2, t3 = t * t, t * t * t
            dense.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    dense.append(pts[-1])
    out = []
    acc = 0.0
    nxt = 0.0
    for a, b in zip(dense, dense[1:]):
        seg = (b - a).length
        while nxt <= acc + seg and seg > 0:
            t = (nxt - acc) / seg
            out.append((a.lerp(b, t), (b - a).normalized()))
            nxt += step
        acc += seg
    return out


def ribbon(name, pts, axis, width, thick=0.0016, step=0.01):
    """A flat belt following `pts`: its width runs along `axis` (the cartridge axis), its length along the path."""
    axis = Vector(axis).normalized()
    sm = sample_path(pts, step)
    bm = bmesh.new()
    rows = []
    for p, t in sm:
        nrm = t.cross(axis).normalized() * (thick / 2)
        a = axis * (width / 2)
        rows.append([bm.verts.new(p + a + nrm), bm.verts.new(p - a + nrm), bm.verts.new(p - a - nrm), bm.verts.new(p + a - nrm)])
    for r0, r1 in zip(rows, rows[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.faces.new(list(reversed(rows[0])))
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def cartridge(name, base, axis, case_len, case_r, bullet_len, bullet_r, neck=0.6, segs=8, rim=1.05):
    """Rifle or cannon cartridge lying along `axis` with its base at `base`: (case, bullet) objects."""
    cl, cr = case_len, case_r
    case = W.lathe(f'{name}_c', [(0, 0), (0, cr * rim), (cl * 0.04, cr * rim), (cl * 0.05, cr * 0.9), (cl * 0.08, cr), (cl * 0.78, cr * 0.97),
                                 (cl * 0.86, cr * neck), (cl, cr * neck), (cl, 0)], segs=segs)
    bl, br = bullet_len, bullet_r
    bullet = W.lathe(f'{name}_b', [(cl - bl * 0.25, 0), (cl - bl * 0.25, br), (cl + bl * 0.3, br), (cl + bl * 0.6, br * 0.75), (cl + bl * 0.75, br * 0.45), (cl + bl * 0.75, 0)], segs=segs)
    M = Matrix.Translation(Vector(base)) @ Vector((1, 0, 0)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4()
    for o in (case, bullet):
        o.matrix_world = M @ o.matrix_world
    return case, bullet


def belt_rounds(prefix, pts, axis, pitch, case_len, case_r, bullet_len, bullet_r, back=0.0):
    """Cartridges along a belt path: bases `back` behind the path along -axis. Returns (cases, bullets)."""
    cases, bullets = [], []
    ax = Vector(axis).normalized()
    for i, (p, t) in enumerate(sample_path(pts, pitch)):
        c, b = cartridge(f'{prefix}{i}', p - ax * back, ax, case_len, case_r, bullet_len, bullet_r)
        cases.append(c)
        bullets.append(b)
    return cases, bullets


def foot(name, loc, size=(0.08, 0.05, 0.012), spike=True):
    """Leg shoe: plate on the ground with a short spike."""
    parts = [W.box(name, size, (loc[0], loc[1], size[2] / 2), bevel=0.003)]
    if spike:
        parts.append(W.lathe(f'{name}_spk', [(0, 0), (0, 0.009), (-0.04, 0.0)], segs=8, axis='Z'))
        parts[-1].location = (loc[0], loc[1], 0.0)
    return parts


def ammo_box(name, center, size, handle_axis='X', lid=True):
    """Steel ammunition box: body, lid with rim, hinges, carrying handle, latch."""
    cx, cy, cz = center
    sx, sy, sz = size
    parts = [W.box(f'{name}_body', (sx, sy, sz), (cx, cy, cz), bevel=0.004)]
    if lid:
        parts.append(W.box(f'{name}_lid', (sx + 0.006, sy + 0.006, 0.018), (cx, cy, cz + sz / 2 - 0.006), bevel=0.003))
    if handle_axis == 'X':
        parts.append(W.torus_arc(f'{name}_handle', sx * 0.22, 0.004, 0, math.pi, (cx, cy, cz + sz / 2 + 0.004), segs=12, tube=6))
    else:
        h = W.torus_arc(f'{name}_handle', sy * 0.3, 0.004, 0, math.pi, (0, 0, 0), segs=12, tube=6)
        h.rotation_euler = (0, 0, math.pi / 2)
        h.location = (cx, cy, cz + sz / 2 + 0.004)
        parts.append(h)
    parts.append(W.box(f'{name}_latch', (0.03, 0.006, 0.03), (cx, cy - sy / 2 - 0.004, cz + sz / 2 - 0.02), bevel=0.002))
    for s in (-1, 1):
        parts.append(W.box(f'{name}_rib{s}', (0.008, sy + 0.004, sz - 0.04), (cx + s * sx * 0.3, cy, cz - 0.01), bevel=0.002))
    return parts


def rivets(name, pts, r=0.004, axis='Y'):
    out = []
    for i, p in enumerate(pts):
        out.append(W.sphere(f'{name}{i}', r, p, segs=8))
        out[-1].scale = (1, 1, 1)
    return out


# ------------------------------------------------------------------------------------------------
# ckm wz. 30: the Polish heavy machine gun. A licence development (Colt, from 1930) of the Browning M1917:
# recoil-operated, WATER-COOLED (smooth cylindrical water jacket round the barrel, filler plug on top, drain plug
# underneath, steam tube with the condenser hose), 7.92 x 57 mm, fed from the LEFT by a fabric belt, spade
# grips with the thumb trigger on the back plate, rear leaf sight on the top cover. Gun 13.6 kg, about 1.2 m
# long (longer barrel than the M1917). It sits on the tripod wz. 30 (low Browning-type tripod: two front legs,
# one long rear leg, the pintle head, the traversing arc behind the pintle and the elevating screw with its
# handwheel under the rear of the receiver). Assumptions: the front sight is on the rear of the water jacket as
# on the M1917A1 family; Polish sources give 330-round fabric belts for the wz. 30 - the box is sized for one
# belt and the game uses its own magazine figure (250). The anti-aircraft adaptor of the tripod is not fitted.
# ------------------------------------------------------------------------------------------------
def ckm_wz30():
    W.reset()
    rig = Rig('ckm_wz30', (0, 0, 0), (0, 0, 0.40))
    gun, wood, ammo_c, ammo_b, belt, stand, boxp, trav = [], [], [], [], [], [], [], []
    ZS = 0.085  # sight line above the bore (gun-local)
    # --- gun, gun-local (bore along +X at z = 0, front of the receiver at x = 0) ---
    gun.append(W.box('receiver', (0.330, 0.066, 0.110), (-0.165, 0, -0.018), bevel=0.003))
    gun.append(W.box('cover', (0.250, 0.068, 0.012), (-0.205, 0, 0.043), bevel=0.003))
    gun.append(W.cyl('cover_hinge', 0.007, 0.07, (-0.078, 0, 0.044), axis='Y', segs=12))
    gun.append(W.box('cover_latch', (0.018, 0.040, 0.010), (-0.323, 0, 0.050), bevel=0.002))
    gun.append(W.box('feed_block', (0.060, 0.082, 0.034), (-0.046, 0, 0.034), bevel=0.003))
    gun.append(W.box('feed_lever', (0.090, 0.012, 0.008), (-0.100, 0, 0.053), bevel=0.002))
    gun.append(W.box('backplate', (0.016, 0.074, 0.118), (-0.338, 0, -0.018), bevel=0.003))
    gun += rivets('rv_l', [(-0.30 + 0.06 * i, 0.034, -0.05) for i in range(5)], 0.0035) + rivets('rv_r', [(-0.30 + 0.06 * i, -0.034, -0.05) for i in range(5)], 0.0035)
    gun.append(W.box('trunnion_block', (0.060, 0.074, 0.120), (0.022, 0, -0.012), bevel=0.004))
    gun.append(W.lathe('jacket', [(0.050, 0), (0.050, 0.040), (0.056, 0.0495), (0.072, 0.0495), (0.076, 0.0478), (0.668, 0.0478),
                                  (0.672, 0.0495), (0.700, 0.0495), (0.712, 0.036), (0.720, 0.030), (0.720, 0)], segs=36))
    gun.append(W.lathe('muzzle_gland', [(0.718, 0), (0.718, 0.024), (0.760, 0.022), (0.765, 0.018), (0.800, 0.017), (0.812, 0.020), (0.840, 0.020), (0.842, 0.012), (0.842, 0)], segs=24))
    gun.append(W.cyl('filler', 0.013, 0.016, (0.640, 0, 0.054), axis='Z', segs=14, bevel=0.001))
    gun.append(W.cyl('drain', 0.010, 0.012, (0.100, 0, -0.053), axis='Z', segs=12))
    gun.append(W.rod('steam_tube', (0.650, 0.030, -0.032), (0.655, 0.066, -0.058), 0.0075, segs=10))
    gun.append(W.cyl('steam_nipple', 0.010, 0.020, (0.655, 0.070, -0.062), axis='Y', segs=12))
    # Cocking handle on the right, spade grips with the thumb trigger
    gun.append(W.rod('cock_stem', (-0.130, -0.033, -0.010), (-0.130, -0.058, -0.010), 0.005, segs=10))
    gun.append(W.sphere('cock_knob', 0.010, (-0.130, -0.064, -0.010), segs=12))
    for s in (-1, 1):
        gun.append(W.rod(f'grip_arm_t{s}', (-0.346, s * 0.030, 0.022), (-0.400, s * 0.042, 0.024), 0.0065, segs=10))
        gun.append(W.rod(f'grip_arm_b{s}', (-0.346, s * 0.030, -0.060), (-0.400, s * 0.042, -0.062), 0.0065, segs=10))
        wood.append(W.lathe(f'grip{s}', [(-0.066, 0), (-0.066, 0.0125), (-0.050, 0.0150), (0.010, 0.0150), (0.028, 0.0125), (0.028, 0)], segs=14, axis='Z'))
        wood[-1].location = (-0.402, s * 0.042, 0.0)
    gun.append(W.box('trigger', (0.020, 0.030, 0.008), (-0.356, 0, 0.032), bevel=0.002, rot=(0, math.radians(20), 0)))
    # Sights: rear leaf (raised) on the cover with protecting ears, front blade on the jacket rear band
    gun.append(WP.prism('rs_base', [(-0.290, 0.049), (-0.240, 0.049), (-0.240, 0.055), (-0.290, 0.055)], -0.012, 0.012, 'Y', bevel=0.001))
    gun.append(WP.notch_plate('rs_leaf', -0.268, 0.003, 0.020, 0.054, ZS, 'V', half=0.003, depth=0.0025))
    for s in (-1, 1):
        gun.append(W.box(f'rs_ear{s}', (0.030, 0.004, 0.030), (-0.266, s * 0.014, 0.066), bevel=0.0012))
    gun.append(WP.prism('fs_base', [(0.054, 0.046), (0.078, 0.046), (0.074, 0.060), (0.058, 0.060)], -0.008, 0.008, 'Y', bevel=0.001))
    gun.append(WP.barleycorn('fs_blade', 0.066, 0.003, 0.005, 0.058, ZS, shoulder=ZS - 0.005))
    # Trunnion bracket and pin (the elevation axis) under the front of the receiver
    gun.append(W.box('trunnion_lug', (0.040, 0.040, 0.034), (-0.030, 0, -0.082), bevel=0.003))
    gun.append(W.cyl('trunnion_pin', 0.009, 0.104, (-0.030, 0, -0.095), axis='Y', segs=14))
    # Elevating screw hanging from the rear of the receiver (slides through the nut on the traversing slider)
    gun.append(W.box('screw_lug', (0.030, 0.030, 0.020), (-0.300, 0, -0.082), bevel=0.002))
    gun.append(W.cyl('elev_screw', 0.0095, 0.190, (-0.300, 0, -0.180), axis='Z', segs=12))
    OFF = (0.030, 0, 0.495)
    place(gun + wood, OFF)
    # --- traversing part: pintle yoke, pintle, T&E slider, belt box and belt ---
    for s in (-1, 1):
        trav.append(W.box(f'yoke{s}', (0.040, 0.010, 0.060), (0.0, s * 0.047, 0.385), bevel=0.002))
    trav.append(W.box('yoke_base', (0.050, 0.104, 0.016), (0.0, 0, 0.352), bevel=0.003))
    trav.append(W.cyl('pintle', 0.018, 0.090, (0.0, 0, 0.300), axis='Z', segs=16))
    trav.append(W.box('te_slider', (0.050, 0.040, 0.034), (-0.270, 0, 0.258), bevel=0.003))
    trav.append(W.box('te_body', (0.050, 0.050, 0.060), (-0.270, 0, 0.300), bevel=0.004))
    trav += handwheel('te_wheel', (-0.270, -0.062, 0.300), 0.040, spokes=3, r=0.005)
    trav.append(W.cyl('te_clamp', 0.006, 0.05, (-0.270, 0.040, 0.262), axis='Y', segs=8))
    boxp += ammo_box('box', (-0.06, 0.40, 0.11), (0.30, 0.11, 0.22), handle_axis='X')
    bp = [(-0.04, 0.40, 0.17), (-0.04, 0.40, 0.25), (-0.035, 0.34, 0.38), (-0.025, 0.20, 0.49), (-0.018, 0.08, 0.525), (-0.016, 0.040, 0.528)]
    belt.append(ribbon('belt', bp, (1, 0, 0), 0.070, step=0.008))
    c, b = belt_rounds('rd', bp[1:], (1, 0, 0), 0.0195, 0.057, 0.0060, 0.030, 0.0041, back=0.035)
    ammo_c += c
    ammo_b += b
    # empty belt leaving on the right
    eb = [(-0.016, -0.040, 0.528), (-0.020, -0.080, 0.505), (-0.028, -0.110, 0.430), (-0.035, -0.118, 0.330)]
    belt.append(ribbon('belt_empty', eb, (1, 0, 0), 0.070, step=0.008))
    # --- fixed tripod ---
    stand.append(W.cyl('head', 0.036, 0.085, (0, 0, 0.255), axis='Z', segs=20, bevel=0.002))
    stand.append(W.cyl('head_clamp', 0.008, 0.05, (0.0, -0.040, 0.280), axis='Y', segs=10))
    stand.append(W.box('head_lugs', (0.10, 0.12, 0.05), (0.0, 0, 0.225), bevel=0.006))
    legs = [((0.04, 0.050, 0.225), (0.62, 0.46, 0.012)), ((0.04, -0.050, 0.225), (0.62, -0.46, 0.012)), ((-0.05, 0, 0.225), (-1.02, 0, 0.012))]
    for i, (a, b2) in enumerate(legs):
        stand.append(W.rod(f'leg{i}', a, b2, 0.016, segs=12))
        stand.append(W.rod(f'leg_sleeve{i}', a, Vector(a).lerp(Vector(b2), 0.25), 0.021, segs=12))
        stand += foot(f'shoe{i}', b2)
    stand.append(W.rod('leg_brace', (0.33, 0.25, 0.115), (0.33, -0.25, 0.115), 0.008, segs=8))
    stand.append(ring_xy('trav_arc', 0.270, 0.008, 140, 220, (0, 0, 0.245), segs=20, tube=8))
    for a in (145, 215):
        x, y = 0.27 * math.cos(math.radians(a)), 0.27 * math.sin(math.radians(a))
        stand.append(W.rod(f'arc_stay{a}', (x, y, 0.245), (-0.30, 0, 0.170), 0.006, segs=8))
    stand.append(W.box('arc_dial', (0.012, 0.18, 0.006), (-0.272, 0, 0.255), bevel=0.001))
    # --- materials and parts ---
    rig.mat('steel', P.blued_steel('wz30_steel', blue=(0.045, 0.048, 0.056), wear=1.0, rough=0.55), 1024)
    rig.mat('paint', P.army_paint('wz30_paint', KHAKI_PL, dirt=0.7), 1024)
    rig.mat('wood', P.gun_wood('wz30_wood', light=(0.17, 0.085, 0.032), dark=(0.06, 0.026, 0.009)), 256)
    rig.mat('belt', P.webbing('wz30_belt', (0.30, 0.25, 0.15)), 512)
    rig.mat('brass', P.brass('wz30_brass'), 256)
    rig.add('elevate', 'steel', gun)
    rig.add('elevate', 'wood', wood)
    rig.add('traverse', 'steel', trav)
    rig.add('traverse', 'paint', boxp)
    rig.add('traverse', 'belt', belt)
    rig.add('traverse', 'brass', ammo_c)
    rig.add('traverse', 'brass', ammo_b)
    rig.add('base', 'paint', stand)
    g = lambda p: tuple(Vector(p) + Vector(OFF))  # noqa: E731
    rig.point('MUZZLE', 'elevate', g((0.842, 0, 0)))
    rig.point('SIGHT_EYE', 'elevate', g((-0.560, 0, ZS)))
    rig.point('SIGHT_FRONT', 'elevate', g((0.066, 0, ZS)))
    rig.point('FEED', 'elevate', g((-0.046, 0.040, 0.034)))
    rig.point('GRIP_L', 'elevate', g((-0.402, 0.042, -0.020)))
    rig.point('GRIP_R', 'elevate', g((-0.402, -0.042, -0.020)))
    rig.point('GUNNER', 'traverse', (-0.95, 0, 0.0), pose='sit', role='gunner')
    rig.point('CREW_1', 'traverse', (-0.25, 0.70, 0.0), pose='kneel', role='loader')
    rig.extras = {'traverseMin': -35.0, 'traverseMax': 35.0, 'elevMin': -12.0, 'elevMax': 15.0, 'name': 'ckm wz. 30'}
    rig.build()


# ------------------------------------------------------------------------------------------------
# ckm wz. 08: the Maxim MG 08 in Polish service (ex-German guns, re-chambered/kept in 7.92 x 57 mm), on the
# sledge mount (Schlitten 08) in its medium firing position. Recoil-operated toggle lock, the big water jacket
# (about 4 l) with the filler cap on top and the steam tube to the condenser can, the conical muzzle booster
# (Ruckstossverstarker), the right-side crank handle and the fusee spring box on the left, two spade grips with the
# thumb trigger and safety, the tangent rear sight on the cover and the barleycorn on the jacket front. Fed from the
# RIGHT by a 250-round fabric belt from its box; the empty belt leaves on the left. The sledge: two runners and
# cross bars, the column and the head with the traversing arc and the elevating screw (Richtmaschine).
# ------------------------------------------------------------------------------------------------
def ckm_wz08():
    W.reset()
    rig = Rig('ckm_wz08', (0, 0, 0), (0, 0, 0.45))
    gun, wood, ammo_c, ammo_b, belt, sled, boxp, trav, hose = [], [], [], [], [], [], [], [], []
    ZS = 0.092
    gun.append(W.box('receiver', (0.380, 0.096, 0.140), (-0.190, 0, -0.015), bevel=0.004))
    gun.append(W.box('cover', (0.300, 0.098, 0.012), (-0.210, 0, 0.061), bevel=0.003))
    gun.append(W.box('fusee_box', (0.110, 0.022, 0.060), (-0.300, 0.058, -0.020), bevel=0.004))
    gun.append(W.box('feed_block', (0.060, 0.170, 0.050), (-0.060, 0, 0.028), bevel=0.004))
    gun.append(W.box('rear_plate', (0.018, 0.100, 0.130), (-0.389, 0, -0.015), bevel=0.003))
    gun += rivets('rv_l', [(-0.36 + 0.07 * i, 0.049, -0.065) for i in range(5)], 0.004) + rivets('rv_r', [(-0.36 + 0.07 * i, -0.049, -0.065) for i in range(5)], 0.004)
    # crank handle on the right (resting, pointing back and down) with its roller
    gun.append(W.cyl('crank_hub', 0.016, 0.014, (-0.300, -0.056, 0.000), axis='Y', segs=14))
    gun.append(W.rod('crank_arm', (-0.300, -0.064, 0.000), (-0.250, -0.064, -0.070), 0.008, segs=10))
    gun.append(W.cyl('crank_roller', 0.012, 0.016, (-0.250, -0.070, -0.070), axis='Y', segs=12))
    # water jacket, filler, steam tube, muzzle booster
    gun.append(W.lathe('jacket', [(0.000, 0), (0.000, 0.050), (0.010, 0.0595), (0.040, 0.0595), (0.044, 0.0580), (0.640, 0.0580),
                                  (0.644, 0.0595), (0.670, 0.0595), (0.680, 0.040), (0.680, 0)], segs=40))
    gun.append(W.cyl('filler', 0.016, 0.020, (0.600, 0, 0.066), axis='Z', segs=14, bevel=0.0015))
    gun.append(W.cyl('drain', 0.011, 0.014, (0.060, 0, -0.064), axis='Z', segs=12))
    gun.append(W.rod('steam_tube', (0.620, 0.040, -0.040), (0.640, 0.075, -0.068), 0.008, segs=10))
    gun.append(W.lathe('booster', [(0.676, 0), (0.676, 0.030), (0.700, 0.030), (0.700, 0.026), (0.760, 0.028), (0.800, 0.040), (0.816, 0.040), (0.820, 0.034), (0.820, 0.010), (0.812, 0.009), (0.812, 0)], segs=28))
    # spade grips and trigger
    for s in (-1, 1):
        gun.append(W.rod(f'grip_arm_t{s}', (-0.398, s * 0.036, 0.030), (-0.450, s * 0.046, 0.032), 0.0070, segs=10))
        gun.append(W.rod(f'grip_arm_b{s}', (-0.398, s * 0.036, -0.062), (-0.450, s * 0.046, -0.064), 0.0070, segs=10))
        wood.append(W.lathe(f'grip{s}', [(-0.074, 0), (-0.074, 0.0135), (-0.058, 0.0160), (0.018, 0.0160), (0.036, 0.0135), (0.036, 0)], segs=14, axis='Z'))
        wood[-1].location = (-0.452, s * 0.046, 0.0)
    gun.append(W.box('trigger', (0.040, 0.024, 0.010), (-0.418, 0, 0.040), bevel=0.002, rot=(0, math.radians(15), 0)))
    gun.append(W.box('safety', (0.012, 0.030, 0.006), (-0.405, 0, 0.052), bevel=0.0015))
    # sights: tangent leaf on the cover, barleycorn on the jacket front
    gun.append(WP.prism('rs_base', [(-0.250, 0.067), (-0.190, 0.067), (-0.190, 0.073), (-0.250, 0.073)], -0.014, 0.014, 'Y', bevel=0.001))
    gun.append(WP.notch_plate('rs_leaf', -0.225, 0.003, 0.022, 0.072, ZS, 'V', half=0.003, depth=0.0025))
    gun.append(W.box('rs_slider', (0.010, 0.026, 0.006), (-0.2235, 0, 0.082), bevel=0.001))
    gun.append(WP.prism('fs_base', [(0.632, 0.056), (0.660, 0.056), (0.655, 0.072), (0.637, 0.072)], -0.009, 0.009, 'Y', bevel=0.001))
    gun.append(WP.barleycorn('fs_blade', 0.646, 0.003, 0.005, 0.070, ZS, shoulder=ZS - 0.005))
    # trunnion and elevating screw
    gun.append(W.box('trunnion_lug', (0.050, 0.050, 0.040), (0.030, 0, -0.080), bevel=0.003))
    gun.append(W.cyl('trunnion_pin', 0.010, 0.130, (0.030, 0, -0.100), axis='Y', segs=14))
    gun.append(W.box('screw_lug', (0.034, 0.034, 0.020), (-0.320, 0, -0.092), bevel=0.002))
    gun.append(W.cyl('elev_screw', 0.011, 0.200, (-0.320, 0, -0.190), axis='Z', segs=12))
    OFF = (-0.030, 0, 0.550)
    place(gun + wood, OFF)
    # --- traversing: sledge head (cradle yoke), traverse slider with handwheel, belt box, belt, condenser hose and can ---
    for s in (-1, 1):
        trav.append(W.box(f'yoke{s}', (0.060, 0.012, 0.080), (0.0, s * 0.071, 0.430), bevel=0.003))
    trav.append(W.box('yoke_base', (0.080, 0.154, 0.020), (0.0, 0, 0.385), bevel=0.003))
    trav.append(W.cyl('pintle', 0.024, 0.080, (0.0, 0, 0.340), axis='Z', segs=16))
    trav.append(W.box('slider', (0.060, 0.050, 0.036), (-0.350, 0, 0.318), bevel=0.003))
    trav.append(W.box('nut', (0.050, 0.050, 0.050), (-0.350, 0, 0.360), bevel=0.004))
    trav += handwheel('elev_wheel', (-0.350, -0.070, 0.360), 0.045, spokes=4, r=0.005)
    boxp += ammo_box('box', (-0.10, -0.42, 0.13), (0.32, 0.13, 0.26), handle_axis='X')
    hose.append(tube_path('hose', [(0.610, 0.080, 0.482), (0.62, 0.20, 0.36), (0.55, 0.36, 0.18), (0.40, 0.42, 0.20), (0.30, 0.42, 0.26)], 0.011, segs=10))
    can = [W.cyl('can', 0.085, 0.24, (0.25, 0.42, 0.12), axis='Z', segs=24, bevel=0.003), W.cyl('can_cap', 0.03, 0.02, (0.25, 0.42, 0.25), axis='Z', segs=14)]
    can.append(W.torus_arc('can_handle', 0.05, 0.004, 0, math.pi, (0.25, 0.42, 0.25), segs=12, tube=6))
    bp = [(-0.08, -0.42, 0.20), (-0.08, -0.42, 0.29), (-0.08, -0.34, 0.45), (-0.085, -0.20, 0.565), (-0.09, -0.11, 0.58), (-0.09, -0.085, 0.58)]
    belt.append(ribbon('belt', bp, (1, 0, 0), 0.070, step=0.008))
    c, b = belt_rounds('rd', bp[1:], (1, 0, 0), 0.0200, 0.057, 0.0060, 0.030, 0.0041, back=0.035)
    ammo_c += c
    ammo_b += b
    eb = [(-0.09, 0.085, 0.58), (-0.09, 0.13, 0.555), (-0.095, 0.16, 0.47), (-0.10, 0.165, 0.37)]
    belt.append(ribbon('belt_empty', eb, (1, 0, 0), 0.070, step=0.008))
    # --- fixed sledge: runners turned up at the front, cross bars, column with the socket, traversing arc ---
    for s in (-1, 1):
        y = s * 0.24
        sled.append(WP.prism(f'runner{s}', [(-0.95, 0.0), (0.18, 0.0), (0.30, 0.04), (0.34, 0.10), (0.32, 0.11), (0.27, 0.055), (0.16, 0.014), (-0.95, 0.014)], y - 0.025, y + 0.025, 'Y', bevel=0.002))
        sled.append(W.rod(f'col_front{s}', (0.16, y, 0.014), (0.03, s * 0.04, 0.27), 0.015, segs=10))
        sled.append(W.rod(f'col_rear{s}', (-0.42, y, 0.014), (-0.03, s * 0.04, 0.27), 0.015, segs=10))
        sled.append(W.box(f'rear_grip{s}', (0.12, 0.02, 0.02), (-0.88, y, 0.024), bevel=0.003))
    for x in (-0.88, -0.42, 0.16):
        sled.append(W.box(f'cross{x}', (0.05, 0.50, 0.016), (x, 0, 0.020), bevel=0.003))
    sled.append(W.cyl('socket', 0.036, 0.060, (0, 0, 0.285), axis='Z', segs=20, bevel=0.002))
    sled.append(ring_xy('trav_arc', 0.350, 0.009, 145, 215, (0, 0, 0.300), segs=20, tube=8))
    sled.append(W.rod('arc_stay', (-0.35, 0, 0.300), (-0.42, 0, 0.020), 0.010, segs=8))
    for a in (148, 212):
        x, y = 0.35 * math.cos(math.radians(a)), 0.35 * math.sin(math.radians(a))
        sled.append(W.rod(f'arc_stay{a}', (x, y, 0.300), (-0.42, y * 1.2, 0.020), 0.008, segs=8))
    rig.mat('steel', P.blued_steel('wz08_steel', blue=(0.044, 0.046, 0.052), wear=1.1, rough=0.56), 1024)
    rig.mat('paint', P.army_paint('wz08_paint', KHAKI_PL, dirt=0.8), 1024)
    rig.mat('wood', P.gun_wood('wz08_wood', light=(0.16, 0.080, 0.030), dark=(0.055, 0.024, 0.008)), 256)
    rig.mat('belt', P.webbing('wz08_belt', (0.32, 0.27, 0.17)), 512)
    rig.mat('brass', P.brass('wz08_brass'), 256)
    rig.mat('rubber', P.rubber('wz08_rubber'), 256)
    rig.add('elevate', 'steel', gun)
    rig.add('elevate', 'wood', wood)
    rig.add('traverse', 'steel', trav)
    rig.add('traverse', 'paint', boxp + can)
    rig.add('traverse', 'rubber', hose)
    rig.add('traverse', 'belt', belt)
    rig.add('traverse', 'brass', ammo_c)
    rig.add('traverse', 'brass', ammo_b)
    rig.add('base', 'paint', sled)
    g = lambda p: tuple(Vector(p) + Vector(OFF))  # noqa: E731
    rig.point('MUZZLE', 'elevate', g((0.820, 0, 0)))
    rig.point('SIGHT_EYE', 'elevate', g((-0.520, 0, ZS)))
    rig.point('SIGHT_FRONT', 'elevate', g((0.646, 0, ZS)))
    rig.point('FEED', 'elevate', g((-0.060, -0.085, 0.030)))
    rig.point('GRIP_L', 'elevate', g((-0.452, 0.046, -0.018)))
    rig.point('GRIP_R', 'elevate', g((-0.452, -0.046, -0.018)))
    rig.point('GUNNER', 'traverse', (-1.05, 0, 0.0), pose='sit', role='gunner')
    rig.point('CREW_1', 'traverse', (-0.30, -0.75, 0.0), pose='kneel', role='loader')
    rig.extras = {'traverseMin': -30.0, 'traverseMax': 30.0, 'elevMin': -15.0, 'elevMax': 15.0, 'name': 'ckm wz. 08'}
    rig.build()


# ------------------------------------------------------------------------------------------------
# MG 34 on the Lafette 34 (schweres Maschinengewehr role): the gun of weapons.py (bipod folded, belt drum taken
# off) clamped in the cradle (Wiege) with its recoil buffer, the tripod body with one front leg (with the padded
# carrying cushion) and two rear legs, the traversing bar, the elevating mechanism with its handwheel and the
# trigger mechanism (Abzugseinrichtung) with its own grip at the rear of the cradle. Low position: the gunner lies
# behind it, shouldering the butt. Fed from the LEFT by the metal-link Gurt 34 from the Gurtkasten 34 (300 rounds).
# The MG-Zieleinrichtung 34 optical sight is not fitted (iron sights).
# ------------------------------------------------------------------------------------------------
def mg34_lafette():
    # The gun parts come from the weapons.py builder, captured before its own join/bake/export.
    captured = {}

    def capture(name, wood_parts, metal_parts, moving, points, *a, **k):
        captured.update(stock=wood_parts, metal=metal_parts, sights=k.get('extra', [[None, []]])[0][1], points=points)
    real = WP.finish
    WP.finish = capture
    try:
        WP.mg34()  # resets the scene
    finally:
        WP.finish = real
    rig = Rig('mg34_lafette', (0, 0, 0), (0, 0, 0.315))
    stock = list(captured['stock'])
    metal = [o for o in captured['metal'] if o.name not in ('drum', 'drum_handle')]
    for o in captured['metal']:
        if o.name in ('drum', 'drum_handle'):
            bpy.data.objects.remove(o, do_unlink=True)
    sights = list(captured['sights'])
    gun = metal + sights
    cradle, trav, stand, pad, boxp, links, ammo_c, ammo_b = [], [], [], [], [], [], [], []
    ZS = 0.052
    # Cradle (gun-local, bore +X): side rails, front clamp round the jacket, rear holder, recoil buffer, trigger
    # mechanism with its grip and the connecting rod, pivot bosses
    for s in (-1, 1):
        cradle.append(W.box(f'rail{s}', (0.60, 0.010, 0.030), (0.640, s * 0.030, -0.050), bevel=0.002))
    cradle.append(ring_yz('front_clamp', 0.0255, 0.0045, (0.920, 0, 0), segs=24, tube=8))
    cradle.append(W.box('front_post', (0.024, 0.040, 0.040), (0.920, 0, -0.042), bevel=0.003))
    cradle.append(W.box('rear_holder', (0.050, 0.050, 0.030), (0.380, 0, -0.040), bevel=0.003))
    cradle.append(W.lathe('buffer', [(0.420, 0), (0.420, 0.020), (0.430, 0.022), (0.760, 0.022), (0.770, 0.018), (0.770, 0)], segs=18))
    for o in cradle[-1:]:
        o.location = (0, 0, -0.080)
    cradle.append(W.box('pivot_boss', (0.050, 0.090, 0.040), (0.620, 0, -0.085), bevel=0.004))
    cradle.append(W.cyl('pivot_pin', 0.010, 0.110, (0.620, 0, -0.085), axis='Y', segs=12))
    cradle.append(W.box('trigger_housing', (0.080, 0.040, 0.040), (0.280, 0, -0.110), bevel=0.004))
    cradle.append(W.rod('trigger_rod', (0.300, 0, -0.095), (0.350, 0, -0.045), 0.004, segs=8))
    cradle.append(W.box('trigger_lever', (0.008, 0.012, 0.032), (0.268, 0, -0.142), bevel=0.0015, rot=(0, math.radians(-15), 0)))
    grip = [W.loft_path('lafette_grip', [(0.250, -0.125, 0.034, 0.028), (0.244, -0.160, 0.038, 0.031), (0.236, -0.200, 0.038, 0.030), (0.232, -0.215, 0.032, 0.026)], ring=16, power=2.6)]
    cradle.append(W.box('screw_lug', (0.030, 0.030, 0.024), (0.340, 0, -0.068), bevel=0.002))
    cradle.append(W.cyl('elev_screw', 0.010, 0.180, (0.340, 0, -0.160), axis='Z', segs=12))
    OFF = (-0.620, 0, 0.400)
    place(gun + stock + cradle + grip, OFF)
    # Traversing: pivot block, yoke, elevating mechanism body on the traverse slider, handwheel; Gurtkasten and belt
    trav.append(W.cyl('pivot_block', 0.040, 0.060, (0, 0, 0.250), axis='Z', segs=18, bevel=0.002))
    for s in (-1, 1):
        trav.append(W.box(f'yoke{s}', (0.050, 0.010, 0.060), (0.0, s * 0.052, 0.300), bevel=0.002))
    trav.append(W.box('yoke_base', (0.060, 0.114, 0.014), (0.0, 0, 0.276), bevel=0.003))
    trav.append(W.rod('te_arm', (0, 0, 0.240), (-0.28, 0, 0.215), 0.010, segs=10))
    trav.append(W.box('te_slider', (0.040, 0.040, 0.030), (-0.280, 0, 0.205), bevel=0.003))
    trav.append(W.box('te_body', (0.040, 0.044, 0.060), (-0.280, 0, 0.245), bevel=0.004))
    trav += handwheel('elev_wheel', (-0.280, -0.055, 0.250), 0.038, spokes=3, r=0.0045)
    boxp += ammo_box('gurtkasten', (-0.10, 0.34, 0.10), (0.28, 0.10, 0.20), handle_axis='X')
    bp = [(-0.10, 0.34, 0.16), (-0.10, 0.34, 0.24), (-0.11, 0.27, 0.35), (-0.12, 0.15, 0.405), (-0.13, 0.085, 0.414), (-0.13, 0.060, 0.414)]
    c, b = belt_rounds('rd', bp[1:], (1, 0, 0), 0.0215, 0.057, 0.0060, 0.030, 0.0041, back=0.040)
    ammo_c += c
    ammo_b += b
    # Gurt 34 links: a sheet-steel band round each case (two loops) joined by the coil
    for i, (p, t) in enumerate(sample_path(bp[1:], 0.0215)):
        for dx in (-0.024, 0.006):
            links.append(W.lathe(f'lk{i}_{dx}', [(-0.006, 0.0068), (0.006, 0.0068)], segs=8, closed=False))
            links[-1].location = p + Vector((dx, 0, 0))
        links.append(W.cyl(f'lc{i}', 0.0025, 0.012, tuple(p + Vector((-0.009, 0, 0)) + t * 0.0105), axis='X', segs=6))
    eb = [(-0.13, -0.060, 0.414), (-0.13, -0.10, 0.39), (-0.135, -0.12, 0.32)]
    for i, (p, t) in enumerate(sample_path(eb, 0.0215)):
        for dx in (-0.024, 0.006):
            links.append(W.lathe(f'le{i}_{dx}', [(-0.006, 0.0068), (0.006, 0.0068)], segs=8, closed=False))
            links[-1].location = p + Vector((dx, 0, 0))
    # Fixed tripod: body, front leg with the carrying cushion, two rear legs (telescopic), traversing bar
    stand.append(W.box('body', (0.140, 0.110, 0.060), (0.0, 0, 0.205), bevel=0.008))
    stand.append(W.cyl('socket', 0.046, 0.030, (0, 0, 0.232), axis='Z', segs=18, bevel=0.002))
    legs = [((0.06, 0, 0.200), (0.88, 0, 0.012)), ((-0.05, 0.045, 0.200), (-0.58, 0.44, 0.012)), ((-0.05, -0.045, 0.200), (-0.58, -0.44, 0.012))]
    for i, (a, b2) in enumerate(legs):
        stand.append(W.rod(f'leg{i}', a, b2, 0.0135, segs=12))
        stand.append(W.rod(f'leg_outer{i}', a, Vector(a).lerp(Vector(b2), 0.55), 0.0175, segs=12))
        stand.append(W.cyl(f'leg_clamp{i}', 0.022, 0.022, tuple(Vector(a).lerp(Vector(b2), 0.55)), axis='Z', segs=12))
        stand += foot(f'shoe{i}', b2, size=(0.07, 0.06, 0.010))
    pad.append(W.box('cushion', (0.30, 0.10, 0.045), (0.36, 0, 0.140), bevel=0.018, rot=(0, math.radians(14), 0)))
    stand.append(ring_xy('trav_bar', 0.280, 0.007, 140, 220, (0, 0, 0.190), segs=20, tube=8))
    for a in (142, 218):
        x, y = 0.28 * math.cos(math.radians(a)), 0.28 * math.sin(math.radians(a))
        stand.append(W.rod(f'bar_stay{a}', (x, y, 0.190), (x * 1.15, y * 1.35, 0.15), 0.006, segs=8))
    rig.mat('steel', P.blued_steel('mg34_steel', blue=(0.038, 0.040, 0.045), wear=0.9, rough=0.58), 1024)
    rig.mat('bakelite', P.bakelite('mg34_bakelite'), 512)
    rig.mat('paint', P.army_paint('lafette_paint', GREY_DE, dirt=0.6), 1024)
    rig.mat('pad', P.webbing('lafette_pad', (0.16, 0.13, 0.08)), 256)
    rig.mat('brass', P.brass('mg34_brass'), 256)
    rig.mat('links', P.blued_steel('mg34_links', blue=(0.06, 0.06, 0.06), wear=0.5, rough=0.66), 256)
    rig.add('elevate', 'steel', gun)
    rig.add('elevate', 'bakelite', stock + grip)
    rig.add('elevate', 'paint', cradle)
    rig.add('traverse', 'paint', trav + boxp)
    rig.add('traverse', 'brass', ammo_c)
    rig.add('traverse', 'brass', ammo_b)
    rig.add('traverse', 'links', links)
    rig.add('base', 'paint', stand)
    rig.add('base', 'pad', pad)
    g = lambda p: tuple(Vector(p) + Vector(OFF))  # noqa: E731
    rig.point('MUZZLE', 'elevate', g((1.214, 0, 0)))
    # laid with the MGZ 34 periscope on the left of the cradle (the game draws its view): the eye at its objective,
    # left of and above the receiver, so the feed cover does not fill the lower half of the view
    rig.point('SIGHT_EYE', 'elevate', g((0.200, 0.12, ZS + 0.10)))
    rig.point('SIGHT_FRONT', 'elevate', g((1.004, 0.12, ZS + 0.10)))
    rig.point('FEED', 'elevate', g((0.490, 0.056, 0.012)))
    rig.point('GRIP_R', 'elevate', g((0.240, 0, -0.170)))
    rig.point('GRIP_L', 'elevate', g((0.080, 0, -0.050)))  # left hand on the butt / small of the stock
    rig.point('GUNNER', 'traverse', (-1.45, 0, 0.0), pose='prone', role='gunner')
    rig.point('CREW_1', 'traverse', (-0.45, 0.55, 0.0), pose='prone', role='loader')
    rig.extras = {'traverseMin': -30.0, 'traverseMax': 30.0, 'elevMin': -15.0, 'elevMax': 18.0, 'name': 'MG 34 (Lafette 34)'}
    rig.build()


# ------------------------------------------------------------------------------------------------
# 40 mm armata przeciwlotnicza Bofors wz. 36: the Swedish Bofors L/60 built under licence in Poland, on the Polish
# two-axle carriage, deployed: the chassis let down on its four levelling jacks (front and rear of the main beam,
# ends of the two side outriggers swung out), the wheels lifted clear of the ground. On the turntable: the upper
# carriage with the two side frames carrying the trunnions, the layer's seat (elevation handwheel, left) and the
# trainer's seat (traverse handwheel, right), each with a ring (cartwheel) sight on an arm from the cradle. The gun:
# the breech casing with the automatic loader, a 4-round clip standing in the feed guides on top, the L/60 barrel
# (2.25 m) with the recoil spring casing at its rear and the conical flash hider. No shield (Polish guns had none).
# Traverse 360 degrees, elevation -5 to +90.
# ------------------------------------------------------------------------------------------------
def bofors_wz36():
    W.reset()
    TZ = 1.28
    rig = Rig('bofors_wz36', (0, 0, 0), (0, 0, TZ))
    base, wheels_r, trav, tsteel, seats, gunp, gsteel, ammo_c, ammo_b = [], [], [], [], [], [], [], [], []
    # --- fixed carriage ---
    base.append(W.box('chassis', (4.10, 0.34, 0.22), (0, 0, 0.42), bevel=0.012))
    base.append(W.box('chassis_web', (1.40, 0.70, 0.06), (0, 0, 0.50), bevel=0.01))
    for s in (-1, 1):
        base.append(W.box(f'outrigger{s}', (0.24, 1.45, 0.16), (0, s * 0.88, 0.38), bevel=0.01))
        base.append(W.box(f'outr_hinge{s}', (0.30, 0.10, 0.20), (0, s * 0.20, 0.42), bevel=0.01))
    jacks = [(2.00, 0), (-2.00, 0), (0, 1.58), (0, -1.58)]
    for i, (x, y) in enumerate(jacks):
        base.append(W.cyl(f'jack{i}', 0.045, 0.42, (x, y, 0.25), axis='Z', segs=14))
        base.append(W.cyl(f'jack_tube{i}', 0.060, 0.18, (x, y, 0.42), axis='Z', segs=16, bevel=0.003))
        base.append(W.cyl(f'jack_foot{i}', 0.16, 0.035, (x, y, 0.0175), axis='Z', segs=20, bevel=0.004))
        base.append(W.rod(f'jack_crank{i}', (x, y, 0.52), (x + 0.12, y, 0.52), 0.010, segs=8))
        base.append(W.rod(f'jack_knob{i}', (x + 0.12, y, 0.52), (x + 0.12, y, 0.58), 0.012, segs=8))
    for ax in (1.35, -1.35):
        base.append(W.cyl(f'axle{ax}', 0.045, 1.55, (ax, 0, 0.48), axis='Y', segs=14))
        base.append(W.box(f'spring{ax}', (0.70, 0.10, 0.06), (ax, 0, 0.53), bevel=0.01))
        for s in (-1, 1):
            y = s * 0.86
            tyre = W.lathe(f'tyre{ax}{s}', [(-0.095, 0.30), (-0.10, 0.36), (-0.085, 0.405), (-0.04, 0.425), (0.04, 0.425), (0.085, 0.405), (0.10, 0.36), (0.095, 0.30)], segs=32, axis='Y', closed=False)
            tyre.location = (ax, y, 0.48)
            wheels_r.append(tyre)
            rim = W.lathe(f'rim{ax}{s}', [(-0.09, 0.0), (-0.09, 0.10), (-0.06, 0.14), (-0.08, 0.30), (0.08, 0.30), (0.06, 0.14), (0.09, 0.10), (0.09, 0)], segs=24, axis='Y')
            rim.location = (ax, y, 0.48)
            base.append(rim)
            base.append(W.box(f'guard{ax}{s}', (0.95, 0.26, 0.012), (ax, y, 0.95), bevel=0.004))
            for e in (-1, 1):
                base.append(W.box(f'guard_lip{ax}{s}{e}', (0.012, 0.26, 0.20), (ax + e * 0.47, y, 0.86), bevel=0.003))
            base.append(W.rod(f'guard_stay{ax}{s}', (ax, s * 0.50, 0.50), (ax, s * 0.80, 0.94), 0.015, segs=8))
    base.append(W.rod('drawbar', (2.05, 0, 0.45), (2.55, 0, 0.95), 0.035, segs=12))
    base.append(W.lathe('tow_eye', [(-0.03, 0.06), (0.03, 0.06), (0.03, 0.035), (-0.03, 0.035), (-0.03, 0.06)], segs=16, axis='Y', closed=False))
    base[-1].location = (2.58, 0, 0.99)
    base.append(W.cyl('race_lower', 0.56, 0.10, (0, 0, 0.56), axis='Z', segs=40, bevel=0.006))
    base.append(W.box('platform_l', (0.70, 0.80, 0.015), (-0.50, 0.85, 0.47), bevel=0.004))
    base.append(W.box('platform_r', (0.70, 0.80, 0.015), (-0.50, -0.85, 0.47), bevel=0.004))
    for s in (-1, 1):
        base.append(W.rod(f'plat_stay{s}', (-0.95, s * 1.20, 0.46), (-0.3, s * 0.18, 0.36), 0.015, segs=8))
    # --- upper carriage (traverses) ---
    trav.append(W.cyl('race_upper', 0.60, 0.06, (0, 0, 0.64), axis='Z', segs=40, bevel=0.006))
    for s in (-1, 1):
        y = s * 0.32
        trav.append(WP.prism(f'side_frame{s}', [(-0.55, 0.66), (0.45, 0.66), (0.24, 1.05), (0.14, TZ + 0.10), (-0.14, TZ + 0.10), (-0.30, 1.05)], y - 0.025, y + 0.025, 'Y', bevel=0.008))
        trav.append(W.cyl(f'trunnion_bearing{s}', 0.085, 0.07, (0, s * 0.35, TZ), axis='Y', segs=24, bevel=0.004))
        # seat on its arm with the back rest and foot rest; in front of it the gearbox with the two crank handles
        # (turned like pedals), on a column from the side frame
        sy = s * 0.76
        trav.append(W.rod(f'seat_arm{s}', (-0.30, y, 0.72), (-0.42, sy, 0.76), 0.030, segs=10))
        seats.append(W.box(f'seat{s}', (0.32, 0.30, 0.05), (-0.42, sy, 0.79), bevel=0.02))
        seats.append(W.box(f'back{s}', (0.05, 0.28, 0.26), (-0.60, sy, 0.95), bevel=0.02, rot=(0, math.radians(-12), 0)))
        trav.append(W.rod(f'back_stay{s}', (-0.42, sy, 0.78), (-0.59, sy, 0.90), 0.018, segs=8))
        trav.append(W.rod(f'foot_arm{s}', (0.20, y, 0.68), (0.30, sy, 0.56), 0.022, segs=10))
        trav.append(W.box(f'foot_rest{s}', (0.10, 0.34, 0.02), (0.32, sy, 0.55), bevel=0.004))
        trav.append(W.rod(f'gear_column{s}', (0.05, y, 0.85), (0.02, sy, 0.94), 0.028, segs=10))
        trav.append(W.box(f'gearbox{s}', (0.14, 0.12, 0.14), (0.02, sy, 1.00), bevel=0.012))
        tsteel.append(W.rod(f'crank_shaft{s}', (0.02, sy - 0.17, 1.00), (0.02, sy + 0.17, 1.00), 0.012, segs=10))
        for e in (-1, 1):
            ang = math.radians(90 if e > 0 else 270)
            end = (0.02 + 0.12 * math.cos(ang), sy + e * 0.17, 1.00 + 0.12 * math.sin(ang))
            tsteel.append(W.rod(f'crank_arm{s}{e}', (0.02, sy + e * 0.17, 1.00), end, 0.010, segs=8))
            tsteel.append(W.rod(f'crank_handle{s}{e}', end, (end[0], end[1] + e * 0.09, end[2]), 0.014, segs=10))
    # ready-use rack on the rear of the upper carriage: two clips of four rounds standing nose-up
    trav.append(W.box('clip_rack', (0.18, 0.46, 0.20), (-0.68, 0, 0.78), bevel=0.01))
    for k in range(2):
        for j in range(4):
            c, b = cartridge(f'rk{k}{j}', (-0.64 - 0.07 * k, -0.105 + 0.07 * j, 0.70), (0, 0, 1), 0.311, 0.021, 0.18, 0.020, neck=0.95, segs=12)
            ammo_c.append(c)
            ammo_b.append(b)
    # --- gun (elevates), gun-local: bore along +X, trunnion axis at the origin ---
    gsteel.append(W.box('breech_casing', (0.85, 0.24, 0.30), (-0.125, 0, 0.0), bevel=0.012))
    gsteel.append(W.box('breech_ring', (0.10, 0.27, 0.27), (0.26, 0, 0.0), bevel=0.012))
    gunp.append(W.box('cradle', (0.70, 0.56, 0.12), (-0.02, 0, -0.18), bevel=0.012))
    for s in (-1, 1):
        sy = s * 0.70
        gunp.append(W.cyl(f'trunnion{s}', 0.055, 0.10, (0, s * 0.30, 0), axis='Y', segs=20))
        gunp.append(W.box(f'cradle_cheek{s}', (0.50, 0.03, 0.30), (-0.02, s * 0.25, -0.06), bevel=0.006))
        gunp.append(WP.prism(f'elev_sector{s}', [(0, 0)] + WP.arc(0, 0, 0.46, 195, 265, 12), s * 0.20 - 0.012, s * 0.20 + 0.012, 'Y', bevel=0.003))
        # sight arm and bar; cartwheel ring foresight ahead, peep near the trunnion axis so the eye moves little
        gunp.append(W.rod(f'sight_arm{s}', (0.10, s * 0.27, 0.05), (0.10, sy, 0.12), 0.015, segs=8))
        gunp.append(W.rod(f'sight_bar{s}', (-0.12, sy, 0.12), (0.47, sy, 0.12), 0.012, segs=8))
        gsteel.append(ring_yz(f'ring_sight{s}', 0.075, 0.003, (0.45, sy, 0.22), segs=28, tube=6))
        gsteel.append(ring_yz(f'ring_sight_in{s}', 0.035, 0.0025, (0.45, sy, 0.22), segs=20, tube=6))
        for a in range(0, 360, 90):
            gsteel.append(W.rod(f'rs_spoke{s}{a}', (0.45, sy, 0.22), (0.45, sy + 0.075 * math.cos(math.radians(a)), 0.22 + 0.075 * math.sin(math.radians(a))), 0.0018, segs=4))
        gsteel.append(W.rod(f'ring_leg{s}', (0.45, sy, 0.12), (0.45, sy, 0.147), 0.005, segs=6))
        gsteel.append(W.cyl(f'peep{s}', 0.014, 0.03, (-0.08, sy, 0.22), axis='X', segs=12))
        gsteel.append(W.rod(f'peep_post{s}', (-0.08, sy, 0.12), (-0.08, sy, 0.207), 0.006, segs=6))
    # automatic loader with the feed guides and a 4-round clip standing in them
    gsteel.append(W.box('loader_body', (0.40, 0.20, 0.10), (-0.20, 0, 0.20), bevel=0.01))
    # open feed guides (front and rear uprights each side, joined at the top) so the clip stays visible
    for s in (-1, 1):
        for gx in (-0.44, -0.06):
            gsteel.append(W.box(f'feed_guide{s}{gx}', (0.025, 0.010, 0.30), (gx, s * 0.040, 0.39), bevel=0.002))
        gsteel.append(W.box(f'feed_rail{s}', (0.40, 0.010, 0.020), (-0.25, s * 0.040, 0.53), bevel=0.002))
    gsteel.append(W.box('clip_spine', (0.04, 0.03, 0.22), (-0.45, 0, 0.40), bevel=0.003))
    gammo_c, gammo_b = [], []
    for j in range(4):
        c, b = cartridge(f'cl{j}', (-0.43, 0, 0.29 + 0.045 * j), (1, 0, 0), 0.311, 0.021, 0.18, 0.020, neck=0.95, segs=12)
        gammo_c.append(c)
        gammo_b.append(b)
    gsteel.append(W.lathe('recoil_casing', [(0.30, 0), (0.30, 0.090), (0.32, 0.094), (0.96, 0.094), (0.99, 0.080), (1.00, 0.060), (1.00, 0)], segs=32))
    gsteel.append(W.lathe('barrel', [(0.98, 0), (0.98, 0.052), (1.40, 0.048), (2.40, 0.043), (2.40, 0)], segs=28))
    gsteel.append(W.lathe('flash_hider', [(2.36, 0.045), (2.40, 0.058), (2.72, 0.098), (2.74, 0.098), (2.74, 0.090), (2.42, 0.040), (2.36, 0.040), (2.36, 0.045)], segs=32, closed=False))
    place(gsteel + gunp + gammo_c + gammo_b, (0, 0, TZ))
    rig.mat('paint', P.army_paint('bofors_paint', KHAKI_PL, dirt=0.7, z_clean=1.0), 1024)
    rig.mat('steel', P.blued_steel('bofors_steel', blue=(0.048, 0.050, 0.055), wear=0.9, rough=0.56, matte=True), 1024)
    rig.mat('rubber', P.rubber('bofors_tyre'), 512)
    rig.mat('seat', P.army_paint('bofors_seat', (0.05, 0.048, 0.028), rough=0.78, dirt=0.2), 256)
    rig.mat('brass', P.brass('bofors_brass'), 512)
    rig.mat('shell', P.army_paint('bofors_shell', (0.06, 0.06, 0.05), rough=0.68, chip=0.6, dirt=0.0), 256)  # painted steel projectiles
    rig.add('base', 'paint', base)
    rig.add('base', 'rubber', wheels_r)
    rig.add('traverse', 'paint', trav)
    rig.add('traverse', 'steel', tsteel)
    rig.add('traverse', 'seat', seats)
    rig.add('traverse', 'brass', ammo_c)
    rig.add('traverse', 'shell', ammo_b)
    rig.add('elevate', 'steel', gsteel)
    rig.add('elevate', 'paint', gunp)
    rig.add('elevate', 'brass', gammo_c)
    rig.add('elevate', 'shell', gammo_b)
    rig.point('MUZZLE', 'elevate', (2.74, 0, TZ))
    # the eye right at the peep (it is then inside the near plane and does not hide the target as a black disc)
    rig.point('SIGHT_EYE', 'elevate', (-0.11, 0.70, TZ + 0.22))
    rig.point('SIGHT_FRONT', 'elevate', (0.45, 0.70, TZ + 0.22))
    rig.point('TRAINER_EYE', 'elevate', (-0.11, -0.70, TZ + 0.22))
    rig.point('FEED', 'elevate', (-0.25, 0, TZ + 0.55))
    rig.point('GRIP_L', 'traverse', (0.02, 0.76 + 0.215, 1.12))
    rig.point('GRIP_R', 'traverse', (0.02, 0.76 - 0.215, 0.88))
    rig.point('GUNNER', 'traverse', (-0.42, 0.76, 0.815), pose='seat', role='layer')
    rig.point('CREW_1', 'traverse', (-0.42, -0.76, 0.815), pose='seat', role='trainer')
    rig.point('CREW_2', 'traverse', (-1.05, 0.30, 0.0), pose='stand', role='loader')
    rig.point('CREW_3', 'base', (-1.20, -1.10, 0.0), pose='stand', role='ammunition')
    rig.extras = {'traverseMin': -180.0, 'traverseMax': 180.0, 'elevMin': -5.0, 'elevMax': 90.0, 'name': '40 mm Bofors wz. 36'}
    rig.build()


# ------------------------------------------------------------------------------------------------
# 2 cm Flak 30 on its triangular ground mount (the Sd.Ah. 51 trailer run off and removed): the three-armed base with
# levelling jacks at the corners and the pedestal; the upper mount with the U-shaped cradle carrier, the gunner's
# seat at the back with the elevation (left) and traverse (right) handwheels, and the foot-pedal trigger; the gun:
# the receiver with the 20-round box magazine in the LEFT side, the barrel with its recoil sleeve and the conical
# flash hider, a computing sight (Flakvisier) on the left of the cradle in front of the gunner. No shield (as in
# many 1939 photographs). Traverse 360, elevation -12 to +90.
# ------------------------------------------------------------------------------------------------
def flak30():
    W.reset()
    TZ = 1.05
    rig = Rig('flak30', (0, 0, 0), (0, 0, TZ))
    base, trav, seat, gunp, gsteel, glass = [], [], [], [], [], []
    # --- fixed ground mount ---
    corners = [(1.15 * math.cos(math.radians(a)), 1.15 * math.sin(math.radians(a))) for a in (180, 60, -60)]
    for i, (x, y) in enumerate(corners):
        base.append(W.rod(f'arm{i}', (0, 0, 0.17), (x, y, 0.17), 0.050, segs=8))
        x2, y2 = corners[(i + 1) % 3]
        base.append(W.rod(f'tri{i}', (x, y, 0.14), (x2, y2, 0.14), 0.030, segs=8))
        base.append(W.cyl(f'jack{i}', 0.035, 0.26, (x, y, 0.15), axis='Z', segs=12))
        base.append(W.cyl(f'jack_tube{i}', 0.050, 0.14, (x, y, 0.22), axis='Z', segs=14, bevel=0.003))
        base.append(W.cyl(f'jack_foot{i}', 0.13, 0.03, (x, y, 0.015), axis='Z', segs=18, bevel=0.004))
        base.append(W.rod(f'jack_crank{i}', (x, y, 0.29), (x + 0.10, y, 0.29), 0.009, segs=8))
        base.append(W.rod(f'jack_knob{i}', (x + 0.10, y, 0.29), (x + 0.10, y, 0.34), 0.011, segs=8))
    base.append(W.lathe('pedestal', [(0.08, 0), (0.08, 0.30), (0.14, 0.24), (0.42, 0.20), (0.48, 0.24), (0.52, 0.24), (0.52, 0)], segs=32, axis='Z'))
    base.append(W.box('hub', (0.36, 0.36, 0.12), (0, 0, 0.16), bevel=0.02))
    # --- upper mount (traverses) ---
    trav.append(W.cyl('race', 0.27, 0.05, (0, 0, 0.545), axis='Z', segs=32, bevel=0.004))
    trav.append(W.box('carrier_floor', (0.40, 0.42, 0.04), (0.0, 0, 0.59), bevel=0.010))
    for s in (-1, 1):
        y = s * 0.19
        trav.append(WP.prism(f'carrier_side{s}', [(-0.20, 0.57), (0.20, 0.57), (0.10, 0.88), (0.06, TZ + 0.05), (-0.06, TZ + 0.05), (-0.12, 0.88)], y - 0.018, y + 0.018, 'Y', bevel=0.006))
        trav.append(W.cyl(f'bearing{s}', 0.05, 0.05, (0, s * 0.215, TZ), axis='Y', segs=20, bevel=0.003))
    trav.append(W.rod('seat_beam', (-0.15, 0, 0.60), (-0.70, 0, 0.50), 0.035, segs=10))
    trav.append(W.rod('seat_post', (-0.70, 0, 0.50), (-0.70, 0, 0.56), 0.025, segs=10))
    seat.append(W.box('seat', (0.30, 0.32, 0.05), (-0.72, 0, 0.58), bevel=0.02))
    seat.append(W.box('backrest', (0.05, 0.30, 0.30), (-0.92, 0, 0.75), bevel=0.02, rot=(0, math.radians(-20), 0)))
    trav.append(W.rod('back_stay', (-0.70, 0, 0.55), (-0.90, 0, 0.70), 0.016, segs=8))
    for s in (-1, 1):
        trav.append(W.rod(f'hw_column{s}', (-0.12, s * 0.20, 0.62), (-0.42, s * 0.24, 0.80), 0.022, segs=10))
        trav.append(W.box(f'hw_gear{s}', (0.10, 0.08, 0.10), (-0.44, s * 0.24, 0.80), bevel=0.01))
        trav.extend(handwheel(f'hw{s}', (-0.50, s * 0.24, 0.80), 0.10, axis='X', spokes=3, r=0.007, handle=True))
        trav.append(W.box(f'pedal{s}', (0.10, 0.07, 0.015), (-0.25, s * 0.09, 0.50), bevel=0.004, rot=(0, math.radians(-30), 0)))
    trav.append(W.rod('pedal_bar', (-0.25, -0.09, 0.52), (-0.25, 0.09, 0.52), 0.008, segs=8))
    # --- gun (elevates), gun-local about the trunnions ---
    gunp.append(W.box('cradle', (0.62, 0.30, 0.08), (0.02, 0, -0.10), bevel=0.01))
    for s in (-1, 1):
        gunp.append(W.cyl(f'trunnion{s}', 0.035, 0.06, (0, s * 0.18, 0), axis='Y', segs=16))
        gunp.append(W.box(f'cradle_side{s}', (0.40, 0.02, 0.14), (0.0, s * 0.15, -0.05), bevel=0.004))
    gsteel.append(W.box('receiver', (0.64, 0.13, 0.17), (-0.08, 0, 0.0), bevel=0.008))
    gsteel.append(W.box('receiver_top', (0.42, 0.10, 0.03), (-0.12, 0, 0.098), bevel=0.006))
    gsteel.append(W.box('rear_cap', (0.04, 0.14, 0.16), (-0.40, 0, 0.0), bevel=0.01))
    gsteel.append(W.rod('cocking_lever', (-0.26, -0.067, 0.03), (-0.32, -0.12, 0.03), 0.008, segs=8))
    gsteel.append(W.lathe('recoil_sleeve', [(0.24, 0), (0.24, 0.050), (0.26, 0.052), (0.60, 0.050), (0.62, 0.040), (0.62, 0)], segs=28))
    gsteel.append(W.lathe('barrel', [(0.60, 0), (0.60, 0.026), (1.00, 0.023), (1.62, 0.020), (1.62, 0)], segs=24))
    gsteel.append(W.lathe('flash_hider', [(1.58, 0.020), (1.60, 0.030), (1.80, 0.042), (1.81, 0.042), (1.81, 0.036), (1.62, 0.017), (1.58, 0.017), (1.58, 0.020)], segs=24, closed=False))
    # 20-round magazine on the left, slightly curved
    gsteel.append(WP.prism('magazine', [(-0.22, 0.04), (0.02, 0.04), (0.04, 0.10), (0.03, 0.30), (-0.20, 0.30), (-0.22, 0.10)], -0.035, 0.035, 'Z', bevel=0.006))
    gsteel[-1].location = (0.0, 0.0, 0.02)
    gsteel.append(W.box('mag_rib', (0.24, 0.012, 0.075), (-0.09, 0.20, 0.02), bevel=0.003))
    gsteel.append(W.box('mag_lip', (0.18, 0.012, 0.03), (-0.09, 0.07, 0.02), bevel=0.002))
    # sight: forward ring (cartwheel) foresight on an arm and the sight body with the eyepiece in front of the gunner
    gsteel.append(W.rod('sight_arm', (0.10, 0.07, 0.06), (0.30, 0.13, 0.22), 0.010, segs=8))
    gsteel.append(ring_yz('foresight', 0.07, 0.003, (0.30, 0.13, 0.22), segs=28, tube=6))
    gsteel.append(ring_yz('foresight_in', 0.03, 0.0025, (0.30, 0.13, 0.22), segs=18, tube=6))
    for a in range(0, 360, 90):
        gsteel.append(W.rod(f'fs_spoke{a}', (0.30, 0.13, 0.22), (0.30, 0.13 + 0.07 * math.cos(math.radians(a)), 0.22 + 0.07 * math.sin(math.radians(a))), 0.0016, segs=4))
    gsteel.append(W.box('sight_body', (0.20, 0.09, 0.10), (-0.30, 0.13, 0.18), bevel=0.012))
    gsteel.append(W.rod('sight_mount', (-0.30, 0.07, 0.08), (-0.30, 0.12, 0.14), 0.012, segs=8))
    gsteel.append(W.cyl('eyepiece', 0.018, 0.06, (-0.42, 0.13, 0.22), axis='X', segs=14))
    glass.append(W.cyl('eyepiece_glass', 0.0145, 0.004, (-0.452, 0.13, 0.22), axis='X', segs=14))
    place(gunp + gsteel + glass, (0, 0, TZ))
    rig.mat('paint', P.army_paint('flak_paint', GREY_DE, dirt=0.6, z_clean=0.8), 1024)
    rig.mat('steel', P.blued_steel('flak_steel', blue=(0.040, 0.043, 0.048), wear=0.8, rough=0.56, matte=True), 1024)
    rig.mat('seat', P.army_paint('flak_seat', (0.022, 0.012, 0.007), rough=0.74, chip=0.4, dirt=0.2), 256)
    rig.mat('glass', P.glass('flak_glass'), 64)
    rig.add('base', 'paint', base)
    rig.add('traverse', 'paint', trav)
    rig.add('traverse', 'seat', seat)
    rig.add('elevate', 'paint', gunp)
    rig.add('elevate', 'steel', gsteel)
    rig.add('elevate', 'glass', glass)
    rig.point('MUZZLE', 'elevate', (1.81, 0, TZ))
    # the view through the sight body's optics: the eye at its objective end (the body would otherwise fill the view)
    rig.point('SIGHT_EYE', 'elevate', (-0.19, 0.13, TZ + 0.22))
    rig.point('SIGHT_FRONT', 'elevate', (0.30, 0.13, TZ + 0.22))
    rig.point('FEED', 'elevate', (-0.09, 0.30, TZ + 0.02))
    rig.point('GRIP_L', 'traverse', (-0.50, 0.24, 0.90))
    rig.point('GRIP_R', 'traverse', (-0.50, -0.24, 0.90))
    rig.point('GUNNER', 'traverse', (-0.74, 0, 0.605), pose='seat', role='gunner')
    rig.point('CREW_1', 'traverse', (-0.20, 0.80, 0.0), pose='stand', role='loader')
    rig.point('CREW_2', 'base', (-0.90, -1.00, 0.0), pose='kneel', role='ammunition')
    rig.extras = {'traverseMin': -180.0, 'traverseMax': 180.0, 'elevMin': -12.0, 'elevMax': 90.0, 'name': '2 cm Flak 30'}
    rig.build()


BUILD = {'ckm_wz30': ckm_wz30, 'ckm_wz08': ckm_wz08, 'mg34_lafette': mg34_lafette, 'bofors_wz36': bofors_wz36, 'flak30': flak30}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or IDS):
        BUILD[k]()
    import json
    os.makedirs(OUT, exist_ok=True)
    ids = [i for i in IDS if os.path.exists(os.path.join(OUT, f'{i}.glb'))]
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump({'ids': ids}, f)
