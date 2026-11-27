"""Builds the weapon models and exports them as glTF (.glb) into public/models/weapons/.

Run:  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/weapons.py -- [ids...]

Every model has: `wood`/`grip` and `metal` meshes (baked PBR textures), a separate `bolt` (or `slide`), a
low-detail copy of each (`*_lod1`), and empties marking the right-hand grip, the support hand, the muzzle,
the rear and front sights and the ejection port. Dimensions are the real ones in metres; the bore runs
along +X with the muzzle at the far end, Z up.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'weapons')


def finish(name, wood_parts, metal_parts, moving, points, wood_mat, metal_mat, size=1024, extra=None):
    """Join, unwrap, bake and export one weapon."""
    objs = []
    lods = []
    for label, parts, mat in (('wood', wood_parts, wood_mat), ('metal', metal_parts, metal_mat), *(extra or [])):
        if not parts:
            continue
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        W.bake_material(ob, size=size, name=f'{name}_{label}')
        objs.append(ob)
        lod = ob.copy()
        lod.data = ob.data.copy()
        lod.name = f'{label}_lod1'
        bpy.context.scene.collection.objects.link(lod)
        W.decimate(lod, 0.22)
        lods.append(lod)
    if moving:
        mob, mparts, _ = moving
        mv = W.join(mob, mparts)
        W.shade_smooth(mv, 40)
        W.unwrap(mv)
        # Moving parts reuse the baked steel textures of the body.
        metal_obj = next(o for o in objs if o.name == 'metal')
        W.assign(mv, metal_obj.active_material)
        objs.append(mv)
    empties = [W.empty(k, v) for k, v in points.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, f'{name}.glb'), objs + lods + empties)
    print('EXPORTED', name, sum(len(o.data.polygons) for o in objs), 'faces')


# ------------------------------------------------------------------------------------------------
# Mauser rifles: Karabiner 98k and Polish Karabinek wz. 29
# ------------------------------------------------------------------------------------------------
def stretch(objs, x0, k):
    """Lengthens everything forward of x0 by factor k: long parts are stretched vertex by vertex,
    small fittings (bands, sights, nose cap) are moved without being deformed."""
    X = lambda x: x if x <= x0 else x0 + (x - x0) * k
    for ob in objs:
        mw = ob.matrix_world.copy()
        xs = [(mw @ v.co).x for v in ob.data.vertices]
        lo, hi = min(xs), max(xs)
        if lo >= x0 + 0.01 and hi - lo < 0.12:
            c = (lo + hi) / 2
            ob.location.x += X(c) - c
            continue
        inv = mw.inverted()
        for v in ob.data.vertices:
            w = mw @ v.co
            if w.x > x0:
                v.co = inv @ Vector((X(w.x), w.y, w.z))


def scope(metal, x0, x1, z, r=0.013):
    """Telescopic sight on two mounts: ocular and objective bells, tube, turret, lens caps."""
    tube = W.lathe('scope', [(x0, 0), (x0, 0.0175), (x0 + 0.045, 0.0175), (x0 + 0.06, r), (x1 - 0.07, r), (x1 - 0.045, 0.018), (x1, 0.018), (x1, 0)], segs=28)
    tube.location.z = z
    metal.append(tube)
    turret = W.cyl('turret', 0.0095, 0.016, ((x0 + x1) / 2 - 0.01, 0, z + r + 0.006), axis='Z', segs=18)
    metal.append(turret)
    metal.append(W.cyl('turret_side', 0.008, 0.014, ((x0 + x1) / 2 - 0.01, -(r + 0.006), z), axis='Y', segs=16))
    for k, x in enumerate((x0 + 0.075, x1 - 0.085)):
        metal.append(W.box(f'mount{k}', (0.018, 0.020, z - 0.012), (x, 0, (z - 0.012) / 2 + 0.006), bevel=0.002))
        metal.append(W.cyl(f'ring{k}', r + 0.0025, 0.014, (x, 0, z), segs=24))


def mauser(name='kar98k', polish=False, long=False, scoped=False):
    W.reset()
    wood = []
    metal = []
    # Stock: lofted cross-sections (x, top, bottom, width), pistol grip, wrist, forend.
    stock = [
        (0.000, -0.020, -0.150, 0.040), (0.010, -0.018, -0.150, 0.043), (0.060, -0.016, -0.140, 0.045),
        (0.150, -0.018, -0.116, 0.043), (0.240, -0.021, -0.093, 0.039), (0.300, -0.022, -0.080, 0.033),
        (0.335, -0.020, -0.082, 0.030), (0.370, -0.016, -0.090, 0.031), (0.395, -0.012, -0.086, 0.034),
        (0.415, -0.008, -0.064, 0.036), (0.440, -0.006, -0.060, 0.037), (0.560, -0.006, -0.059, 0.038),
        (0.590, -0.006, -0.047, 0.036), (0.640, -0.004, -0.040, 0.034), (0.720, -0.003, -0.035, 0.032),
        (0.820, -0.002, -0.031, 0.030), (0.920, -0.002, -0.029, 0.029), (0.945, -0.002, -0.028, 0.028),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    hg = W.loft('handguard', [(0.668, 0.0145, 0.004, 0.026), (0.690, 0.0150, 0.004, 0.028), (0.900, 0.0135, 0.004, 0.027), (0.925, 0.0130, 0.004, 0.026)], ring=20, power=2.2)
    W.add_mods(hg, subsurf=1)
    wood.append(hg)
    # Barrel (stepped profile) and receiver
    metal.append(W.lathe('barrel', [(0.595, 0), (0.595, 0.0150), (0.625, 0.0150), (0.632, 0.0133), (0.700, 0.0126), (0.820, 0.0116),
                                    (0.960, 0.0106), (1.060, 0.0099), (1.106, 0.0095), (1.110, 0.0088), (1.110, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0040, 0.004, (1.1105, 0, 0), segs=16))
    metal.append(W.lathe('receiver', [(0.418, 0), (0.418, 0.0152), (0.448, 0.0158), (0.452, 0.0148), (0.552, 0.0148),
                                      (0.556, 0.0176), (0.596, 0.0176), (0.598, 0)], segs=28))
    metal.append(W.box('clip_guide', (0.012, 0.022, 0.006), (0.433, 0, 0.016), bevel=0.0008))
    # Rear tangent sight on the barrel
    metal.append(W.box('rs_base', (0.050, 0.024, 0.010), (0.682, 0, 0.0145), bevel=0.0015))
    metal.append(W.box('rs_leaf', (0.048, 0.020, 0.0035), (0.680, 0, 0.0225), bevel=0.0008, rot=(0, math.radians(-3), 0)))
    metal.append(W.box('rs_slider', (0.010, 0.026, 0.006), (0.690, 0, 0.0245), bevel=0.0008))
    metal.append(W.box('rs_notch', (0.004, 0.018, 0.010), (0.660, 0, 0.0285), bevel=0.0005))
    # Front sight: base ring, blade and hood (Kar98k) or protective ears (wz. 29)
    metal.append(W.cyl('fs_base', 0.0118, 0.022, (1.094, 0, 0), segs=22))
    metal.append(W.box('fs_blade', (0.006, 0.0025, 0.020), (1.094, 0, 0.024), bevel=0.0004))
    if polish:
        for side in (-1, 1):
            metal.append(W.box(f'fs_ear{side}', (0.014, 0.003, 0.024), (1.094, side * 0.0095, 0.022), bevel=0.0006))
    else:
        hood = W.torus_arc('fs_hood', 0.0135, 0.0012, math.radians(0), math.radians(180), (1.094, 0, 0.022), rot=(math.radians(90), 0, math.radians(90)), segs=18, tube=6)
        metal.append(hood)
    # Barrel bands, nose cap with bayonet lug, cleaning rod
    band = [(0.790, 0.017, -0.034, 0.034), (0.796, 0.0175, -0.0345, 0.0345), (0.812, 0.0175, -0.0345, 0.0345), (0.818, 0.017, -0.034, 0.034)]
    metal.append(W.loft('band_lower', band, ring=24, power=2.4))
    cap = [(0.925, 0.016, -0.031, 0.031), (0.930, 0.0165, -0.0318, 0.0318), (0.968, 0.0145, -0.030, 0.029), (0.972, 0.0130, -0.028, 0.026)]
    metal.append(W.loft('nose_cap', cap, ring=24, power=2.4))
    metal.append(W.box('bayonet_lug', (0.045, 0.010, 0.010), (0.955, 0, -0.024), bevel=0.0015))
    metal.append(W.cyl('cleaning_rod', 0.0030, 0.22, (1.005, 0, -0.019), segs=10))
    metal.append(W.sphere('rod_tip', 0.0042, (1.116, 0, -0.019), segs=10))
    # Trigger guard, floor plate, trigger, guard screws
    metal.append(W.torus_arc('trigger_guard', 0.028, 0.0028, math.radians(185), math.radians(355), (0.448, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('floorplate', (0.086, 0.023, 0.004), (0.515, 0, -0.0585), bevel=0.0012))
    metal.append(W.box('trigger', (0.005, 0.004, 0.024), (0.445, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-18), 0)))

    # Butt plate and the disassembly disc in the butt
    bp = W.loft('buttplate', [(-0.004, -0.019, -0.151, 0.041), (0.003, -0.019, -0.151, 0.0435)], ring=28, power=2.7)
    metal.append(bp)
    metal.append(W.cyl('butt_disc', 0.0125, 0.004, (0.135, -0.0225, -0.080), axis='Y', segs=20))
    # Sling: slot through the butt (dark insert) and the side sling bar on the lower band
    for side in (-1, 1):
        metal.append(W.box(f'sling_eyelet{side}', (0.034, 0.0016, 0.011), (0.170, side * 0.0218, -0.100), bevel=0.0006))
    metal.append(W.torus_arc('sling_bar', 0.010, 0.0018, math.radians(180), math.radians(360), (0.805, 0.018, -0.022), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    # Bolt: body, cocking piece with safety, turned-down handle with the knurled ball
    bolt = [
        W.cyl('bolt_body', 0.0092, 0.115, (0.470, 0, 0.0035), segs=20),
        W.lathe('shroud', [(0.360, 0), (0.360, 0.0080), (0.372, 0.0112), (0.418, 0.0112), (0.420, 0)], segs=22),
        W.box('safety', (0.012, 0.022, 0.004), (0.385, 0, 0.0135), bevel=0.0008),
    ]
    # The Kar98k handle leaves the bolt to the right and is bent down along the stock.
    bolt.append(W.rod('bolt_root', (0.430, -0.004, 0.006), (0.430, -0.030, 0.002), 0.0052))
    if long:
        # Gewehr 98 / wz. 98a: the straight bolt handle sticks out to the right
        bolt.append(W.rod('bolt_stem', (0.430, -0.030, 0.002), (0.431, -0.060, 0.004), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0105, (0.431, -0.067, 0.004), segs=18))
    else:
        bolt.append(W.rod('bolt_stem', (0.430, -0.030, 0.002), (0.426, -0.046, -0.024), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0105, (0.425, -0.048, -0.031), segs=18))
    if scoped:
        scope(metal, 0.36, 0.665, 0.064)
    if long and not polish:
        # Lange "roller-coaster" rear sight of the Gewehr 98, a long hump on the barrel
        metal.append(W.loft('lange', [(0.630, 0.017, 0.004, 0.024), (0.650, 0.030, 0.004, 0.028), (0.705, 0.031, 0.004, 0.028), (0.720, 0.017, 0.004, 0.022)], ring=16, power=3.0))
    # Linear colours: oiled walnut (Kar98k) or beech (wz. 29).
    wood_mat = W.wood_material('wood', base=(0.150, 0.065, 0.024) if polish else (0.105, 0.042, 0.015), dark=(0.055, 0.022, 0.008) if polish else (0.034, 0.013, 0.005))
    steel = W.steel_material('steel')
    points = {
        'grip': (0.405, 0, -0.050), 'support': (0.760, 0, -0.018), 'muzzle': (1.112, 0, 0),
        'sight_rear': (0.660, 0, 0.033), 'sight_front': (1.094, 0, 0.034), 'ejection': (0.50, -0.016, 0.012),
    }
    if long:
        # 740 mm barrel instead of 600 mm: everything forward of the receiver is longer (overall 1.25 m)
        k = (1.250 - 0.60) / (1.112 - 0.60)
        stretch(wood + metal, 0.60, k)
        X = lambda x: 0.60 + (x - 0.60) * k
        points.update({'support': (X(0.760) + 0.02, 0, -0.018), 'muzzle': (X(1.112), 0, 0), 'sight_front': (X(1.094), 0, 0.034)})
        if not polish:
            points['sight_rear'] = (0.712, 0, 0.0345)
    if scoped:
        points.update({'sight_rear': (0.37, 0, 0.064), 'sight_front': (0.66, 0, 0.064)})
    finish(name, wood, metal, ('bolt', bolt, steel), points, wood_mat, steel)


def perforate(ob, holes, r=0.0055, stretch_x=1.7):
    """Cuts radial oval holes (x, angle in degrees) through a tube with an exact boolean."""
    cutters = []
    for i, (x, a) in enumerate(holes):
        c = W.cyl(f'cut{i}', r, 0.08, (x, 0, 0), axis='Z', segs=14)
        c.scale.x = stretch_x
        c.rotation_euler.x = math.radians(a)
        cutters.append(c)
    cut = W.join('cutters', cutters)
    import bmesh
    for o in (ob, cut):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
    before = len(ob.data.polygons)
    m = ob.modifiers.new('holes', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cut
    m.solver = 'EXACT'
    W.apply_mods(ob)
    print('PERFORATE', ob.name, before, '->', len(ob.data.polygons), 'faces')
    bpy.data.objects.remove(cut, do_unlink=True)


# ------------------------------------------------------------------------------------------------
# MG 34 general-purpose machine gun (bipod folded, 50-round belt drum fitted)
# ------------------------------------------------------------------------------------------------
def mg34():
    W.reset()
    stock = []
    metal = []
    stock.append(W.loft('stock', [(0.000, 0.012, -0.112, 0.038), (0.008, 0.013, -0.114, 0.042), (0.060, 0.012, -0.102, 0.044), (0.150, 0.008, -0.076, 0.040),
                                  (0.215, 0.004, -0.052, 0.036), (0.250, 0.004, -0.034, 0.040), (0.268, 0.004, -0.031, 0.044)], ring=24, power=2.6))
    metal.append(W.loft('buttplate', [(-0.004, 0.012, -0.112, 0.038), (0.003, 0.0125, -0.113, 0.041)], ring=24, power=2.6))
    # Receiver, feed cover and feed tray (the belt runs left to right across the top)
    metal.append(W.lathe('receiver', [(0.262, 0), (0.262, 0.020), (0.270, 0.0235), (0.555, 0.0235), (0.562, 0.021), (0.562, 0)], segs=28))
    metal.append(W.box('feed_cover', (0.140, 0.052, 0.022), (0.485, 0, 0.026), bevel=0.004))
    metal.append(W.box('cover_hinge', (0.016, 0.040, 0.012), (0.412, 0, 0.026), bevel=0.003))
    metal.append(W.box('feed_tray', (0.085, 0.112, 0.012), (0.492, 0, 0.010), bevel=0.002))
    metal.append(W.box('cover_latch', (0.010, 0.030, 0.012), (0.553, 0, 0.034), bevel=0.002))
    # Rear sight at the front of the receiver, cocking handle on the right
    metal.append(W.box('rs_base', (0.034, 0.030, 0.012), (0.578, 0, 0.026), bevel=0.002))
    metal.append(W.box('rs_leaf', (0.006, 0.022, 0.024), (0.572, 0, 0.040), bevel=0.0008))
    metal.append(W.rod('cocking', (0.400, -0.022, -0.004), (0.400, -0.042, -0.006), 0.005))
    metal.append(W.sphere('cocking_knob', 0.008, (0.400, -0.046, -0.006), segs=14))
    # Perforated barrel jacket with the barrel inside, muzzle booster and flash hider
    jacket = W.lathe('jacket', [(0.562, 0.0175), (0.562, 0.0235), (0.580, 0.0215), (1.000, 0.0215), (1.020, 0.0195), (1.020, 0.0175), (0.562, 0.0175)], segs=32, closed=False)
    holes = [(0.610 + i * 0.052, a) for i in range(8) for a in (0, 45, 90, 135, 180, 225, 270, 315)]
    perforate(jacket, holes)
    metal.append(jacket)
    metal.append(W.lathe('barrel', [(0.560, 0), (0.560, 0.0115), (1.020, 0.0100), (1.020, 0)], segs=20))
    metal.append(W.lathe('muzzle', [(1.018, 0), (1.018, 0.0200), (1.090, 0.0175), (1.150, 0.0165), (1.160, 0.0190), (1.200, 0.0215), (1.214, 0.0215), (1.214, 0.006), (1.205, 0.0055), (1.205, 0)], segs=28))
    # Front sight (folding post) at the front of the jacket
    metal.append(W.box('fs_base', (0.020, 0.022, 0.008), (1.005, 0, 0.025), bevel=0.0015))
    metal.append(W.box('fs_post', (0.004, 0.003, 0.026), (1.005, 0, 0.040), bevel=0.0005))
    # Bipod folded back under the jacket
    metal.append(W.cyl('bipod_clamp', 0.025, 0.020, (0.985, 0, 0), segs=24))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (0.980, side * 0.012, -0.024), (0.640, side * 0.020, -0.036), 0.0055, segs=10))
        metal.append(W.box(f'foot{side}', (0.030, 0.010, 0.008), (0.636, side * 0.021, -0.040), bevel=0.0015))
    # Pistol grip with the double-crescent trigger, trigger guard
    stock.append(W.loft_path('pistol_grip', [(0.320, -0.020, 0.034, 0.028), (0.312, -0.050, 0.038, 0.031), (0.300, -0.090, 0.040, 0.032), (0.290, -0.122, 0.038, 0.030), (0.287, -0.132, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.box('trigger_housing', (0.090, 0.030, 0.026), (0.345, 0, -0.016), bevel=0.003))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0026, math.radians(185), math.radians(355), (0.355, 0, -0.030), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.026), (0.352, 0, -0.044), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # 50-round belt drum (Gurttrommel) on the left of the feed tray, with its carrying handle
    drum = W.lathe('drum', [(0.445, 0), (0.445, 0.050), (0.450, 0.054), (0.520, 0.054), (0.525, 0.050), (0.525, 0)], segs=32)
    drum.rotation_euler.x = 0
    drum.location = (0.0, 0.085, -0.032)
    metal.append(drum)
    metal.append(W.torus_arc('drum_handle', 0.022, 0.0028, 0, math.pi, (0.485, 0.085, 0.022), rot=(0, 0, 0), segs=14, tube=6))
    metal.append(W.box('belt_entry', (0.040, 0.040, 0.020), (0.485, 0.050, 0.008), bevel=0.002))
    bake = W.plain_material('bakelite', (0.020, 0.010, 0.006), rough=0.38)
    steel = W.steel_material('steel', color=(0.032, 0.034, 0.036), rough=0.45, wear=0.4)
    points = {
        'grip': (0.302, 0, -0.075), 'support': (0.700, 0, -0.030), 'muzzle': (1.214, 0, 0),
        'sight_rear': (0.572, 0, 0.052), 'sight_front': (1.005, 0, 0.053), 'ejection': (0.47, 0, -0.03),
    }
    finish('mg34', stock, metal, None, points, bake, steel, size=1024)


# ------------------------------------------------------------------------------------------------
# Browning wz. 28: the Polish light machine gun (licence BAR with pistol grip and bipod)
# ------------------------------------------------------------------------------------------------
def bar28():
    W.reset()
    wood = []
    metal = []
    wood.append(W.loft('butt', [(0.000, 0.004, -0.118, 0.040), (0.010, 0.005, -0.120, 0.043), (0.080, 0.004, -0.100, 0.044), (0.200, 0.000, -0.064, 0.038),
                                (0.270, -0.004, -0.046, 0.034), (0.300, -0.004, -0.044, 0.036)], ring=24, power=2.6))
    metal.append(W.loft('buttplate', [(-0.005, 0.004, -0.118, 0.040), (0.002, 0.0045, -0.119, 0.042)], ring=24, power=2.6))
    wood.append(W.loft_path('pistol_grip', [(0.335, -0.040, 0.034, 0.028), (0.327, -0.066, 0.038, 0.031), (0.315, -0.100, 0.040, 0.032), (0.305, -0.128, 0.037, 0.030), (0.302, -0.137, 0.031, 0.027)], ring=20, power=2.6))
    # Receiver (milled box), trigger group, magazine well and the 20-round magazine
    metal.append(W.box('receiver', (0.265, 0.034, 0.060), (0.430, 0, -0.008), bevel=0.003))
    metal.append(W.box('trigger_group', (0.090, 0.030, 0.026), (0.350, 0, -0.050), bevel=0.003))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.362, 0, -0.060), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.024), (0.360, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    metal.append(W.box('magazine', (0.074, 0.030, 0.105), (0.465, 0, -0.090), bevel=0.002))
    metal.append(W.box('mag_base', (0.078, 0.032, 0.008), (0.465, 0, -0.144), bevel=0.0015))
    metal.append(W.box('ejection_cover', (0.060, 0.004, 0.022), (0.445, -0.018, 0.004), bevel=0.0008))
    metal.append(W.rod('cocking', (0.500, 0.017, -0.010), (0.500, 0.036, -0.010), 0.0045))
    metal.append(W.box('cocking_tip', (0.012, 0.012, 0.010), (0.500, 0.040, -0.010), bevel=0.002))
    # Rear sight (aperture on a ladder) at the back of the receiver
    metal.append(W.box('rs_base', (0.030, 0.028, 0.010), (0.320, 0, 0.026), bevel=0.0015))
    metal.append(W.box('rs_ladder', (0.008, 0.020, 0.030), (0.322, 0, 0.044), bevel=0.0008))
    metal.append(W.cyl('rs_aperture', 0.0055, 0.004, (0.322, 0, 0.056), axis='X', segs=14))
    # Barrel above a wooden fore-end that covers the gas cylinder; gas block, bipod, flash hider
    metal.append(W.lathe('barrel', [(0.560, 0), (0.560, 0.0150), (0.600, 0.0140), (0.900, 0.0120), (1.060, 0.0108), (1.060, 0)], segs=24))
    wood.append(W.loft('forend', [(0.565, -0.016, -0.052, 0.036), (0.580, -0.012, -0.055, 0.040), (0.800, -0.012, -0.050, 0.038), (0.815, -0.016, -0.046, 0.034)], ring=20, power=2.6))
    metal.append(W.cyl('gas_tube', 0.0085, 0.130, (0.880, 0, -0.030), segs=16))
    metal.append(W.box('gas_block', (0.030, 0.030, 0.056), (0.950, 0, -0.012), bevel=0.003))
    metal.append(W.lathe('flash_hider', [(1.055, 0), (1.055, 0.0135), (1.110, 0.0165), (1.112, 0.0060), (1.100, 0.0055), (1.100, 0)], segs=24))
    metal.append(W.box('fs_base', (0.020, 0.018, 0.010), (1.050, 0, 0.016), bevel=0.0015))
    metal.append(W.box('fs_blade', (0.010, 0.003, 0.018), (1.050, 0, 0.028), bevel=0.0005))
    metal.append(W.cyl('bipod_clamp', 0.016, 0.020, (1.030, 0, 0), segs=20))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.025, side * 0.012, -0.012), (0.780, side * 0.022, -0.062), 0.005, segs=10))
        metal.append(W.cyl(f'spike{side}', 0.006, 0.026, (0.770, side * 0.022, -0.066), segs=10))
    wood_mat = W.wood_material('wood', base=(0.110, 0.045, 0.017), dark=(0.040, 0.016, 0.006))
    steel = W.steel_material('steel', color=(0.034, 0.036, 0.040), rough=0.42, wear=0.38)
    points = {
        'grip': (0.318, 0, -0.085), 'support': (0.700, 0, -0.050), 'muzzle': (1.112, 0, 0),
        'sight_rear': (0.322, 0, 0.056), 'sight_front': (1.050, 0, 0.037), 'ejection': (0.445, -0.018, 0.004),
    }
    finish('rkm_wz28', wood, metal, None, points, wood_mat, steel, size=1024)


# ------------------------------------------------------------------------------------------------
# Pistole 08 (Luger): toggle-locked, raked grip with walnut panels
# ------------------------------------------------------------------------------------------------
def p08():
    W.reset()
    metal = []
    grips = []
    # Barrel (round, 102 mm) with the barrel extension (receiver) and front sight
    metal.append(W.lathe('barrel', [(0.075, 0), (0.075, 0.0105), (0.090, 0.0090), (0.205, 0.0078), (0.208, 0.0072), (0.208, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.2085, 0, 0), segs=14))
    metal.append(W.box('fs', (0.008, 0.003, 0.008), (0.198, 0, 0.011), bevel=0.0005))
    metal.append(W.box('receiver', (0.100, 0.0165, 0.020), (0.030, 0, 0.003), bevel=0.0035))
    metal.append(W.box('frame_ears', (0.020, 0.021, 0.022), (-0.052, 0, 0.004), bevel=0.003))
    # Toggle: two links and the knurled finger grips either side
    metal.append(W.box('toggle_front', (0.036, 0.014, 0.012), (0.000, 0, 0.016), bevel=0.0015))
    metal.append(W.box('toggle_rear', (0.030, 0.014, 0.012), (-0.034, 0, 0.016), bevel=0.0015))
    metal.append(W.cyl('toggle_knobs', 0.0085, 0.036, (-0.028, 0, 0.018), axis='Y', segs=18))
    metal.append(W.box('rs', (0.006, 0.010, 0.005), (-0.044, 0, 0.0235), bevel=0.0005))
    # Frame, raked grip, trigger guard, trigger, magazine base (wooden knob)
    metal.append(W.box('frame', (0.112, 0.019, 0.016), (0.012, 0, -0.015), bevel=0.003))
    path = [(-0.020, -0.016), (-0.034, -0.045), (-0.050, -0.080), (-0.064, -0.110), (-0.068, -0.120)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.024) for (x, z), d in zip(path, (0.040, 0.042, 0.040, 0.038, 0.034))], ring=20, power=3.2))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.031) for (x, z), d in zip(path[1:-1], (0.036, 0.035, 0.033))], ring=20, power=2.8))
    metal.append(W.torus_arc('trigger_guard', 0.021, 0.0025, math.radians(190), math.radians(350), (0.030, 0, -0.026), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.014), (0.026, 0, -0.032), bevel=0.0012))
    metal.append(W.box('safety', (0.012, 0.004, 0.008), (-0.030, 0.011, -0.010), bevel=0.0008))
    grips.append(W.box('mag_knob', (0.032, 0.022, 0.009), (-0.067, 0, -0.123), bevel=0.002, rot=(0, math.radians(-30), 0)))
    steel = W.steel_material('steel', color=(0.030, 0.032, 0.040), rough=0.28, wear=0.4)
    walnut = W.wood_material('walnut', base=(0.090, 0.036, 0.013), dark=(0.030, 0.011, 0.004))
    points = {
        'grip': (-0.042, 0, -0.058), 'support': (-0.045, 0.012, -0.068), 'muzzle': (0.208, 0, 0),
        'sight_rear': (-0.044, 0, 0.0265), 'sight_front': (0.198, 0, 0.015), 'ejection': (0.020, 0, 0.014),
    }
    finish('p08', grips, metal, None, points, walnut, steel, size=1024)


# ------------------------------------------------------------------------------------------------
# MP 38 submachine gun
# ------------------------------------------------------------------------------------------------
def mp38():
    W.reset()
    metal = []
    grip = []
    # Receiver tube with the MP 38's longitudinal grooves, barrel with the resting bar under the muzzle
    metal.append(W.lathe('receiver', [(0.000, 0), (0.000, 0.0150), (0.010, 0.0185), (0.255, 0.0185), (0.262, 0.0165), (0.300, 0.0160), (0.302, 0)], segs=32))
    for k in range(-2, 3):
        a = math.radians(70 + k * 9)
        metal.append(W.box(f'groove{k}', (0.200, 0.003, 0.0015), (0.135, 0.0186 * math.cos(a), 0.0186 * math.sin(a)), bevel=0.0003, rot=(a - math.pi / 2, 0, 0)))
    metal.append(W.lathe('barrel', [(0.300, 0), (0.300, 0.0105), (0.330, 0.0100), (0.335, 0.0090), (0.515, 0.0090), (0.518, 0.0082), (0.518, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.5185, 0, 0), segs=14))
    metal.append(W.box('rest_bar', (0.090, 0.016, 0.012), (0.470, 0, -0.016), bevel=0.0015))
    metal.append(W.lathe('fs_hood', [(0.500, 0.0085), (0.500, 0.0125), (0.512, 0.0125), (0.512, 0.0085)], segs=20, closed=False))
    metal.append(W.box('fs_post', (0.006, 0.0022, 0.012), (0.506, 0, 0.016), bevel=0.0004))
    # Rear sight (flip) on the receiver
    metal.append(W.box('rs_base', (0.026, 0.020, 0.008), (0.205, 0, 0.020), bevel=0.0012))
    metal.append(W.box('rs_leaf', (0.004, 0.016, 0.012), (0.200, 0, 0.028), bevel=0.0005))
    # Magazine housing and the long 32-round box magazine
    metal.append(W.box('mag_well', (0.036, 0.028, 0.065), (0.230, 0, -0.045), bevel=0.0015))
    metal.append(W.cyl('well_hole', 0.006, 0.030, (0.230, 0, -0.045), axis='Y', segs=14))
    mag = W.box('magazine', (0.030, 0.024, 0.245), (0.230, 0, -0.180), bevel=0.0018)
    metal.append(mag)
    metal.append(W.box('mag_rib', (0.006, 0.025, 0.200), (0.230, 0, -0.180), bevel=0.0006))
    # Lower frame (Bakelite in the MP 38: phenolic resin), pistol grip, trigger guard
    grip.append(W.loft('frame', [(0.020, -0.012, -0.030, 0.026), (0.040, -0.012, -0.033, 0.028), (0.190, -0.012, -0.033, 0.028), (0.205, -0.012, -0.028, 0.024)], ring=20, power=3.0))
    g = W.loft_path('pistol_grip', [(0.066, -0.026, 0.034, 0.026), (0.060, -0.050, 0.038, 0.030), (0.051, -0.085, 0.040, 0.031), (0.043, -0.118, 0.038, 0.030), (0.040, -0.130, 0.032, 0.026)], ring=20, power=2.8)
    grip.append(g)
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0024, math.radians(190), math.radians(350), (0.105, 0, -0.033), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.020), (0.100, 0, -0.045), bevel=0.001, rot=(0, math.radians(-15), 0)))
    # Folding stock (extended): two steel struts and the butt plate
    for side in (-1, 1):
        metal.append(W.rod(f'strut{side}', (0.010, side * 0.013, -0.028), (-0.290, side * 0.013, -0.036), 0.0045, segs=10))
    metal.append(W.box('butt', (0.012, 0.042, 0.100), (-0.296, 0, -0.068), bevel=0.003))
    metal.append(W.box('stock_hinge', (0.030, 0.034, 0.020), (0.005, 0, -0.030), bevel=0.002))
    # Cocking handle (left side) and the receiver end cap
    metal.append(W.cyl('cocking_stem', 0.0035, 0.024, (0.180, 0.026, 0.002), axis='Y', segs=10))
    metal.append(W.sphere('cocking_knob', 0.0065, (0.180, 0.039, 0.002), segs=12))
    steel = W.steel_material('steel', color=(0.04, 0.042, 0.045), rough=0.42)
    bake = W.plain_material('bakelite', (0.014, 0.006, 0.004), rough=0.34)
    points = {
        'grip': (0.055, 0, -0.060), 'support': (0.230, 0, -0.090), 'muzzle': (0.520, 0, 0),
        'sight_rear': (0.200, 0, 0.0345), 'sight_front': (0.506, 0, 0.022), 'ejection': (0.235, -0.019, 0.004),
    }
    bolt = [W.cyl('bolt', 0.010, 0.020, (0.235, 0, 0.0), segs=12)]
    finish('mp38', grip, metal, ('bolt', bolt, steel), points, bake, steel, size=1024)


# ------------------------------------------------------------------------------------------------
# Vis wz. 35 pistol
# ------------------------------------------------------------------------------------------------
def vis():
    W.reset()
    metal = []
    grips = []
    # Slide with rear serrations, barrel bushing, sights
    slide = W.box('slide', (0.205, 0.0215, 0.028), (0.102, 0, 0.012), bevel=0.0025)
    metal.append(slide)
    for k in range(9):
        metal.append(W.box(f'serr{k}', (0.0018, 0.0222, 0.020), (0.012 + k * 0.0042, 0, 0.012), bevel=0.0003))
    metal.append(W.cyl('bushing', 0.0098, 0.012, (0.203, 0, 0.006), segs=20))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.2095, 0, 0.006), segs=14))
    metal.append(W.box('rs', (0.008, 0.012, 0.006), (0.012, 0, 0.0285), bevel=0.0008))
    metal.append(W.box('fs', (0.010, 0.0025, 0.006), (0.195, 0, 0.0285), bevel=0.0006))
    # Frame, dust cover, trigger guard, trigger, hammer, decocking lever, magazine base
    metal.append(W.box('frame', (0.150, 0.020, 0.014), (0.085, 0, -0.008), bevel=0.0015))
    path = [(0.030, -0.010), (0.022, -0.040), (0.012, -0.075), (0.002, -0.108), (-0.001, -0.118)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.024) for (x, z), d in zip(path, (0.040, 0.040, 0.038, 0.036, 0.034))], ring=20, power=3.4))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.031) for (x, z), d in zip(path[1:-1], (0.034, 0.033, 0.031))], ring=20, power=3.0))
    metal.append(W.torus_arc('trigger_guard', 0.021, 0.0025, math.radians(190), math.radians(350), (0.078, 0, -0.016), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.006, 0.014), (0.072, 0, -0.022), bevel=0.0012))
    hammer = W.box('hammer', (0.010, 0.008, 0.016), (-0.003, 0, 0.022), bevel=0.0015, rot=(0, math.radians(20), 0))
    metal.append(hammer)
    metal.append(W.box('lever', (0.022, 0.003, 0.006), (0.020, 0.012, 0.010), bevel=0.0008))
    metal.append(W.box('mag_base', (0.036, 0.026, 0.006), (-0.001, 0, -0.121), bevel=0.0015, rot=(0, math.radians(16), 0)))
    steel = W.steel_material('steel', color=(0.035, 0.037, 0.042), rough=0.30, wear=0.45)
    ebonite = W.plain_material('ebonite', (0.012, 0.011, 0.010), rough=0.5)
    points = {
        'grip': (0.002, 0, -0.050), 'support': (0.000, 0.012, -0.060), 'muzzle': (0.210, 0, 0.006),
        'sight_rear': (0.012, 0, 0.0315), 'sight_front': (0.195, 0, 0.0315), 'ejection': (0.120, -0.011, 0.020),
    }
    finish('vis_wz35', grips, metal, None, points, ebonite, steel, size=1024)


BUILD = {
    'kar98k': lambda: mauser('kar98k'), 'kbk_wz29': lambda: mauser('kbk_wz29', polish=True), 'mp38': mp38, 'vis_wz35': vis,
    'gew98': lambda: mauser('gew98', long=True), 'kb_wz98a': lambda: mauser('kb_wz98a', polish=True, long=True),
    'kar98k_zf': lambda: mauser('kar98k_zf', scoped=True), 'kbk_wz29_scoped': lambda: mauser('kbk_wz29_scoped', polish=True, scoped=True),
    'mg34': mg34, 'rkm_wz28': bar28, 'p08': p08,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
