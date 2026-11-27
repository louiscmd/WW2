"""Renders a turntable-style preview of an exported weapon GLB (for checking models).
Usage: Blender -b --factory-startup --python tools/blender/preview.py -- in.glb out.png [view]"""
import math, sys, bpy
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
view = argv[2] if len(argv) > 2 else 'side'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and 'lod' not in o.name]
for o in bpy.context.scene.objects:
    if 'lod' in o.name: o.hide_render = True
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
ctr = (mn + mx) / 2; size = (mx - mn).length
scn = bpy.context.scene
scn.render.engine = 'CYCLES'; scn.cycles.samples = 48; scn.cycles.device = 'CPU'
scn.render.resolution_x, scn.render.resolution_y = 1400, 700
world = bpy.data.worlds.new('w'); scn.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.05, 0.055, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
cam.data.lens = 50
if view == 'side':
    d = Vector((0, -size * 1.35, size * 0.10))
elif view == 'close':
    d = Vector((-size * 0.25, -size * 0.35, size * 0.22)); ctr = ctr + Vector((-size * 0.12, 0, 0))
else:
    d = Vector((size * 0.5, -size * 0.75, size * 0.35))
cam.location = ctr + d
cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
for i, (loc, e) in enumerate([((1, -2, 2), 600), ((-2, 1, 1.5), 250), ((0, 2, -1), 120)]):
    L = bpy.data.objects.new(f'l{i}', bpy.data.lights.new(f'l{i}', 'AREA')); scn.collection.objects.link(L)
    L.data.energy = e * size; L.data.size = 1.5
    L.location = ctr + Vector(loc) * size
    L.rotation_euler = (ctr - L.location).to_track_quat('-Z', 'Y').to_euler()
scn.render.filepath = out
bpy.ops.render.render(write_still=True)
print('RENDERED', out)
