"""Preview renders of an exported glb (emplaced weapons, or any weapon) from several views, in Cycles with a
sky-like world so metal reflects something. LODs are hidden.
Usage: blender -b --factory-startup --python tools/blender/preview_emplaced.py -- in.glb out_prefix [views...]
Views: front back left right q34 q34b top close eye (eye: from the SIGHT_EYE empty along the bore)."""
import sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
views = argv[2:] or ['q34', 'left', 'front', 'back', 'right', 'close']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scn = bpy.context.scene
for o in scn.objects:
    if 'lod1' in o.name:
        o.hide_render = True
objs = [o for o in scn.objects if o.type == 'MESH' and not o.hide_render]
mn = Vector((1e9,) * 3)
mx = Vector((-1e9,) * 3)
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn = Vector(map(min, mn, w))
        mx = Vector(map(max, mx, w))
ctr = (mn + mx) / 2
size = (mx - mn).length
scn.render.engine = 'CYCLES'
scn.cycles.samples = 40
scn.cycles.device = 'CPU'
scn.render.resolution_x, scn.render.resolution_y = 1200, 800
world = bpy.data.worlds.new('w')
scn.world = world
world.use_nodes = True
nt = world.node_tree
bg = nt.nodes['Background']
tc = nt.nodes.new('ShaderNodeTexCoord')
sep = nt.nodes.new('ShaderNodeSeparateXYZ')
nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.18, 0.16, 0.13, 1)
ramp.color_ramp.elements[1].color = (0.55, 0.65, 0.8, 1)
ramp.color_ramp.elements[0].position = 0.48
ramp.color_ramp.elements[1].position = 0.62
nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
bg.inputs['Strength'].default_value = 0.8
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
scn.collection.objects.link(sun)
sun.data.energy = 3.5
sun.data.angle = 0.05
sun.rotation_euler = (0.85, 0.2, 0.6)
# ground
bpy.ops.mesh.primitive_plane_add(size=size * 6, location=(ctr.x, ctr.y, mn.z - 0.001))
gm = bpy.data.materials.new('ground')
gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.20, 0.18, 0.14, 1)
gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.95
bpy.context.active_object.data.materials.append(gm)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scn.collection.objects.link(cam)
scn.camera = cam
cam.data.lens = 50
cam.data.clip_start = 0.01
eye = scn.objects.get('SIGHT_EYE')
muzzle = scn.objects.get('MUZZLE')
# glTF import: game forward (-Z glTF) is Blender +Y.
D = {
    'front': Vector((0, 1.3, 0.25)), 'back': Vector((0, -1.3, 0.3)), 'left': Vector((-1.3, 0, 0.15)),
    'right': Vector((1.3, 0, 0.15)), 'q34': Vector((-0.75, 0.85, 0.5)), 'q34b': Vector((0.8, -0.8, 0.55)),
    'top': Vector((0.001, 0.0, 1.5)),
}
for v in views:
    target = ctr
    if v == 'close':
        target = ctr + (mx - ctr) * Vector((0, -0.3, 0.3))
        cam.location = target + Vector((-0.45, -0.4, 0.3)) * size * 0.6
        cam.data.lens = 50
    elif v == 'eye' and eye and muzzle:
        e = eye.matrix_world.translation
        m = muzzle.matrix_world.translation
        cam.location = e
        target = m
        cam.data.lens = 35
    else:
        cam.location = ctr + D[v] * size
        cam.data.lens = 50
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scn.render.filepath = f'{out}_{v}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', scn.render.filepath)
