"""Renders the Red Army soldier of 1942 (soldier_su.glb on soldier.glb's body) dressed as the game dresses him,
beside a German of 1939-42 for scale: SSh-40 with the veshchmeshok and greatcoat roll, pilotka without the pack.
Usage: blender -b --factory-startup --python tools/blender/preview_soldier_su.py -- out_prefix"""
import os
import sys

import bpy

sys.path.append(os.path.dirname(__file__))
import preview_lib as PL  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:]
out = argv[0]
MODELS = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models')
TINT = {
    'de': {'uniform': 0x5f6556, 'skin': 0xd9a585, 'legwear': 0x17130f, 'boots': 0x15110d, 'helmet': 0x4f5548, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    'su': {'uniform': 0x7a7350, 'skin': 0xd9a585, 'legwear': 0x1a1612, 'boots': 0x1a1612, 'helmet': 0x4b5236, 'leather': 0x4a301c, 'canvas': 0x6f6a4c, 'metal_paint': 0x4b5236},
}
FIGS = [('de', -0.9, ('helmet_m35', 'breadbag')), ('su', 0.0, ('helmet_ssh40', 'pack_su')), ('su', 0.9, ('cap_su',))]


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def tint(o, nat):
    for i, m in enumerate(o.data.materials):
        if m is None:
            continue
        b0 = m.name.split('.')[0]
        if b0 not in TINT[nat]:
            continue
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


bpy.ops.wm.read_factory_settings(use_empty=True)
for nat, dx, extra in FIGS:
    show = {'body', f'{nat}_kit', *extra}
    for f in ('soldier.glb',) + (('soldier_su.glb',) if nat == 'su' else ()):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, f))
        new = [o for o in bpy.data.objects if o not in before]
        for r in [o for o in new if o.parent is None]:
            r.location.x += dx
        for o in new:
            if o.type != 'MESH':
                continue
            n = o.name.split('.')[0]
            o.hide_render = n not in show and o.data.name.split('.')[0] not in show
            tint(o, nat)
cam = PL.setup()
PL.shot(cam, out + '_front.png', (0, -12, 0.95), (0, 0, 0.95), ortho=2.6, res=(1200, 900))
PL.shot(cam, out + '_back.png', (0, 12, 0.95), (0, 0, 0.95), ortho=2.6, res=(1200, 900))
PL.shot(cam, out + '_34.png', (3.0, -5.0, 1.6), (0, 0, 0.95), lens=40, res=(1200, 900))
PL.shot(cam, out + '_head.png', (0.3, -0.75, 1.7), (0.0, 0, 1.62), lens=55, res=(600, 600))
PL.shot(cam, out + '_head2.png', (1.2, -0.75, 1.7), (0.9, 0, 1.62), lens=55, res=(600, 600))
PL.shot(cam, out + '_waist.png', (0.3, -0.85, 1.1), (0.0, 0, 0.9), lens=40, res=(600, 700))
