"""Renders the exported soldier: rest pose or a frame of an animation.
Usage: Blender -b --factory-startup --python tools/blender/preview_soldier.py -- in.glb out.png [anim] [frame]"""
import sys, bpy
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
anim = argv[2] if len(argv) > 2 else None
frame = int(argv[3]) if len(argv) > 3 else 1
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scn = bpy.context.scene
hide = ('helmet_wz31', 'pl_pouch', 'pl_gasmask', 'pack')
for o in scn.objects:
    if any(o.name.startswith(h) for h in hide): o.hide_render = True
col = {'uniform': (0.15, 0.17, 0.13, 1), 'legwear': (0.02, 0.018, 0.015, 1), 'helmet': (0.12, 0.13, 0.11, 1), 'leather': (0.02, 0.018, 0.015, 1), 'canvas': (0.18, 0.17, 0.12, 1), 'metal_paint': (0.12, 0.13, 0.11, 1)}
for m in bpy.data.materials:
    if m.name in col and m.node_tree:
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b: b.inputs['Base Color'].default_value = col[m.name]
rig = next(o for o in scn.objects if o.type == 'ARMATURE')
if anim:
    act = bpy.data.actions.get(anim)
    if rig.animation_data:
        for t in rig.animation_data.nla_tracks: t.mute = True
    rig.animation_data_create(); rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception: pass
scn.frame_set(frame)
scn.render.engine = 'CYCLES'; scn.cycles.samples = 32; scn.cycles.device = 'CPU'
scn.render.resolution_x, scn.render.resolution_y = 700, 900
world = bpy.data.worlds.new('w'); scn.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.38, 0.42, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
cam.data.lens = 50
ctr = Vector((0, 0, 0.95))
cam.location = Vector((1.6, -2.9, 1.25))
cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scn.collection.objects.link(sun)
sun.data.energy = 3.0; sun.rotation_euler = (0.8, 0.2, 0.6)
scn.render.filepath = out
bpy.ops.render.render(write_still=True)
print('RENDERED', out)
