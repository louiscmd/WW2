"""Renders an exported vehicle GLB in a three-quarter view (for checking models).
Usage: Blender -b --factory-startup --python tools/blender/preview_vehicle.py -- in.glb out.png [front|rear|side|top]"""
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
view = argv[2] if len(argv) > 2 else 'front'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scn = bpy.context.scene
objs = [o for o in scn.objects if o.type == 'MESH']
lo = Vector((1e9, 1e9, 1e9))
hi = -lo
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector((min(lo[i], w[i]) for i in range(3)))
        hi = Vector((max(hi[i], w[i]) for i in range(3)))
ctr = (lo + hi) / 2
size = max(hi - lo)
# ground
bpy.ops.mesh.primitive_plane_add(size=size * 6, location=(ctr.x, ctr.y, lo.z))
g = bpy.context.active_object
gm = bpy.data.materials.new('ground')
gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.25, 0.23, 0.2, 1)
g.data.materials.append(gm)
scn.render.engine = 'CYCLES'
scn.cycles.samples = 48
scn.cycles.device = 'CPU'
scn.render.resolution_x, scn.render.resolution_y = 1000, 620
world = bpy.data.worlds.new('w')
scn.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.7
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scn.collection.objects.link(cam)
scn.camera = cam
cam.data.lens = 40
d = size * 1.45
# glTF -Z (front) becomes Blender +Y after import
dirs = {'front': Vector((0.75, 1.0, 0.45)), 'rear': Vector((-0.8, -1.0, 0.5)), 'side': Vector((1.0, 0.0, 0.25)), 'top': Vector((0.3, 0.4, 1.3))}
cam.location = ctr + dirs[view].normalized() * d
cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
scn.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
sun.data.energy = 3.5
scn.render.filepath = out
bpy.ops.render.render(write_still=True)
