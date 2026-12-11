"""Renders check previews of exported weapon GLBs in one Blender session: side, three-quarter and the sight picture
(the camera on the line from `sight_rear` to `sight_front`, a few centimetres behind the rear sight, as the game
aims it: the front sight must sit exactly in the rear notch or the centre of the aperture).
Usage: blender -b --factory-startup --python tools/blender/preview44.py -- <out_dir> id [id ...]"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out_dir, ids = argv[0], argv[1:]
SRC = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'weapons')
# eye to rear sight (m) for the sight picture, as in the game (src/game/viewmodel.ts EYE_RELIEF)
RELIEF = {'m1garand': 0.12, 'thompson': 0.14, 'bar': 0.13, 'mp40': 0.27, 'mg42': 0.40, 'stg44': 0.30, 'bazooka': 0.11, 'panzerfaust': 0.42,
          'm1911': 0.38, 'p38': 0.38, 'g43': 0.22, 'm1903a4': 0.06, 'g43_zf4': 0.06}


def setup(view, objs, pts):
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 32
    scn.cycles.device = 'CPU'
    world = bpy.data.worlds.new('w')
    scn.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.42, 0.50, 0.58, 1) if view == 'sight' else (0.05, 0.05, 0.055, 1)
    bg.inputs['Strength'].default_value = 1.0 if view == 'sight' else 0.6
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector(map(min, mn, w))
            mx = Vector(map(max, mx, w))
    ctr = (mn + mx) / 2
    size = (mx - mn).length
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    if view == 'sight':
        scn.render.resolution_x, scn.render.resolution_y = 1000, 700
        rear, front = pts['sight_rear'], pts['sight_front']
        d = (front - rear).normalized()
        cam.location = rear - d * RELIEF.get(view_id, 0.22)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = 50
        cam.data.sensor_fit = 'VERTICAL'
        cam.data.angle = math.radians(24)
        cam.data.clip_start = 0.005
    else:
        scn.render.resolution_x, scn.render.resolution_y = 1400, 700
        cam.data.lens = 50
        off = Vector((0, -size * 1.35, size * 0.10)) if view == 'side' else Vector((size * 0.5, -size * 0.75, size * 0.35))
        cam.location = ctr + off
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for i, (loc, e) in enumerate([((1, -2, 2), 600), ((-2, 1, 1.5), 250), ((0, 2, -1), 120)]):
        L = bpy.data.objects.new(f'l{i}', bpy.data.lights.new(f'l{i}', 'AREA'))
        scn.collection.objects.link(L)
        L.data.energy = e * max(size, 0.5)
        L.data.size = 1.5
        L.location = ctr + Vector(loc) * max(size, 0.5)
        L.rotation_euler = (ctr - L.location).to_track_quat('-Z', 'Y').to_euler()


for view_id in ids:
    for view in ('side', 'three', 'sight'):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, f'{view_id}.glb'))
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and 'lod' not in o.name]
        for o in bpy.context.scene.objects:
            if 'lod' in o.name:
                o.hide_render = True
        pts = {o.name: o.matrix_world.translation.copy() for o in bpy.context.scene.objects if o.type == 'EMPTY'}
        if view == 'sight' and ('sight_rear' not in pts or 'sight_front' not in pts):
            continue
        setup(view, objs, pts)
        bpy.context.scene.render.filepath = os.path.join(out_dir, f'{view_id}_{view}.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', view_id, view)
