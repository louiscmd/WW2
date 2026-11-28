"""Renders the exported soldier.glb as the game dresses it: German (left) and Polish (right), front, 3/4,
back and a close-up. Usage: blender -b --factory-startup --python tools/blender/preview_soldier2.py -- out_prefix [anim frame]"""
import sys, os, bpy, math
sys.path.append(os.path.dirname(__file__))
import preview_lib as PL
argv = sys.argv[sys.argv.index('--') + 1:]
out = argv[0]
anim = argv[1] if len(argv) > 1 else None
frame = int(argv[2]) if len(argv) > 2 else 1
GLB = os.environ.get('SOLDIER_GLB') or os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier.glb')
TINT = {
    'de': {'uniform': 0x5f6556, 'skin': 0xd9a585, 'legwear': 0x17130f, 'boots': 0x15110d, 'helmet': 0x4f5548, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    'pl': {'uniform': 0x6b6a45, 'skin': 0xd9a585, 'legwear': 0x5d5a3c, 'boots': 0x3a2414, 'helmet': 0x5a5c42, 'leather': 0x4a2e1a, 'canvas': 0x6b6547, 'metal_paint': 0x58593f},
}
def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)
bpy.ops.wm.read_factory_settings(use_empty=True)
for k, (nat, dx) in enumerate((('de', -0.55), ('pl', 0.55))):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=GLB)
    new = [o for o in bpy.data.objects if o not in before]
    root = [o for o in new if o.parent is None]
    for r in root:
        r.location.x += dx
    for o in new:
        if o.type != 'MESH':
            continue
        n = o.name
        hide = n.startswith('fp_arms') or n.startswith('lod') or n.startswith('cap_') or (n.startswith('de_kit') and nat != 'de') or (n.startswith('pl_kit') and nat != 'pl') \
            or (n.startswith('helmet_m35') and nat != 'de') or (n.startswith('helmet_wz31') and nat != 'pl') or n.startswith('pack')
        o.hide_render = hide
        for i, m in enumerate(o.data.materials):
            if m is None:
                continue
            base = m.name.split('.')[0]
            if base in TINT[nat]:
                mm = m.copy()
                nt = mm.node_tree
                b = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
                link = next((l for l in nt.links if l.to_socket == b.inputs['Base Color']), None)
                if link:  # textured: tint x texture, as the game does
                    mix = nt.nodes.new('ShaderNodeMix')
                    mix.data_type = 'RGBA'
                    mix.blend_type = 'MULTIPLY'
                    mix.inputs['Factor'].default_value = 1.0
                    mix.inputs['B'].default_value = lin(TINT[nat][base])
                    nt.links.new(link.from_socket, mix.inputs['A'])
                    nt.links.remove(link)
                    nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
                else:
                    b.inputs['Base Color'].default_value = lin(TINT[nat][base])
                o.data.materials[i] = mm
    if anim:
        rig = next(o for o in new if o.type == 'ARMATURE')
        act = bpy.data.actions.get(anim)
        if rig.animation_data is None:
            rig.animation_data_create()
        for tr in list(rig.animation_data.nla_tracks):
            tr.mute = tr.name != anim
cam = PL.setup()
bpy.context.scene.frame_set(frame)
PL.shot(cam, out + '_front.png', (0, -6, 0.95), (0, 0, 0.95), ortho=2.0, res=(1000, 900))
PL.shot(cam, out + '_34.png', (2.6, -3.6, 1.5), (0, 0, 0.95), lens=48, res=(1000, 900))
PL.shot(cam, out + '_back.png', (0, 6, 0.95), (0, 0, 0.95), ortho=2.0, res=(1000, 900))
PL.shot(cam, out + '_close.png', (-0.15, -1.25, 1.45), (-0.55, 0, 1.3), lens=50, res=(900, 900))
for nat, dx in (('de', -0.55), ('pl', 0.55)):
    PL.shot(cam, out + f'_head_{nat}_front.png', (dx, -0.9, 1.66), (dx, 0, 1.64), lens=60, res=(600, 600))
    PL.shot(cam, out + f'_head_{nat}_side.png', (dx + 0.9, -0.15, 1.66), (dx, -0.05, 1.64), lens=60, res=(600, 600))
for nat, dx in (('de', -0.55), ('pl', 0.55)):
    PL.shot(cam, out + f'_waist_{nat}.png', (dx + 0.35, -0.75, 1.15), (dx, 0, 0.98), lens=45, res=(600, 600))
    PL.shot(cam, out + f'_backc_{nat}.png', (dx - 0.4, 0.85, 1.3), (dx, 0, 1.1), lens=40, res=(600, 600))
# caps instead of helmets
for o in bpy.data.objects:
    if o.type != 'MESH':
        continue
    if o.name.startswith('helmet_'):
        o.hide_render = True
    if o.name.startswith('cap_'):
        side = 'de' if o.matrix_world.translation.x < 0 or any((o.matrix_world @ v.co).x < 0 for v in o.data.vertices[:1]) else 'pl'
for nat, dx in (('de', -0.55), ('pl', 0.55)):
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith('cap_'):
            x = (o.matrix_world @ o.data.vertices[0].co).x if not o.parent else 0
for o in bpy.data.objects:
    if o.type == 'MESH' and o.name.startswith('cap_'):
        # each imported soldier carries both caps; show the one of its nation
        root = o
        while root.parent:
            root = root.parent
        nat = 'de' if root.location.x < 0 else 'pl'
        o.hide_render = not o.name.startswith('cap_' + nat)
for nat, dx in (('de', -0.55), ('pl', 0.55)):
    PL.shot(cam, out + f'_cap_{nat}_front.png', (dx + 0.3, -0.8, 1.7), (dx, 0, 1.66), lens=60, res=(600, 600))
    PL.shot(cam, out + f'_cap_{nat}_side.png', (dx + 0.9, -0.1, 1.7), (dx, -0.05, 1.66), lens=60, res=(600, 600))
