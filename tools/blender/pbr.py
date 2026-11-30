"""Physically based finishes for weapons and emplaced guns, baked to glTF-ready textures.

wlib.bake_material bakes the base colour with a DIFFUSE/COLOR pass. For metallic materials Cycles scales the
diffuse colour by (1 - metallic), so blued steel came out almost black (average sRGB 0.03) and the worn edges
vanished, while the exported metallic factor was a single 0.92 for the whole part. Here every material exposes
three explicit channels (base colour, roughness, metallic) that are baked through an emission shader, so the
textures hold the real values: the blued finish is a dark blue-black metal, the edges and high spots that hands
and holsters rub are bright steel (metallic 1, smoother), oil and dirt sit in the crevices (ambient occlusion),
and wood, paint, canvas and brass are dielectric (or brass metallic) with their own wear. Roughness and metallic
go into one image (G = roughness, B = metallic), the layout glTF wants, so a part can mix bare and painted metal.

Roughness: the game reflects a PMREM of its sky (sun glow and disc included) on top of the sun light, and at
grazing angles Fresnel sends every surface toward that reflection. Looking into a low dawn or evening sun the
top of a barrel or stock reflects the blazing horizon around the sun, so finishes with glossy-plastic roughness
(0.25-0.45) turned cream from end to end. The values here are the satin and matte ones these finishes really
have: blued steel about 0.55, oiled wood about 0.65, army paint about 0.85; worn edges stay a step smoother.

Usage: build a material with one of the *_material functions, assign it, unwrap, then `bake(ob, size, name)`.
"""
import math
import bpy
import numpy as np

# material name -> {'color': socket, 'rough': socket, 'metal': socket}
_CH = {}


def _new(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat, nt, bsdf


def _n(nt, kind, **inputs):
    node = nt.nodes.new(kind)
    for k, v in inputs.items():
        node.inputs[k].default_value = v
    return node


def _value(nt, v):
    node = nt.nodes.new('ShaderNodeValue')
    node.outputs[0].default_value = v
    return node.outputs[0]


def _math(nt, op, a, b=None, clamp=True):
    m = nt.nodes.new('ShaderNodeMath')
    m.operation = op
    m.use_clamp = clamp
    for i, x in enumerate((a, b)):
        if x is None:
            continue
        if isinstance(x, (int, float)):
            m.inputs[i].default_value = x
        else:
            nt.links.new(x, m.inputs[i])
    return m.outputs[0]


def _remap(nt, x, f0, f1, t0=0.0, t1=1.0):
    m = nt.nodes.new('ShaderNodeMapRange')
    m.clamp = True
    m.inputs['From Min'].default_value = f0
    m.inputs['From Max'].default_value = f1
    m.inputs['To Min'].default_value = t0
    m.inputs['To Max'].default_value = t1
    nt.links.new(x, m.inputs['Value'])
    return m.outputs['Result']


def _mix_col(nt, fac, a, b):
    m = nt.nodes.new('ShaderNodeMix')
    m.data_type = 'RGBA'
    m.clamp_factor = True
    for sock, v in (('A', a), ('B', b)):
        if isinstance(v, tuple):
            m.inputs[sock].default_value = (*v, 1) if len(v) == 3 else v
        else:
            nt.links.new(v, m.inputs[sock])
    if isinstance(fac, (int, float)):
        m.inputs['Factor'].default_value = fac
    else:
        nt.links.new(fac, m.inputs['Factor'])
    return m.outputs['Result']


def _mix_f(nt, fac, a, b):
    m = nt.nodes.new('ShaderNodeMix')
    m.data_type = 'FLOAT'
    m.clamp_factor = True
    for sock, v in (('A', a), ('B', b)):
        if isinstance(v, (int, float)):
            m.inputs[sock].default_value = v
        else:
            nt.links.new(v, m.inputs[sock])
    if isinstance(fac, (int, float)):
        m.inputs['Factor'].default_value = fac
    else:
        nt.links.new(fac, m.inputs['Factor'])
    return m.outputs['Result']


def _noise(nt, vec, scale, detail=6.0, rough=0.55, dist=0.0):
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    n.inputs['Distortion'].default_value = dist
    nt.links.new(vec, n.inputs['Vector'])
    return n.outputs['Fac']


def _coords(nt, scale=(1, 1, 1), rot=(0, 0, 0), loc=(0, 0, 0)):
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Location'].default_value = loc
    mp.inputs['Rotation'].default_value = rot
    mp.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']


def _edges(nt, radius=0.0015, lo=0.04, hi=0.25):
    """Sharp-edge mask from the bevel shader (1 on convex edges and corners): dot(bevelled normal, normal)."""
    bev = nt.nodes.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = radius
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    dot = nt.nodes.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    nt.links.new(bev.outputs['Normal'], dot.inputs[0])
    nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    inv = _math(nt, 'SUBTRACT', 1.0, dot.outputs['Value'])
    # convex only: pointiness above 0.5 means convex
    convex = _remap(nt, geo.outputs['Pointiness'], 0.49, 0.53)
    return _math(nt, 'MULTIPLY', _remap(nt, inv, lo, hi), convex)


def _cavity(nt, dist=0.02, lo=0.35, hi=0.95):
    """1 in crevices and inside corners (ambient occlusion), 0 on open surfaces."""
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 8
    ao.inputs['Distance'].default_value = dist
    return _remap(nt, ao.outputs['AO'], hi, lo)


def _finish(mat, nt, bsdf, color, rough, metal):
    nt.links.new(color, bsdf.inputs['Base Color'])
    nt.links.new(rough, bsdf.inputs['Roughness'])
    nt.links.new(metal, bsdf.inputs['Metallic'])
    _CH[mat.name] = {'color': color, 'rough': rough, 'metal': metal}
    return mat


def _bump(nt, bsdf, height, strength, distance):
    b = nt.nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = strength
    b.inputs['Distance'].default_value = distance
    nt.links.new(height, b.inputs['Height'])
    nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])
    return b


# ------------------------------------------------------------------------------------------------
# Finishes
# ------------------------------------------------------------------------------------------------
def blued_steel(name, blue=(0.050, 0.055, 0.068), wear=1.0, rough=0.55, bright=(0.56, 0.55, 0.53), grime=0.8, matte=False):
    """Rust-blued (or hot-blued) gun steel. The oxide is a thin blue-black layer on metal: dark metallic base,
    satin sheen, slight plum/brown variation where it has thinned; edges and the high spots of flat faces are worn
    to bright steel; oil and dust collect in the crevices. `matte` gives the sand-blasted look of late
    stamped parts (rougher, greyer)."""
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    mott = _noise(nt, v, 9.0, 4.0)
    fine = _noise(nt, v, 260.0, 8.0, 0.6)
    scratches = _noise(nt, _coords(nt, scale=(60.0, 6.0, 6.0)), 3.0, 10.0, 0.7, 2.0)
    patina = _mix_col(nt, _remap(nt, mott, 0.35, 0.75), blue, (blue[0] * 1.25 + 0.012, blue[1] * 1.02, blue[2] * 0.9))
    edge = _edges(nt)
    # Rubbed edges: the edge mask broken up by fine noise so the wear is ragged, plus faint scratches over faces.
    rub = _math(nt, 'MULTIPLY', edge, _remap(nt, fine, 0.32, 0.6))
    rub = _math(nt, 'ADD', _math(nt, 'MULTIPLY', rub, 1.4 * wear), _math(nt, 'MULTIPLY', _remap(nt, scratches, 0.62, 0.7), 0.12 * wear))
    cav = _math(nt, 'MULTIPLY', _cavity(nt), grime)
    col = _mix_col(nt, rub, patina, bright)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.55), col, (0.040, 0.034, 0.026))
    base_r = min(0.92, rough + (0.2 if matte else 0.0))
    r = _remap(nt, mott, 0.3, 0.8, base_r - 0.05, base_r + 0.06)
    r = _mix_f(nt, rub, r, max(0.3, base_r - 0.2))
    r = _mix_f(nt, cav, r, 0.85)
    m = _mix_f(nt, rub, 0.82 if not matte else 0.7, 1.0)
    m = _mix_f(nt, cav, m, 0.3)
    _bump(nt, bsdf, fine, 0.05, 0.0002)
    return _finish(mat, nt, bsdf, col, r, m)


def bright_steel(name, rough=0.40):
    """Steel left 'in the white' (Mauser bolts): bright, slightly tarnished, oily in the corners."""
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    mott = _noise(nt, v, 14.0, 5.0)
    streak = _noise(nt, _coords(nt, scale=(4.0, 80.0, 80.0)), 2.0, 8.0, 0.6)
    col = _mix_col(nt, _remap(nt, mott, 0.3, 0.8), (0.46, 0.45, 0.43), (0.58, 0.57, 0.55))
    col = _mix_col(nt, _math(nt, 'MULTIPLY', _remap(nt, streak, 0.55, 0.75), 0.4), col, (0.36, 0.31, 0.25))
    cav = _cavity(nt, 0.01)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.6), col, (0.10, 0.085, 0.06))
    r = _remap(nt, streak, 0.3, 0.8, rough - 0.05, rough + 0.12)
    r = _mix_f(nt, cav, r, 0.75)
    m = _mix_f(nt, cav, 1.0, 0.5)
    return _finish(mat, nt, bsdf, col, r, m)


def gun_wood(name, light=(0.30, 0.15, 0.06), dark=(0.10, 0.045, 0.016), finish=0.66, grain_scale=1.0, wear=1.0):
    """Oiled gunstock wood (walnut or beech): straight grain along X with growth rings cut obliquely by the
    stock's curves (cathedral figure where the surface crosses them), open pores as fine dark streaks, darker
    oil-soaked grime in the inletting and corners, and the edges handled pale and smooth."""
    mat, nt, bsdf = _new(name)
    k = grain_scale
    # Growth rings: concentric about a log axis running along X, a little off the stock and tilted, so the
    # rings cut the curved surfaces at shallow angles.
    rings_v = _coords(nt, scale=(0.22 * k, 3.2 * k, 3.6 * k), rot=(0.0, math.radians(2.5), math.radians(3.5)), loc=(0.0, 0.42, -0.35))
    warp = _noise(nt, _coords(nt, scale=(0.8, 6.0, 6.0)), 2.0, 3.0)
    wave = nt.nodes.new('ShaderNodeTexWave')
    wave.wave_type = 'RINGS'
    wave.rings_direction = 'X'
    wave.inputs['Scale'].default_value = 6.0
    wave.inputs['Distortion'].default_value = 6.0
    wave.inputs['Detail'].default_value = 3.0
    wave.inputs['Detail Scale'].default_value = 1.5
    nt.links.new(rings_v, wave.inputs['Vector'])
    ring = wave.outputs['Fac']
    # sharpen the late-wood bands
    ring = _remap(nt, _math(nt, 'ADD', ring, _math(nt, 'MULTIPLY', warp, 0.35, clamp=False)), 0.55, 1.0)
    pores = _noise(nt, _coords(nt, scale=(3.0 * k, 260.0 * k, 260.0 * k)), 4.0, 6.0, 0.7)
    pores = _remap(nt, pores, 0.62, 0.74)
    tone = _noise(nt, _coords(nt, scale=(1.0, 3.0, 3.0)), 2.5, 3.0)
    base = _mix_col(nt, _remap(nt, tone, 0.3, 0.75), tuple(c * 0.85 for c in light), tuple(min(1, c * 1.08) for c in light))
    col = _mix_col(nt, _math(nt, 'MULTIPLY', ring, 0.6), base, dark)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', pores, 0.35), col, tuple(c * 0.8 for c in dark))
    edge = _edges(nt, radius=0.003, lo=0.03, hi=0.2)
    handled = _math(nt, 'MULTIPLY', edge, 0.55 * wear)
    col = _mix_col(nt, handled, col, tuple(min(1, c * 1.35 + 0.02) for c in light))
    cav = _cavity(nt, 0.015)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.7), col, (0.035, 0.022, 0.012))
    # small dents and scuffs
    dents = _noise(nt, _coords(nt), 40.0, 2.0)
    dents = _remap(nt, dents, 0.68, 0.74)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', dents, 0.35 * wear), col, tuple(c * 0.7 for c in dark))
    r = _remap(nt, tone, 0.2, 0.8, finish - 0.05, min(0.95, finish + 0.06))
    r = _mix_f(nt, pores, r, min(0.95, finish + 0.14))
    r = _mix_f(nt, handled, r, finish - 0.12)
    r = _mix_f(nt, cav, r, 0.88)
    m = _value(nt, 0.0)
    h = _math(nt, 'ADD', _math(nt, 'MULTIPLY', pores, -0.6, clamp=False), _math(nt, 'MULTIPLY', ring, 0.25, clamp=False), clamp=False)
    h = _math(nt, 'ADD', h, _math(nt, 'MULTIPLY', dents, -0.5, clamp=False), clamp=False)
    _bump(nt, bsdf, h, 0.35, 0.0005)
    return _finish(mat, nt, bsdf, col, r, m)


def army_paint(name, color, rough=0.85, chip=1.0, dirt=0.6, z_ground=0.0, z_clean=0.9):
    """Matt army paint on steel: mottled and faded, chipped to bare (dull, metallic) steel on edges, mud and dust
    rising from the ground (object Z between z_ground and z_clean), grime in the corners, orange-peel bump."""
    mat, nt, bsdf = _new(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    v = tc.outputs['Object']
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(v, sep.inputs['Vector'])
    mott = _noise(nt, v, 2.8, 6.0)
    fine = _noise(nt, v, 120.0, 8.0, 0.6)
    streak = _noise(nt, _coords(nt, scale=(6.0, 6.0, 0.5)), 3.0, 6.0)
    base = _mix_col(nt, _remap(nt, mott, 0.3, 0.75), tuple(c * 0.8 for c in color), tuple(min(1, c * 1.15) for c in color))
    # sun-faded, dusty top surfaces and rain streaks
    base = _mix_col(nt, _math(nt, 'MULTIPLY', _remap(nt, streak, 0.5, 0.75), 0.25), base, tuple(min(1, c * 1.45 + 0.02) for c in color))
    mud_h = _remap(nt, sep.outputs['Z'], z_clean, z_ground)
    mud = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY', mud_h, _remap(nt, mott, 0.2, 0.7)), dirt * 1.5)
    col = _mix_col(nt, mud, base, (0.16, 0.13, 0.09))
    edge = _edges(nt, radius=0.004, lo=0.03, hi=0.2)
    chipped = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY', edge, _remap(nt, fine, 0.4, 0.62)), 1.6 * chip)
    # primer showing first, then steel
    col = _mix_col(nt, _math(nt, 'MULTIPLY', chipped, 1.6), col, (0.20, 0.10, 0.06))
    steel = _math(nt, 'SUBTRACT', _math(nt, 'MULTIPLY', chipped, 1.8), 0.7)
    col = _mix_col(nt, steel, col, (0.30, 0.29, 0.27))
    cav = _cavity(nt, 0.03)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.5 * dirt), col, (0.06, 0.05, 0.035))
    r = _remap(nt, mott, 0.2, 0.8, rough - 0.06, min(1.0, rough + 0.08))
    r = _mix_f(nt, mud, r, 0.95)
    r = _mix_f(nt, steel, r, 0.55)
    m = _mix_f(nt, steel, 0.0, 0.85)
    _bump(nt, bsdf, fine, 0.05, 0.0004)
    return _finish(mat, nt, bsdf, col, r, m)


def bakelite(name, color=(0.030, 0.014, 0.008), rough=0.50):
    """Phenolic moulding (Bakelite): dark red-brown, swirled filler, glossy, rubbed lighter on edges."""
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    swirl = _noise(nt, v, 28.0, 6.0, 0.6, 1.5)
    col = _mix_col(nt, _remap(nt, swirl, 0.35, 0.7), tuple(c * 0.7 for c in color), tuple(c * 1.6 for c in color))
    edge = _edges(nt, radius=0.002)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', edge, 0.6), col, tuple(min(1, c * 2.6) for c in color))
    cav = _cavity(nt, 0.01)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.5), col, (0.012, 0.01, 0.008))
    r = _remap(nt, swirl, 0.3, 0.7, rough - 0.05, rough + 0.08)
    r = _mix_f(nt, edge, r, rough - 0.12)
    r = _mix_f(nt, cav, r, 0.82)
    stip = _noise(nt, v, 400.0, 2.0)
    _bump(nt, bsdf, stip, 0.04, 0.0002)
    return _finish(mat, nt, bsdf, col, r, _value(nt, 0.0))


def rubber(name, color=(0.018, 0.017, 0.016)):
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    n = _noise(nt, v, 60.0, 4.0)
    col = _mix_col(nt, _remap(nt, n, 0.3, 0.7), color, tuple(c * 1.8 + 0.01 for c in color))
    cav = _cavity(nt, 0.01)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.4), col, (0.05, 0.045, 0.035))
    r = _remap(nt, n, 0.3, 0.7, 0.78, 0.92)
    _bump(nt, bsdf, _noise(nt, v, 300.0, 2.0), 0.15, 0.0003)
    return _finish(mat, nt, bsdf, col, r, _value(nt, 0.0))


def brass(name, rough=0.42):
    """Cartridge brass: warm yellow metal, tarnished in patches, bright where rubbed."""
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    t = _noise(nt, v, 30.0, 5.0)
    col = _mix_col(nt, _remap(nt, t, 0.35, 0.75), (0.80, 0.55, 0.22), (0.55, 0.36, 0.14))
    cav = _cavity(nt, 0.008)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.6), col, (0.20, 0.14, 0.06))
    r = _remap(nt, t, 0.3, 0.8, rough - 0.08, rough + 0.15)
    m = _mix_f(nt, cav, 1.0, 0.6)
    return _finish(mat, nt, bsdf, col, r, m)


def webbing(name, color=(0.36, 0.30, 0.20)):
    """Woven cotton (machine-gun belts, straps): fine weave bump, sweat and oil stains, matt."""
    mat, nt, bsdf = _new(name)
    v = _coords(nt)
    weave = nt.nodes.new('ShaderNodeTexWave')
    weave.inputs['Scale'].default_value = 420.0
    weave.inputs['Distortion'].default_value = 0.5
    nt.links.new(v, weave.inputs['Vector'])
    weave2 = nt.nodes.new('ShaderNodeTexWave')
    weave2.bands_direction = 'Y'
    weave2.inputs['Scale'].default_value = 420.0
    nt.links.new(v, weave2.inputs['Vector'])
    w = _math(nt, 'MULTIPLY', weave.outputs['Fac'], weave2.outputs['Fac'])
    stain = _noise(nt, v, 8.0, 5.0)
    col = _mix_col(nt, _remap(nt, stain, 0.3, 0.75), tuple(c * 0.7 for c in color), tuple(min(1, c * 1.1) for c in color))
    col = _mix_col(nt, _math(nt, 'MULTIPLY', _remap(nt, stain, 0.62, 0.72), 0.6), col, (0.08, 0.065, 0.045))
    cav = _cavity(nt, 0.008)
    col = _mix_col(nt, _math(nt, 'MULTIPLY', cav, 0.5), col, (0.05, 0.04, 0.03))
    _bump(nt, bsdf, w, 0.35, 0.0005)
    return _finish(mat, nt, bsdf, col, _remap(nt, stain, 0.3, 0.7, 0.86, 0.95), _value(nt, 0.0))


def glass(name):
    mat, nt, bsdf = _new(name)
    return _finish(mat, nt, bsdf, _mix_col(nt, 0.0, (0.03, 0.04, 0.045), (0, 0, 0)), _value(nt, 0.05), _value(nt, 0.0))


# ------------------------------------------------------------------------------------------------
# Baking
# ------------------------------------------------------------------------------------------------
def _bake_emit(nt, out, socket, img, node):
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(socket, em.inputs['Color'])
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    node.image = img
    bpy.ops.object.bake(type='EMIT')
    nt.nodes.remove(em)


def bake(ob, size=1024, name=None):
    """Bake the object's material (one of the finishes above) to base colour, roughness+metallic and
    normal images; replace it with an image material the glTF exporter writes as metallicRoughness."""
    import wlib as W
    name = name or ob.name
    mat = ob.active_material
    ch = _CH[mat.name]
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.render.bake.margin = 8
    prev = scn.cycles.samples
    scn.cycles.samples = 12
    imgs = {}
    for kind, cs in (('color', 'sRGB'), ('rough', 'Non-Color'), ('metal', 'Non-Color'), ('normal', 'Non-Color')):
        img = bpy.data.images.new(f'{name}_{kind}', size, size, alpha=False, float_buffer=(kind != 'color'))
        img.colorspace_settings.name = cs
        imgs[kind] = img
    node = nt.nodes.new('ShaderNodeTexImage')
    nt.nodes.active = node
    W.select_only(ob)
    _bake_emit(nt, out, ch['color'], imgs['color'], node)
    _bake_emit(nt, out, ch['rough'], imgs['rough'], node)
    _bake_emit(nt, out, ch['metal'], imgs['metal'], node)
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    node.image = imgs['normal']
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT')
    scn.cycles.samples = prev
    # Pack roughness (G) and metallic (B) into one image (R = 1: no occlusion).
    n = size * size * 4
    r = np.empty(n, dtype=np.float32)
    mt = np.empty(n, dtype=np.float32)
    imgs['rough'].pixels.foreach_get(r)
    imgs['metal'].pixels.foreach_get(mt)
    orm = np.ones(n, dtype=np.float32)
    orm[1::4] = r[0::4]
    orm[2::4] = mt[0::4]
    rm = bpy.data.images.new(f'{name}_rm', size, size, alpha=False)
    rm.colorspace_settings.name = 'Non-Color'
    rm.pixels.foreach_set(orm)
    nimg = bpy.data.images.new(f'{name}_nrm', size, size, alpha=False)
    nimg.colorspace_settings.name = 'Non-Color'
    tmp = np.empty(n, dtype=np.float32)
    imgs['normal'].pixels.foreach_get(tmp)
    nimg.pixels.foreach_set(tmp)
    for k in ('rough', 'metal', 'normal'):
        bpy.data.images.remove(imgs[k])
    for img in (imgs['color'], rm, nimg):
        img.pack()
    baked = bpy.data.materials.new(f'{name}_baked')
    baked.use_nodes = True
    bnt = baked.node_tree
    for nd in list(bnt.nodes):
        bnt.nodes.remove(nd)
    bout = bnt.nodes.new('ShaderNodeOutputMaterial')
    bb = bnt.nodes.new('ShaderNodeBsdfPrincipled')
    bnt.links.new(bb.outputs['BSDF'], bout.inputs['Surface'])
    uv = bnt.nodes.new('ShaderNodeUVMap')
    t_col = bnt.nodes.new('ShaderNodeTexImage')
    t_col.image = imgs['color']
    t_rm = bnt.nodes.new('ShaderNodeTexImage')
    t_rm.image = rm
    t_n = bnt.nodes.new('ShaderNodeTexImage')
    t_n.image = nimg
    sep = bnt.nodes.new('ShaderNodeSeparateColor')
    nm = bnt.nodes.new('ShaderNodeNormalMap')
    for t in (t_col, t_rm, t_n):
        bnt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    bnt.links.new(t_col.outputs['Color'], bb.inputs['Base Color'])
    bnt.links.new(t_rm.outputs['Color'], sep.inputs['Color'])
    bnt.links.new(sep.outputs['Green'], bb.inputs['Roughness'])
    bnt.links.new(sep.outputs['Blue'], bb.inputs['Metallic'])
    bnt.links.new(t_n.outputs['Color'], nm.inputs['Color'])
    bnt.links.new(nm.outputs['Normal'], bb.inputs['Normal'])
    ob.data.materials.clear()
    ob.data.materials.append(baked)
    return baked
