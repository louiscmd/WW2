"""Cloth detail for the soldier: folds, creases and contact shadows baked into textures.

For each nation's garments (tunic, skirt, trousers, boots or puttees and shoes):
1. UVs: the body's multi-tile (UDIM) layout is packed into one 0-1 atlas per nation (glTF has no UDIM).
2. Folds: a finely subdivided copy of each garment is displaced by a fold field that knows where cloth
   folds on a body: bunching inside the elbow and at the cuff, drag folds from the armpit, gathering
   above and below the belt, soft vertical folds in the skirt, creases behind the knee, trousers bunched
   over the boot tops or bloused over the puttees, puttee wraps, leather creases at the ankle.
3. Normal map: baked from the detailed copy onto the game mesh (tangent space).
4. Detail map: ambient occlusion with all of that nation's kit in place (straps, pouches, collar and belt
   shade the cloth under them), a little mud toward the feet and some uneven wear, as a near-white
   multiplier: the game still tints the material per uniform variant.
"""
import math

import bmesh
import bpy
from mathutils import Vector, noise

import soldier_clothes as SC

TAU = 2 * math.pi


def _select(objs, active):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def cylinder_uvs(ob, cy, per_m=2.28):
    """UVs for a generated tube (the skirt): around = arc length, up = height, at the body's texel density."""
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv = me.uv_layers.active.data
    for f in me.polygons:
        angs = [math.atan2(me.vertices[me.loops[li].vertex_index].co.y - cy, me.vertices[me.loops[li].vertex_index].co.x) for li in f.loop_indices]
        base = angs[0]
        for li, a in zip(f.loop_indices, angs):
            while a - base > math.pi:
                a -= TAU
            while a - base < -math.pi:
                a += TAU
            co = me.vertices[me.loops[li].vertex_index].co
            r = math.hypot(co.x, co.y - cy)
            uv[li].uv = (a * r * per_m, co.z * per_m)


def pack(objs, margin=0.003):
    """Packs the UV islands of several objects together into the 0-1 square."""
    for o in objs:
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
        for d in o.data.uv_layers.active.data:
            d.uv = (d.uv.x / 10.0, d.uv.y / 10.0)
    _select(objs, objs[0])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, scale=True, margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
    us = [d.uv for o in objs for d in o.data.uv_layers.active.data]
    print('PACKED', [o.name for o in objs], 'u', round(min(u.x for u in us), 3), round(max(u.x for u in us), 3),
          'v', round(min(u.y for u in us), 3), round(max(u.y for u in us), 3))


def transfer_uvs(ob, src):
    if not ob.data.uv_layers:
        ob.data.uv_layers.new(name='UVMap')
    dt = ob.modifiers.new('uv', 'DATA_TRANSFER')
    dt.object = src
    dt.use_loop_data = True
    dt.data_types_loops = {'UV'}
    dt.loop_mapping = 'POLYINTERP_NEAREST'
    _select([ob], ob)
    bpy.ops.object.modifier_apply(modifier=dt.name)


# ------------------------------------------------------------------------------------------------
# Fold field
# ------------------------------------------------------------------------------------------------
def _g(x):
    return math.exp(-x * x)


def fold(p, kind, J, nation):
    """Displacement (metres, along the surface normal) of cloth at point p for a garment kind."""
    h = 0.0012 * noise.noise(p * 16.0) + 0.0005 * noise.noise(p * 40.0)
    belt = J['waist'].z - 0.005
    cy = J['pelvis'].y
    ang = math.atan2(p.y - cy, p.x)
    if kind == 'tunic':
        for s, sx in (('L', 1), ('R', -1)):
            sh, el, wr = J[f'shoulder.{s}'], J[f'elbow.{s}'], J[f'wrist.{s}']
            ax = (wr - el).normalized()
            d = p - el
            t = d.dot(ax)
            rad = d - ax * t
            front = max(0.0, -rad.normalized().y) if rad.length > 1e-4 else 0.0
            if rad.length < 0.09:
                # bunching inside the elbow
                h += _g(d.length / 0.075) * (0.3 + 0.7 * front) * 0.0045 * math.sin(t / 0.019 * TAU + 2.0 * noise.noise(p * 22.0))
                # bunching above the cuff
                L = (wr - el).length
                h += _g((t - L + 0.035) / 0.035) * 0.003 * math.sin(t / 0.013 * TAU + 1.5 * noise.noise(p * 30.0))
            # upper arm: a few long folds along the sleeve
            ua = (el - sh).normalized()
            du = p - sh
            tu = du.dot(ua)
            radu = du - ua * tu
            if 0.05 < tu < (el - sh).length and radu.length < 0.09:
                a2 = math.atan2(radu.dot(Vector((0, -1, 0))), radu.dot(Vector((sx, 0, 0))))
                h += 0.0022 * math.sin(a2 * 3 + tu * 25 + 2 * noise.noise(p * 9.0))
            # drag folds radiating from the armpit
            ap = Vector((sh.x - sx * 0.05, sh.y, sh.z - 0.1))
            da = p - ap
            if da.length < 0.2:
                a3 = math.atan2(da.z, da.x * sx)
                h += _g(da.length / 0.09) * 0.0032 * math.sin(a3 * 7 + 3 * noise.noise(p * 10.0))
        # gathered above the belt all round
        h += _g((p.z - (belt + 0.035)) / 0.035) * 0.004 * math.sin(ang * 26 + 2.0 * noise.noise(p * 12.0))
        # long soft folds down the back from the shoulder blades
        if p.y > cy + 0.03:
            h += _g((p.z - (J['chest'].z - 0.05)) / 0.15) * 0.0022 * math.sin(p.x / 0.045 * TAU + 2 * noise.noise(p * 8.0))
    elif kind == 'skirt':
        k = max(0.0, min(1.0, (belt - p.z) / 0.25))
        h += 0.0045 * (1.0 - 0.55 * k) * math.sin(ang * 20 + 3.0 * noise.noise(p * 7.0))
        h += 0.0015 * math.sin(ang * 47 + 2.0 * noise.noise(p * 20.0)) * (1 - k)
    elif kind == 'trousers':
        for s in 'LR':
            kn = J[f'knee.{s}']
            d = p - kn
            back = max(0.0, d.y) / (d.length + 1e-6)
            h += _g(d.length / 0.085) * (0.3 + 0.7 * back) * 0.0042 * math.sin(p.z / 0.02 * TAU + 2.0 * noise.noise(p * 18.0))
        top = (J['knee.L'].z - 0.12) if nation in ('de', 'dak') else SC.trouser_stop(J, nation) + 0.01
        h += _g((p.z - (top + 0.035)) / 0.035) * 0.0055 * math.sin(p.z / 0.014 * TAU + 3.0 * noise.noise(p * 15.0))
        # drag folds from the crotch down the inner thigh
        if abs(p.x) < 0.12 and p.z > J['knee.L'].z + 0.1:
            h += 0.0022 * math.sin((p.z + abs(p.x) * 1.5) / 0.03 * TAU + 2 * noise.noise(p * 10.0))
    elif kind == 'boots':
        # leather creases across the instep and above the ankle, the shaft slightly concertinaed
        az = J['ankle.L'].z
        h += _g((p.z - (az + 0.03)) / 0.03) * 0.0022 * math.sin(p.z / 0.009 * TAU + noise.noise(p * 25.0))
        h += _g((p.z - (az + 0.17)) / 0.06) * 0.0016 * math.sin(p.z / 0.03 * TAU + 2 * noise.noise(p * 12.0))
    elif kind == 'puttees':
        # a wool strip wound up the leg: ridges where each turn overlaps the last
        s = 'L' if p.x > 0 else 'R'
        c = J[f'ankle.{s}']
        a = math.atan2(p.y - c.y, p.x - c.x)
        ph = (p.z + a / TAU * 0.055 * (1 if s == 'L' else -1)) / 0.055
        f = ph - math.floor(ph)
        h += 0.0028 * (f - 0.5) + 0.0006 * noise.noise(p * 50.0)
    elif kind == 'leggings':
        # M1938 canvas legging: stiff, a few vertical creases, the laced opening with its hooks on the outer side
        s = 'L' if p.x > 0 else 'R'
        c = J[f'ankle.{s}']
        a = math.atan2(p.y - c.y, (p.x - c.x) * (1 if s == 'L' else -1))
        h += 0.0012 * math.sin(a * 5 + 2 * noise.noise(p * 9.0))
        lace = _g(a / 0.22)
        h += lace * (0.0012 + 0.0016 * max(0.0, math.sin(p.z / 0.016 * TAU)))
        h -= _g((a - 0.3) / 0.06) * 0.0015 + _g((a + 0.3) / 0.06) * 0.0015  # the seams either side of the lacing
    elif kind in ('gaiters', 'anklets'):
        # Gamaschen: canvas wrapped round the ankle, two leather straps with buckles on the outside (the British
        # 37 pattern web anklets the same: two straps through brass buckles)
        stop = SC.trouser_stop(J, nation)
        for z in (J['ankle.L'].z + 0.045, stop - 0.02):
            h += _g((p.z - z) / 0.009) * 0.0022
        h += 0.0008 * noise.noise(p * 30.0)
    elif kind == 'shoes':
        h += _g((p.z - 0.05) / 0.025) * 0.0016 * math.sin(p.y / 0.012 * TAU + noise.noise(p * 25.0))
    return h


def detailed_copy(low, kind, J, nation, levels=2):
    """The garment subdivided and displaced by the fold field (the bake source)."""
    hi = low.copy()
    hi.data = low.data.copy()
    hi.name = low.name + '_hi'
    bpy.context.scene.collection.objects.link(hi)
    for m in list(hi.modifiers):
        hi.modifiers.remove(m)
    sub = hi.modifiers.new('sub', 'SUBSURF')
    sub.levels = levels
    sub.render_levels = levels
    _select([hi], hi)
    bpy.ops.object.modifier_apply(modifier='sub')
    me = hi.data
    me.update()
    disp = [fold(v.co, kind, J, nation) for v in me.vertices]
    nrm = [v.normal.copy() for v in me.vertices]
    for v, d, n in zip(me.vertices, disp, nrm):
        v.co += n * d
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    return hi


# ------------------------------------------------------------------------------------------------
# Baking
# ------------------------------------------------------------------------------------------------
def _cycles():
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.device = 'CPU'
    scn.render.bake.margin = 6
    return scn


def _bake_material(img, emit_ao=False, mud=False):
    """A temporary material whose active node is the target image; for the detail bake it emits
    (0.62 + 0.38 * AO) * mud * wear."""
    m = bpy.data.materials.new('bake_tmp')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if emit_ao:
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
        ao.samples = 24
        ao.inputs['Distance'].default_value = 0.12
        mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs['To Min'].default_value = 0.6
        mr.inputs['To Max'].default_value = 1.0
        nt.links.new(ao.outputs['AO'], mr.inputs['Value'])
        last = mr.outputs['Result']
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(geo.outputs['Position'], sep.inputs['Vector'])
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = 6.0
        nt.links.new(geo.outputs['Position'], nz.inputs['Vector'])
        # wear: uneven, very slight
        wr = nt.nodes.new('ShaderNodeMapRange')
        wr.inputs['From Min'].default_value = 0.3
        wr.inputs['From Max'].default_value = 0.7
        wr.inputs['To Min'].default_value = 0.93
        wr.inputs['To Max'].default_value = 1.0
        nt.links.new(nz.outputs['Fac'], wr.inputs['Value'])
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        nt.links.new(last, mul.inputs[0])
        nt.links.new(wr.outputs['Result'], mul.inputs[1])
        last = mul.outputs['Value']
        if mud:
            md = nt.nodes.new('ShaderNodeMapRange')
            md.inputs['From Min'].default_value = 0.0
            md.inputs['From Max'].default_value = 0.45
            md.inputs['To Min'].default_value = 0.72
            md.inputs['To Max'].default_value = 1.0
            nt.links.new(sep.outputs['Z'], md.inputs['Value'])
            mul2 = nt.nodes.new('ShaderNodeMath')
            mul2.operation = 'MULTIPLY'
            nt.links.new(last, mul2.inputs[0])
            nt.links.new(md.outputs['Result'], mul2.inputs[1])
            last = mul2.outputs['Value']
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(last, em.inputs['Color'])
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    else:
        b = nt.nodes.new('ShaderNodeBsdfPrincipled')
        nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex
    return m


def bake_nation(lows, kinds, occluders, J, nation, size=2048, dsize=1024):
    if nation in ('us', 'de44', 'jp', 'usmc', 'uk', 'dak'):  # the 1942-44 variants: half-size normal map keeps the GLB small
        size = 1024
    """Bakes the normal and detail maps for one nation's garments. `occluders`: everything that should
    shade the cloth (the nation's kit, the visible skin). Returns (normal image, detail image)."""
    scn = _cycles()
    nimg = bpy.data.images.new(f'{nation}_cloth_normal', size, size, alpha=False)
    nimg.colorspace_settings.name = 'Non-Color'
    nimg.generated_color = (0.5, 0.5, 1.0, 1.0)
    dimg = bpy.data.images.new(f'{nation}_cloth_detail', dsize, dsize, alpha=False)
    dimg.generated_color = (1, 1, 1, 1)
    saved = {o.name: [m for m in o.data.materials] for o in lows}
    visible = set(lows) | set(occluders)
    hidden = []
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o not in visible and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    # 1. normals from the detailed copies
    scn.cycles.samples = 1
    scn.render.bake.use_selected_to_active = True
    scn.render.bake.cage_extrusion = 0.012
    scn.render.bake.max_ray_distance = 0.03
    scn.render.bake.use_clear = False
    for low, kind in zip(lows, kinds):
        hi = detailed_copy(low, kind, J, nation)
        tmp = _bake_material(nimg)
        low.data.materials.clear()
        low.data.materials.append(tmp)
        _select([hi, low], low)
        bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', use_selected_to_active=True)
        bpy.data.objects.remove(hi)
    # 2. detail: ambient occlusion with the kit in place, mud toward the feet, slight wear
    scn.render.bake.use_selected_to_active = False
    scn.cycles.samples = 48
    for low, kind in zip(lows, kinds):
        tmp = _bake_material(dimg, emit_ao=True, mud=kind in ('trousers', 'boots', 'puttees', 'leggings', 'gaiters', 'shoes'))
        low.data.materials.clear()
        low.data.materials.append(tmp)
        _select([low], low)
        bpy.ops.object.bake(type='EMIT')
    for o in hidden:
        o.hide_render = False
    for o in lows:
        o.data.materials.clear()
        for m in saved[o.name]:
            o.data.materials.append(m)
    nimg.pack()
    dimg.pack()
    return nimg, dimg


def bake_skin(body, hi, J, eye_objs, size=1024):
    """Head and hands: normal map from the sculpted detail of the base mesh (brow, eyelids, lips, ears,
    knuckles), and a detail map with ambient occlusion (eye sockets, ears, between fingers), eyebrows, a
    day's stubble on the jaw and upper lip, redder lips, cheeks and ears. Near-white multiplier: the game
    still tints the skin tone. Returns (normal image, detail image)."""
    scn = _cycles()
    pack([body], margin=0.004)
    nimg = bpy.data.images.new('skin_normal', size, size, alpha=False)
    nimg.colorspace_settings.name = 'Non-Color'
    nimg.generated_color = (0.5, 0.5, 1.0, 1.0)
    dimg = bpy.data.images.new('skin_detail', size, size, alpha=False)
    dimg.generated_color = (1, 1, 1, 1)
    saved = [m for m in body.data.materials]
    hidden = []
    for o in bpy.context.scene.objects:
        if o.type == 'MESH' and o not in (body, hi) and o not in eye_objs and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    # 1. normals from the sculpt
    tmp = _bake_material(nimg)
    body.data.materials.clear()
    body.data.materials.append(tmp)
    scn.cycles.samples = 1
    scn.render.bake.use_selected_to_active = True
    scn.render.bake.cage_extrusion = 0.006
    scn.render.bake.max_ray_distance = 0.02
    scn.render.bake.use_clear = True
    _select([hi, body], body)
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', use_selected_to_active=True)
    # 2. detail: AO times painted features (object-space masks from the measured landmarks)
    hi.hide_render = True
    eyes_c = [sum((v.co for v in e.data.vertices), Vector()) / len(e.data.vertices) for e in eye_objs]
    m = bpy.data.materials.new('skin_detail_bake')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 24
    ao.inputs['Distance'].default_value = 0.03
    aor = nt.nodes.new('ShaderNodeMapRange')
    aor.inputs['To Min'].default_value = 0.55
    nt.links.new(ao.outputs['AO'], aor.inputs['Value'])
    col = aor.outputs['Result']

    def blob(centre, scale, rgb, strength):
        """Multiplies the colour by rgb inside an ellipsoid (smooth falloff)."""
        nonlocal col
        sub = nt.nodes.new('ShaderNodeVectorMath')
        sub.operation = 'SUBTRACT'
        nt.links.new(geo.outputs['Position'], sub.inputs[0])
        sub.inputs[1].default_value = centre
        div = nt.nodes.new('ShaderNodeVectorMath')
        div.operation = 'DIVIDE'
        nt.links.new(sub.outputs['Vector'], div.inputs[0])
        div.inputs[1].default_value = scale
        ln = nt.nodes.new('ShaderNodeVectorMath')
        ln.operation = 'LENGTH'
        nt.links.new(div.outputs['Vector'], ln.inputs[0])
        fall = nt.nodes.new('ShaderNodeMapRange')
        fall.inputs['From Min'].default_value = 0.6
        fall.inputs['From Max'].default_value = 1.0
        fall.inputs['To Min'].default_value = strength
        fall.inputs['To Max'].default_value = 0.0
        nt.links.new(ln.outputs['Value'], fall.inputs['Value'])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        nt.links.new(fall.outputs['Result'], mix.inputs['Factor'])
        if isinstance(col, tuple):
            mix.inputs['A'].default_value = col
        else:
            nt.links.new(col, mix.inputs['A'])
        mix.inputs['B'].default_value = (*rgb, 1.0)
        col = mix.outputs['Result']

    head = J['head']
    fy = min(e.y for e in eyes_c) - 0.004  # front of the face, about the eye surface
    for e in eyes_c:
        # eyebrow: a flattened arc just above the eye socket
        blob((e.x * 1.08, fy + 0.006, e.z + 0.026), (0.024, 0.02, 0.0065), (0.28, 0.22, 0.18), 0.9)
    mouth_z = head.z - 0.072
    blob((0, fy - 0.012, mouth_z), (0.026, 0.03, 0.009), (1.0, 0.72, 0.70), 0.85)  # lips
    blob((0, fy - 0.004, mouth_z + 0.018), (0.03, 0.03, 0.01), (0.78, 0.76, 0.78), 0.55)  # stubble, upper lip
    blob((0, fy + 0.02, mouth_z - 0.035), (0.07, 0.07, 0.05), (0.80, 0.78, 0.80), 0.55)  # stubble, chin and jaw
    for e in eyes_c:
        blob((e.x * 1.6, fy + 0.012, e.z - 0.03), (0.03, 0.04, 0.025), (1.0, 0.86, 0.84), 0.5)  # cheeks
        blob((e.x * 2.6, head.y + 0.01, e.z - 0.02), (0.02, 0.03, 0.035), (1.0, 0.82, 0.80), 0.6)  # ears
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(col, em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = dimg
    nt.nodes.active = tex
    body.data.materials.clear()
    body.data.materials.append(m)
    scn.render.bake.use_selected_to_active = False
    scn.cycles.samples = 48
    _select([body], body)
    bpy.ops.object.bake(type='EMIT')
    for o in hidden:
        o.hide_render = False
    body.data.materials.clear()
    for mm in saved:
        body.data.materials.append(mm)
    nimg.pack()
    dimg.pack()
    return nimg, dimg


def _lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


# The game's default colours per nation (src/entities/riggedSoldier.ts dress()), used for the distant
# versions, which are baked with their colours instead of being tinted at run time.
LOD_TINT = {
    'de': {'uniform': 0x5f6556, 'skin': 0xd9a585, 'legwear': 0x17130f, 'boots': 0x15110d, 'helmet': 0x4f5548, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    'pl': {'uniform': 0x6b6a45, 'skin': 0xd9a585, 'legwear': 0x5d5a3c, 'boots': 0x3a2414, 'helmet': 0x5a5c42, 'leather': 0x4a2e1a, 'canvas': 0x6b6547, 'metal_paint': 0x58593f},
    'us': {'uniform': 0x6b6247, 'trousers': 0x5a5540, 'skin': 0xd9a585, 'legwear': 0x9a8f6a, 'boots': 0x5a3520, 'helmet': 0x4a4c34, 'leather': 0x5a3520, 'canvas': 0x8f8462, 'metal_paint': 0x4a4c34},
    'de44': {'uniform': 0x5d5f52, 'skin': 0xd9a585, 'legwear': 0x6a6550, 'boots': 0x15110d, 'helmet': 0x50544a, 'leather': 0x17140f, 'canvas': 0x5d5c4b, 'metal_paint': 0x4b5148},
    # Pacific 1943: Japanese SNLF green Type 3 uniform, brown leather, khaki puttees; US Marines in sage-green HBT
    'jp': {'uniform': 0x5c5e3c, 'skin': 0xd9a585, 'legwear': 0x6e6448, 'boots': 0x3e2a1a, 'helmet': 0x4f5034, 'leather': 0x4a3020, 'canvas': 0x7a7050, 'metal_paint': 0x4f5034},
    'usmc': {'uniform': 0x6f7357, 'skin': 0xd9a585, 'legwear': 0x9a8f6a, 'boots': 0x6a4a30, 'helmet': 0x4c4f36, 'leather': 0x5a3a22, 'canvas': 0x7f7a58, 'metal_paint': 0x4c4f36},
    'uk': {'uniform': 0x6a5a3c, 'skin': 0xd9a585, 'legwear': 0xb3a27a, 'boots': 0x2e2015, 'helmet': 0x7f7254, 'leather': 0x3a2a1a, 'canvas': 0xb3a27a, 'metal_paint': 0x76694a},
    'dak': {'uniform': 0x6f6745, 'skin': 0xd9a585, 'legwear': 0x7a6446, 'boots': 0x7a6446, 'helmet': 0xa59269, 'leather': 0x6b5a3b, 'canvas': 0x8a7d58, 'metal_paint': 0x6e6a50},
}


def bake_lod_atlas(ob, nation, size=512):
    """Bakes a distant-soldier mesh (many materials) into one texture with the nation's standard colours,
    on a new non-overlapping UV layout, and gives it a single untinted material: one draw call."""
    scn = _cycles()
    me = ob.data
    lod_uv = me.uv_layers.new(name='lod')
    me.uv_layers.active = lod_uv
    _select([ob], ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    img = bpy.data.images.new(f'{ob.name}_atlas', size, size, alpha=False)
    tints = LOD_TINT[nation]
    temps = []
    for i, m in enumerate(list(me.materials)):
        if m is None:
            continue
        t = m.copy()
        nt = t.node_tree
        b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        base = m.name.split('.')[0]
        if b and base in tints:
            link = next((l for l in nt.links if l.to_socket == b.inputs['Base Color']), None)
            if link:
                mix = nt.nodes.new('ShaderNodeMix')
                mix.data_type = 'RGBA'
                mix.blend_type = 'MULTIPLY'
                mix.inputs['Factor'].default_value = 1.0
                mix.inputs['B'].default_value = _lin(tints[base])
                nt.links.new(link.from_socket, mix.inputs['A'])
                nt.links.remove(link)
                nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
            else:
                b.inputs['Base Color'].default_value = _lin(tints[base])
        # image textures of the source material must read the ORIGINAL uv layer, the bake writes to 'lod'
        for n in nt.nodes:
            if n.type == 'TEX_IMAGE':
                uvn = nt.nodes.new('ShaderNodeUVMap')
                uvn.uv_map = 'UVMap' if 'UVMap' in me.uv_layers else me.uv_layers[0].name
                nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        uvl = nt.nodes.new('ShaderNodeUVMap')
        uvl.uv_map = 'lod'
        nt.links.new(uvl.outputs['UV'], tex.inputs['Vector'])
        nt.nodes.active = tex
        me.materials[i] = t
        temps.append(t)
    scn.cycles.samples = 4
    scn.render.bake.use_selected_to_active = False
    scn.render.bake.margin = 4
    scn.render.bake.use_clear = True
    _select([ob], ob)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'})
    img.pack()
    # single material on the lod layout; drop the other uv layers
    final = bpy.data.materials.new(f'lod_{nation}')
    final.use_nodes = True
    nt = final.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = 0.9
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = img
    nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
    me.materials.clear()
    me.materials.append(final)
    for p in me.polygons:
        p.material_index = 0
    for name in [u.name for u in me.uv_layers if u.name != 'lod']:
        me.uv_layers.remove(me.uv_layers[name])
    me.uv_layers['lod'].name = 'UVMap'
    for t in temps:
        bpy.data.materials.remove(t)
    return final


def textured_material(name, base, nimg, dimg, rough=0.95, metal=0.0, normal_strength=1.0):
    """Final material: detail map as base colour (the game multiplies its tint into it), normal map."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    td = nt.nodes.new('ShaderNodeTexImage')
    td.image = dimg
    nt.links.new(td.outputs['Color'], b.inputs['Base Color'])
    tn = nt.nodes.new('ShaderNodeTexImage')
    tn.image = nimg
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = normal_strength
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    return m
