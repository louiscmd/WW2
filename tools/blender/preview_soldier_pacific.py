"""Renders the Tarawa soldiers of soldier_pacific.glb dressed as the game dresses them: Japanese Special Naval
Landing Force seaman (Type 90 helmet with the anchor badge) and petty officer (helmet net, haversack), US Marine
private first class (M1 with the camouflage cover) and sergeant (bare M1, pack). Front, back, 3/4, side views and
close-ups.
Usage: blender -b --factory-startup --python tools/blender/preview_soldier_pacific.py -- out_prefix [glb]"""
import os
import sys

import bpy

sys.path.append(os.path.dirname(__file__))
import preview_lib as PL  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:]
out = argv[0]
GLB = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier_pacific.glb')
# the game's colours (src/entities/riggedSoldier.ts VARIANT_COLOURS)
TINT = {
    'jp': {'uniform': 0x5c5e3c, 'skin': 0xd9a585, 'legwear': 0x6e6448, 'boots': 0x3e2a1a, 'helmet': 0x4f5034, 'leather': 0x4a3020, 'canvas': 0x7a7050, 'metal_paint': 0x4f5034},
    'usmc': {'uniform': 0x6f7357, 'skin': 0xd9a585, 'legwear': 0x9a8f6a, 'boots': 0x6a4a30, 'helmet': 0x4c4f36, 'leather': 0x5a3a22, 'canvas': 0x7f7a58, 'metal_paint': 0x4c4f36},
}
FIGS = [
    ('jp', -1.2, ('helmet_t90', 'jp_rank_sea')),
    ('jp', -0.4, ('helmet_t90', 'helmet_t90_net', 'jp_rank_po', 'breadbag')),
    ('usmc', 0.4, ('helmet_m1', 'helmet_m1_cover', 'usmc_rank_pfc')),
    ('usmc', 1.2, ('helmet_m1', 'usmc_rank_sgt', 'pack_us')),
]


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def base_name(n):
    """glTF mesh name without Blender's .001 and the primitive suffix."""
    return n.split('.')[0]


bpy.ops.wm.read_factory_settings(use_empty=True)
figs = {}
for nat, dx, extra in FIGS:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=GLB)
    new = [o for o in bpy.data.objects if o not in before]
    figs[dx] = new
    for r in [o for o in new if o.parent is None]:
        r.location.x += dx
    show = {'body', f'{nat}_kit', *extra}
    for o in new:
        if o.type != 'MESH':
            continue
        o.hide_render = base_name(o.name) not in show and base_name(o.data.name) not in show
        for i, m in enumerate(o.data.materials):
            if m is None:
                continue
            b0 = m.name.split('.')[0]
            if b0 in TINT[nat]:
                mm = m.copy()
                nt = mm.node_tree
                b = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
                link = next((l for l in nt.links if l.to_socket == b.inputs['Base Color']), None)
                if link:
                    mix = nt.nodes.new('ShaderNodeMix')
                    mix.data_type = 'RGBA'
                    mix.blend_type = 'MULTIPLY'
                    mix.inputs['Factor'].default_value = 1.0
                    mix.inputs['B'].default_value = lin(TINT[nat][b0])
                    nt.links.new(link.from_socket, mix.inputs['A'])
                    nt.links.remove(link)
                    nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
                else:
                    b.inputs['Base Color'].default_value = lin(TINT[nat][b0])
                o.data.materials[i] = mm
cam = PL.setup()
W, H = (1500, 900)
PL.shot(cam, out + '_front.png', (0, -12, 0.95), (0, 0, 0.95), ortho=3.4, res=(W, H))
PL.shot(cam, out + '_back.png', (0, 12, 0.95), (0, 0, 0.95), ortho=3.4, res=(W, H))
PL.shot(cam, out + '_34.png', (3.5, -6.0, 1.8), (0, 0, 0.95), lens=40, res=(W, H))
for nat_x, tag in ((-1.2, 'jp'), (0.4, 'usmc')):
    PL.shot(cam, out + f'_head_{tag}.png', (nat_x + 0.35, -0.75, 1.7), (nat_x, 0, 1.62), lens=55, res=(600, 600))
    PL.shot(cam, out + f'_waist_{tag}.png', (nat_x + 0.3, -0.85, 1.1), (nat_x, 0, 0.9), lens=40, res=(600, 700))
    PL.shot(cam, out + f'_side_{tag}.png', (nat_x + 3.0, 0.0, 1.0), (nat_x, 0, 0.95), ortho=2.0, res=(700, 900))
