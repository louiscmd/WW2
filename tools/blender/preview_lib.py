"""Shared preview rendering: orthographic or perspective views of the current scene (EEVEE)."""
import math
import bpy


def setup(bg=(0.5, 0.52, 0.55)):
    scn = bpy.context.scene
    eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    scn.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in eng else 'BLENDER_EEVEE_NEXT'
    w = bpy.data.worlds.new('w')
    scn.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*bg, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    for name, rot, e in (('key', (50, 0, 35), 3.5), ('fill', (60, 0, -140), 1.2)):
        l = bpy.data.lights.new(name, 'SUN')
        l.energy = e
        o = bpy.data.objects.new(name, l)
        scn.collection.objects.link(o)
        o.rotation_euler = tuple(math.radians(a) for a in rot)
    cd = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cd)
    scn.collection.objects.link(cam)
    scn.camera = cam
    return cam


def shot(cam, path, loc, target, ortho=None, lens=50, res=(800, 1000)):
    from mathutils import Vector
    scn = bpy.context.scene
    cam.data.type = 'ORTHO' if ortho else 'PERSP'
    if ortho:
        cam.data.ortho_scale = ortho
    cam.data.lens = lens
    cam.location = loc
    dvec = Vector(target) - Vector(loc)
    cam.rotation_euler = dvec.to_track_quat('-Z', 'Y').to_euler()
    scn.render.resolution_x, scn.render.resolution_y = res
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)
