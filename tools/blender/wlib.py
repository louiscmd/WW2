"""Scripted hard-surface modelling helpers for Blender (headless).

Weapons are built from real dimensions in metres with the bore along +X (muzzle at +X), up = +Z,
right side = -Y (Blender). Parts are lofted from cross-sections (wooden stocks), turned from radius
profiles (barrels, receivers), or bevelled boxes. Materials are procedural node trees that are baked to
image textures (base colour, roughness, normal) so the glTF export carries real PBR maps.
"""
import math
import bmesh
import bpy
from mathutils import Matrix, Vector


# ------------------------------------------------------------------------------------------------
# Scene
# ------------------------------------------------------------------------------------------------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.device = 'CPU'
    scn.cycles.samples = 8
    scn.cycles.bake_type = 'DIFFUSE'
    scn.unit_settings.system = 'METRIC'


def new_obj(name, me, parent=None):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.01
    e.location = loc
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    return e


def select_only(ob):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def shade_smooth(ob, angle=35):
    select_only(ob)
    for p in ob.data.polygons:
        p.use_smooth = True
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    except Exception:
        pass


def add_mods(ob, bevel=0.0, segments=2, subsurf=0, weighted=True):
    if bevel > 0:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = segments
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(40)
        m.harden_normals = False
    if subsurf:
        s = ob.modifiers.new('subsurf', 'SUBSURF')
        s.levels = subsurf
        s.render_levels = subsurf
    if weighted:
        ob.modifiers.new('wn', 'WEIGHTED_NORMAL')


def apply_mods(ob):
    select_only(ob)
    for m in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e:  # noqa: BLE001
            print('modifier apply failed', m.name, e)


# ------------------------------------------------------------------------------------------------
# Primitive builders
# ------------------------------------------------------------------------------------------------
def loft(name, sections, ring=20, power=2.6, cap=True):
    """Loft along X through cross-sections (x, top, bottom, width[, yoff]). Superellipse rings: power 2
    is an ellipse, higher is more box-like (a wooden stock is about 2.5-3)."""
    bm = bmesh.new()
    rings = []
    for s in sections:
        x, top, bot, w = s[0], s[1], s[2], s[3]
        yoff = s[4] if len(s) > 4 else 0.0
        zc, hz, hy = (top + bot) / 2, (top - bot) / 2, w / 2
        verts = []
        for i in range(ring):
            a = 2 * math.pi * i / ring
            c, sn = math.cos(a), math.sin(a)
            y = hy * math.copysign(abs(c) ** (2 / power), c)
            z = hz * math.copysign(abs(sn) ** (2 / power), sn)
            verts.append(bm.verts.new((x, y + yoff, zc + z)))
        rings.append(verts)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(ring):
            j = (i + 1) % ring
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return new_obj(name, me)


def loft_path(name, sections, ring=20, power=2.6):
    """Loft along a path in the XZ plane. Sections: (x, z, depth, width) - depth is measured in the XZ
    plane across the path, width along Y. Used for pistol grips and other parts that are not along X."""
    import mathutils
    pts = [Vector((s[0], 0, s[1])) for s in sections]
    bm = bmesh.new()
    rings = []
    for i, s in enumerate(sections):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        t = (b - a).normalized()
        across = Vector((-t.z, 0, t.x))
        hd, hy = s[2] / 2, s[3] / 2
        verts = []
        for k in range(ring):
            ang = 2 * math.pi * k / ring
            c, sn = math.cos(ang), math.sin(ang)
            u = hy * math.copysign(abs(c) ** (2 / power), c)
            v = hd * math.copysign(abs(sn) ** (2 / power), sn)
            co = pts[i] + Vector((0, u, 0)) + across * v
            verts.append(bm.verts.new(co))
        rings.append(verts)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(ring):
            j = (k + 1) % ring
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return new_obj(name, me)


def rod(name, p0, p1, r, segs=12):
    """Cylinder between two points."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    ob = lathe(name, [(0, 0), (0, r), (d.length, r), (d.length, 0)], segs=segs, axis='X')
    ob.location = p0
    ob.rotation_euler = d.to_track_quat('X', 'Z').to_euler()
    return ob


def lathe(name, profile, segs=24, axis='X', closed=True):
    """Revolve (pos, radius) pairs around an axis. Radius 0 points close the end."""
    bm = bmesh.new()
    rings = []
    for x, r in profile:
        ring = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            if axis == 'X':
                co = (x, r * math.cos(a), r * math.sin(a))
            elif axis == 'Z':
                co = (r * math.cos(a), r * math.sin(a), x)
            else:
                co = (r * math.cos(a), x, r * math.sin(a))
            ring.append(bm.verts.new(co))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return new_obj(name, me)


def box(name, size, loc, bevel=0.0015, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = new_obj(name, me)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        add_mods(ob, bevel=bevel, segments=2)
    return ob


def cyl(name, r, length, loc, axis='X', segs=20, bevel=0.0):
    prof = [(-length / 2, 0), (-length / 2, r), (length / 2, r), (length / 2, 0)]
    ob = lathe(name, prof, segs=segs, axis=axis)
    ob.location = loc
    if bevel:
        add_mods(ob, bevel=bevel, segments=2)
    return ob


def sphere(name, r, loc, segs=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=max(8, segs // 2), radius=r)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = new_obj(name, me)
    ob.location = loc
    return ob


def torus_arc(name, R, r, a0, a1, loc, rot=(0, 0, 0), segs=24, tube=10):
    """Partial torus in the XZ plane (centre at loc), from angle a0 to a1 (radians)."""
    bm = bmesh.new()
    rings = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        cx, cz = R * math.cos(a), R * math.sin(a)
        ring = []
        for k in range(tube):
            b = 2 * math.pi * k / tube
            off = r * math.cos(b)
            ring.append(bm.verts.new((cx + off * math.cos(a), r * math.sin(b), cz + off * math.sin(a))))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(tube):
            j = (k + 1) % tube
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = new_obj(name, me)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def join(name, objs):
    for o in objs:
        apply_mods(o)
    select_only(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


# ------------------------------------------------------------------------------------------------
# Materials (procedural, then baked)
# ------------------------------------------------------------------------------------------------
def _nodes(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return nt, bsdf


def wood_material(name, base=(0.32, 0.17, 0.08), dark=(0.16, 0.08, 0.035), scale=6.0, finish=0.45):
    """Walnut/beech stock: long grain along X (wave bands + noise), oiled finish."""
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (0.6, 9.0, 9.0)
    nt.links.new(tc.outputs['Object'], mapping.inputs['Vector'])
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.0
    noise.inputs['Detail'].default_value = 8.0
    nt.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
    wave = nt.nodes.new('ShaderNodeTexWave')
    wave.wave_type = 'RINGS'
    wave.inputs['Scale'].default_value = scale
    wave.inputs['Distortion'].default_value = 9.0
    wave.inputs['Detail'].default_value = 4.0
    nt.links.new(mapping.outputs['Vector'], wave.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].color = (*base, 1)
    ramp.color_ramp.elements[0].position = 0.2
    ramp.color_ramp.elements[1].position = 0.75
    mixf = nt.nodes.new('ShaderNodeMath')
    mixf.operation = 'MULTIPLY_ADD'
    nt.links.new(wave.outputs['Fac'], mixf.inputs[0])
    mixf.inputs[1].default_value = 0.75
    nt.links.new(noise.outputs['Fac'], mixf.inputs[2])
    nt.links.new(mixf.outputs['Value'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    rough = nt.nodes.new('ShaderNodeMapRange')
    rough.inputs['To Min'].default_value = finish - 0.12
    rough.inputs['To Max'].default_value = finish + 0.15
    nt.links.new(noise.outputs['Fac'], rough.inputs['Value'])
    nt.links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.25
    bump.inputs['Distance'].default_value = 0.0006
    nt.links.new(wave.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Metallic'].default_value = 0.0
    return mat


def steel_material(name, color=(0.045, 0.047, 0.05), rough=0.38, wear=0.35):
    """Blued / parkerised steel: dark, metallic, with fine pitting and worn high spots (pointiness)."""
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 160.0
    noise.inputs['Detail'].default_value = 10.0
    nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    big = nt.nodes.new('ShaderNodeTexNoise')
    big.inputs['Scale'].default_value = 14.0
    nt.links.new(tc.outputs['Object'], big.inputs['Vector'])
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    edge = nt.nodes.new('ShaderNodeMapRange')
    edge.inputs['From Min'].default_value = 0.52
    edge.inputs['From Max'].default_value = 0.62
    nt.links.new(geo.outputs['Pointiness'], edge.inputs['Value'])
    worn = nt.nodes.new('ShaderNodeMath')
    worn.operation = 'MULTIPLY'
    worn.inputs[1].default_value = wear
    nt.links.new(edge.outputs['Result'], worn.inputs[0])
    col = nt.nodes.new('ShaderNodeMix')
    col.data_type = 'RGBA'
    col.inputs['A'].default_value = (*color, 1)
    col.inputs['B'].default_value = (0.32, 0.32, 0.31, 1)
    nt.links.new(worn.outputs['Value'], col.inputs['Factor'])
    nt.links.new(col.outputs['Result'], bsdf.inputs['Base Color'])
    rmap = nt.nodes.new('ShaderNodeMapRange')
    rmap.inputs['To Min'].default_value = rough - 0.1
    rmap.inputs['To Max'].default_value = rough + 0.18
    nt.links.new(big.outputs['Fac'], rmap.inputs['Value'])
    nt.links.new(rmap.outputs['Result'], bsdf.inputs['Roughness'])
    bsdf.inputs['Metallic'].default_value = 0.92
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.08
    bump.inputs['Distance'].default_value = 0.0002
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


def paint_material(name, color, rough=0.62, dirt=0.55):
    """Matt army paint on steel: mottled, chipped to bare metal on edges (pointiness), mud and dust
    rising from the bottom (object Z), fine orange-peel bump."""
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    mottle = nt.nodes.new('ShaderNodeTexNoise')
    mottle.inputs['Scale'].default_value = 3.5
    mottle.inputs['Detail'].default_value = 6.0
    nt.links.new(tc.outputs['Object'], mottle.inputs['Vector'])
    fine = nt.nodes.new('ShaderNodeTexNoise')
    fine.inputs['Scale'].default_value = 90.0
    fine.inputs['Detail'].default_value = 8.0
    nt.links.new(tc.outputs['Object'], fine.inputs['Vector'])
    base = nt.nodes.new('ShaderNodeMix')
    base.data_type = 'RGBA'
    base.inputs['A'].default_value = (*[c * 0.82 for c in color], 1)
    base.inputs['B'].default_value = (*[min(1, c * 1.12) for c in color], 1)
    nt.links.new(mottle.outputs['Fac'], base.inputs['Factor'])
    # mud: strongest near the ground, broken up by noise
    mud_h = nt.nodes.new('ShaderNodeMapRange')
    mud_h.inputs['From Min'].default_value = 0.9
    mud_h.inputs['From Max'].default_value = 0.15
    nt.links.new(sep.outputs['Z'], mud_h.inputs['Value'])
    mud_n = nt.nodes.new('ShaderNodeMath')
    mud_n.operation = 'MULTIPLY'
    nt.links.new(mud_h.outputs['Result'], mud_n.inputs[0])
    nt.links.new(mottle.outputs['Fac'], mud_n.inputs[1])
    mud_k = nt.nodes.new('ShaderNodeMath')
    mud_k.operation = 'MULTIPLY'
    mud_k.inputs[1].default_value = dirt * 1.6
    nt.links.new(mud_n.outputs['Value'], mud_k.inputs[0])
    mud = nt.nodes.new('ShaderNodeMix')
    mud.data_type = 'RGBA'
    mud.clamp_factor = True
    mud.inputs['B'].default_value = (0.12, 0.09, 0.06, 1)
    nt.links.new(base.outputs['Result'], mud.inputs['A'])
    nt.links.new(mud_k.outputs['Value'], mud.inputs['Factor'])
    # chipped edges
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    edge = nt.nodes.new('ShaderNodeMapRange')
    edge.inputs['From Min'].default_value = 0.53
    edge.inputs['From Max'].default_value = 0.6
    nt.links.new(geo.outputs['Pointiness'], edge.inputs['Value'])
    chip = nt.nodes.new('ShaderNodeMath')
    chip.operation = 'MULTIPLY'
    nt.links.new(edge.outputs['Result'], chip.inputs[0])
    nt.links.new(fine.outputs['Fac'], chip.inputs[1])
    col = nt.nodes.new('ShaderNodeMix')
    col.data_type = 'RGBA'
    col.clamp_factor = True
    col.inputs['B'].default_value = (0.18, 0.17, 0.16, 1)
    nt.links.new(mud.outputs['Result'], col.inputs['A'])
    nt.links.new(chip.outputs['Value'], col.inputs['Factor'])
    nt.links.new(col.outputs['Result'], bsdf.inputs['Base Color'])
    rmap = nt.nodes.new('ShaderNodeMapRange')
    rmap.inputs['To Min'].default_value = rough - 0.12
    rmap.inputs['To Max'].default_value = min(1.0, rough + 0.2)
    nt.links.new(mottle.outputs['Fac'], rmap.inputs['Value'])
    nt.links.new(rmap.outputs['Result'], bsdf.inputs['Roughness'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.06
    bump.inputs['Distance'].default_value = 0.0004
    nt.links.new(fine.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Metallic'].default_value = 0.0
    return mat


def canvas_material(name, color):
    """Cotton duck canvas: woven bump, faded and stained."""
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    weave = nt.nodes.new('ShaderNodeTexWave')
    weave.inputs['Scale'].default_value = 140.0
    weave.inputs['Distortion'].default_value = 1.0
    nt.links.new(tc.outputs['Object'], weave.inputs['Vector'])
    stain = nt.nodes.new('ShaderNodeTexNoise')
    stain.inputs['Scale'].default_value = 4.0
    stain.inputs['Detail'].default_value = 5.0
    nt.links.new(tc.outputs['Object'], stain.inputs['Vector'])
    col = nt.nodes.new('ShaderNodeMix')
    col.data_type = 'RGBA'
    col.inputs['A'].default_value = (*[c * 0.75 for c in color], 1)
    col.inputs['B'].default_value = (*[min(1, c * 1.15) for c in color], 1)
    nt.links.new(stain.outputs['Fac'], col.inputs['Factor'])
    nt.links.new(col.outputs['Result'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.92
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.3
    bump.inputs['Distance'].default_value = 0.0006
    nt.links.new(weave.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


def plain_material(name, color, rough=0.6, metal=0.0):
    mat = bpy.data.materials.new(name)
    nt, bsdf = _nodes(mat)
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    return mat


def assign(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)


# ------------------------------------------------------------------------------------------------
# UVs, baking, export
# ------------------------------------------------------------------------------------------------
def unwrap(ob, margin=0.01):
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_material(ob, size=1024, name=None):
    """Bake the object's procedural material to base colour, roughness and normal images and replace it
    with an image-texture material the glTF exporter understands."""
    name = name or ob.name
    mat = ob.active_material
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    metal = bsdf.inputs['Metallic'].default_value
    imgs = {}
    for kind in ('color', 'rough', 'normal'):
        img = bpy.data.images.new(f'{name}_{kind}', size, size, alpha=False, float_buffer=False)
        img.colorspace_settings.name = 'sRGB' if kind == 'color' else 'Non-Color'
        imgs[kind] = img
    node = nt.nodes.new('ShaderNodeTexImage')
    nt.nodes.active = node
    select_only(ob)
    scn = bpy.context.scene
    scn.render.bake.margin = 8
    # Base colour (no lighting)
    node.image = imgs['color']
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'})
    node.image = imgs['rough']
    bpy.ops.object.bake(type='ROUGHNESS')
    node.image = imgs['normal']
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT')
    for img in imgs.values():
        img.pack()
    # Replace with an image-based material.
    baked = bpy.data.materials.new(f'{name}_baked')
    bnt, bb = _nodes(baked)
    uv = bnt.nodes.new('ShaderNodeUVMap')
    t_col = bnt.nodes.new('ShaderNodeTexImage')
    t_col.image = imgs['color']
    t_r = bnt.nodes.new('ShaderNodeTexImage')
    t_r.image = imgs['rough']
    t_n = bnt.nodes.new('ShaderNodeTexImage')
    t_n.image = imgs['normal']
    nm = bnt.nodes.new('ShaderNodeNormalMap')
    for t in (t_col, t_r, t_n):
        bnt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    bnt.links.new(t_col.outputs['Color'], bb.inputs['Base Color'])
    bnt.links.new(t_r.outputs['Color'], bb.inputs['Roughness'])
    bnt.links.new(t_n.outputs['Color'], nm.inputs['Color'])
    bnt.links.new(nm.outputs['Normal'], bb.inputs['Normal'])
    bb.inputs['Metallic'].default_value = metal
    ob.data.materials.clear()
    ob.data.materials.append(baked)
    return baked


def decimate(ob, ratio):
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = ratio
    apply_mods(ob)


def export_glb(path, objects):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_image_format='JPEG', export_jpeg_quality=88, export_yup=True,
    )
