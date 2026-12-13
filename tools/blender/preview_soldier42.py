"""Renders the 1942 soldiers (El Alamein: soldier_desert.glb on soldier.glb's body) dressed as the game dresses them: British corporal (Mk II,
small pack), British lance corporal (Mk II with net), British private in khaki drill; Afrikakorps Unteroffizier
(sand M35), Gefreiter (Tropenhelm, bread bag) and Schuetze (tropical side cap, pack). Front, back, 3/4 and side
views plus close-ups.
Usage: blender -b --factory-startup --python tools/blender/preview_soldier42.py -- out_prefix [glb [desert_glb]]"""
import os
import sys

import bpy

sys.path.append(os.path.dirname(__file__))
import preview_lib as PL  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:]
out = argv[0]
GLB = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier.glb')
# the British and Afrikakorps kit, headgear and levels of detail (same skeleton; the body is soldier.glb's)
DESERT = argv[2] if len(argv) > 2 else os.path.join(os.path.dirname(GLB), 'soldier_desert.glb')
# the game's colours (src/entities/riggedSoldier.ts VARIANT_COLOURS)
TINT = {
    'pl': {'uniform': 0x6b6a45, 'skin': 0xd9a585, 'legwear': 0x5d5a3c, 'boots': 0x3a2414, 'helmet': 0x5a5c42, 'leather': 0x4a2e1a, 'canvas': 0x6b6547, 'metal_paint': 0x58593f},
    'de': {'uniform': 0x5f6556, 'skin': 0xd9a585, 'legwear': 0x17130f, 'boots': 0x15110d, 'helmet': 0x4f5548, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    'us': {'uniform': 0x6b6247, 'trousers': 0x5a5540, 'skin': 0xd9a585, 'legwear': 0x9a8f6a, 'boots': 0x5a3520, 'helmet': 0x4a4c34, 'leather': 0x5a3520, 'canvas': 0x8f8462, 'metal_paint': 0x4a4c34},
    'de44': {'uniform': 0x5d5f52, 'skin': 0xd9a585, 'legwear': 0x6a6550, 'boots': 0x15110d, 'helmet': 0x50544a, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    'uk': {'uniform': 0x6a5a3c, 'skin': 0xd9a585, 'legwear': 0xb3a27a, 'boots': 0x2e2015, 'helmet': 0x7f7254, 'leather': 0x3a2a1a, 'canvas': 0xb3a27a, 'metal_paint': 0x76694a},
    'ukkd': {'uniform': 0xa38d64, 'skin': 0xd9a585, 'legwear': 0xb3a27a, 'boots': 0x2e2015, 'helmet': 0x7f7254, 'leather': 0x3a2a1a, 'canvas': 0xb3a27a, 'metal_paint': 0x76694a},
    'dak': {'uniform': 0x6f6745, 'skin': 0xd9a585, 'legwear': 0x7a6446, 'boots': 0x7a6446, 'helmet': 0xa59269, 'leather': 0x6b5a3b, 'canvas': 0x8a7d58, 'metal_paint': 0x6e6a50},
    'dakf': {'uniform': 0x9c9068, 'skin': 0xd9a585, 'legwear': 0x7a6446, 'boots': 0x7a6446, 'helmet': 0xa59269, 'leather': 0x6b5a3b, 'canvas': 0x8a7d58, 'metal_paint': 0x6e6a50},
}
# (tint, variant, x, meshes shown besides body and kit)
FIGS = [
    ('uk', 'uk', -2.0, ('helmet_brodie', 'uk_patch_hd', 'uk_rank_cpl', 'pack_uk')),
    ('uk', 'uk', -1.2, ('helmet_brodie', 'helmet_brodie_net', 'uk_patch_hd', 'uk_rank_lcpl')),
    ('ukkd', 'uk', -0.4, ('helmet_brodie', 'uk_patch_hd')),
    ('dak', 'dak', 0.4, ('helmet_dak', 'dak_rank_uffz')),
    ('dakf', 'dak', 1.2, ('helmet_tropen', 'dak_rank_gefr', 'breadbag')),
    ('dak', 'dak', 2.0, ('cap_de', 'pack')),
]


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def base_name(n):
    return n.split('.')[0]


bpy.ops.wm.read_factory_settings(use_empty=True)
figs = {}
for tint, nat, dx, extra in FIGS:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=GLB)
    bpy.ops.import_scene.gltf(filepath=DESERT)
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
            if b0 in TINT[tint]:
                mm = m.copy()
                nt = mm.node_tree
                b = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
                link = next((l for l in nt.links if l.to_socket == b.inputs['Base Color']), None)
                if link:
                    mix = nt.nodes.new('ShaderNodeMix')
                    mix.data_type = 'RGBA'
                    mix.blend_type = 'MULTIPLY'
                    mix.inputs['Factor'].default_value = 1.0
                    mix.inputs['B'].default_value = lin(TINT[tint][b0])
                    nt.links.new(link.from_socket, mix.inputs['A'])
                    nt.links.remove(link)
                    nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
                else:
                    b.inputs['Base Color'].default_value = lin(TINT[tint][b0])
                o.data.materials[i] = mm
cam = PL.setup()
W, H = (1800, 900)
PL.shot(cam, out + '_front.png', (0, -12, 0.95), (0, 0, 0.95), ortho=4.8, res=(W, H))
PL.shot(cam, out + '_back.png', (0, 12, 0.95), (0, 0, 0.95), ortho=4.8, res=(W, H))
PL.shot(cam, out + '_34.png', (4.5, -7.5, 2.0), (0, 0, 0.95), lens=40, res=(W, H))
shown = {dx: {o: o.hide_render for o in objs if o.type == 'MESH'} for dx, objs in figs.items()}
for nat_x, tag in ((-2.0, 'ukcpl'), (0.4, 'dak')):
    for dx, objs in shown.items():
        for o, h in objs.items():
            o.hide_render = h or dx != nat_x
    PL.shot(cam, out + f'_side_{tag}.png', (nat_x + 3.0, 0.0, 1.0), (nat_x, 0, 0.95), ortho=2.0, res=(700, 900))
for objs in shown.values():
    for o, h in objs.items():
        o.hide_render = h
for nat_x, tag in ((-2.0, 'ukcpl'), (-1.2, 'uknet'), (0.4, 'dakm35'), (1.2, 'tropen'), (2.0, 'cap')):
    PL.shot(cam, out + f'_head_{tag}.png', (nat_x + 0.35, -0.75, 1.7), (nat_x, 0, 1.62), lens=55, res=(600, 600))
for nat_x, tag in ((-2.0, 'ukcpl'), (0.4, 'dak')):
    PL.shot(cam, out + f'_backc_{tag}.png', (nat_x - 0.4, 0.95, 1.4), (nat_x, 0, 1.2), lens=40, res=(600, 700))
    PL.shot(cam, out + f'_waist_{tag}.png', (nat_x + 0.3, -0.85, 1.1), (nat_x, 0, 0.9), lens=40, res=(600, 700))
    PL.shot(cam, out + f'_legs_{tag}.png', (nat_x + 0.35, -0.9, 0.35), (nat_x, 0, 0.25), lens=45, res=(600, 500))
    PL.shot(cam, out + f'_arm_{tag}.png', (nat_x + 0.62, -0.12, 1.4), (nat_x + 0.15, 0, 1.33), lens=35, res=(600, 600))
