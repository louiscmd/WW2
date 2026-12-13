"""Builds the rigged, animated infantry soldier and exports public/models/soldier.glb and soldier_desert.glb.

Run: blender -b --factory-startup --python tools/blender/soldier.py
  -> public/models/soldier.glb (body, skeleton, animations, the 1939 and 1944 variants) and
     public/models/soldier_desert.glb (El Alamein 1942: the 'uk' and 'dak' kit, headgear, insignia and levels of
     detail only, on the same skeleton and rest pose, no body or animations). The game loads the desert file only
     for battles with those variants and binds its meshes to soldier.glb's skeleton by bone name
     (src/world/models.ts SOLDIER_VARIANT_FILES), as soldier_su.glb. Never bake 'uk'/'dak' into soldier.glb: every
     battle loads it. SOLDIER_DESERT_OUT overrides the desert file's path.
Pacific file: SOLDIER_NATIONS=jp,usmc SOLDIER_OUT=public/models/soldier_pacific.glb (no desert file is written).

- Body: Blender Studio's CC0 realistic male base mesh (soldier_body.py), 1.75 m, hands closed in a grip.
  Only visible skin is kept (head, neck, hands); short hair and eyes with irises.
- Uniforms (soldier_clothes.py): cut from the body surface, draped and given clearance. Germany 1939: M36
  field tunic (dark green collar, five buttons, four pleated pockets with scalloped flaps, shoulder straps),
  trousers, marching boots. Poland 1939: wz. 36 tunic (stand-and-fall collar with branch patches, four
  pockets), trousers bloused over puttees, ankle boots.
- 1944 variants (same body, skeleton, animations and levels of detail):
  US Army at Omaha Beach ('us'): M1941 field jacket (falling collar, buttoned fly, slanted hip pocket flaps),
  wool trousers in a darker olive drab ('trousers' material), M1938 canvas leggings over russet service shoes;
  M1923 cartridge belt with ten pockets, M1910 canteen, first-aid pouch, haversack straps, the inflatable US
  Navy life belt round the waist, the assault gas mask in its black waterproof bag on the chest; M1928
  haversack with the T-handle entrenching tool and bayonet ('pack_us'); M1 helmet (rolled edge, liner, loose
  web chin straps) with an optional net; 29th and 1st Division patches, PFC and staff sergeant chevrons and the
  29th's NCO / officer helmet stripes as separate meshes.
  Germany 1944 ('de44'): M43 blouse (field-grey collar, plain pockets with straight flaps, six buttons), M43
  trousers in canvas gaiters over ankle boots, the 1939 kit (Y-straps, pouches, canister, spade, bayonet);
  M42 helmet without decals and an optional net; Gefreiter / Obergefreiter chevrons and Unteroffizier collar braid.
- Kit fitted to the garment surfaces. Germany: black belt and buckle, Y-straps, 2x3 K98k pouches, fluted
  gas-mask canister, bread bag, canteen, spade and bayonet. Poland: brown belt, two large pouches, gas-mask
  bag, bread bag, canteen, spade. M35 and wz. 31 helmets; packs.
- Skeleton: the same 23 bones as before, fitted to the new joints; automatic weights on the body, copied
  to the garments. Animations unchanged in kind: idle, walk, run, sprint, crouch_idle, crouch_walk, death.
- Mesh groups the game switches per country: body, de_kit, pl_kit, us_kit, de44_kit, pack, pack_us, breadbag,
  helmet_m35, helmet_wz31, helmet_m1(_net, _nco, _off), helmet_m42(_net), cap_de, cap_pl, us_patch29, us_patch1,
  us_rank_pfc, us_rank_ssgt, de44_rank_gefr, de44_rank_ogefr, de44_rank_uffz, fp_arms, lod1_<variant>, lod2_<variant>.
  Material names are the ones the game tints (uniform, legwear, boots, skin, helmet, leather, canvas, metal, metal_paint, trousers); net, liner, lifebelt, rubber and co2 keep their colours.
Character faces -Y (Blender front); left = +X.
"""
import math
import os
import re
import sys

sys.path.append(os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402
import soldier_bake as SBK  # noqa: E402
import soldier_body as SB  # noqa: E402
import soldier_clothes as SC  # noqa: E402
import soldier_insignia as INS  # noqa: E402
import soldier_desert as SD  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.environ.get('SOLDIER_OUT') or os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier.glb')
FPS = 30
# de, pl: 1939; us: US Army, Omaha Beach 1944; de44: German infantry in Normandy 1944. The Pacific soldiers of
# Tarawa 1943 are built into their own file (the game loads it only for those battles):
#   SOLDIER_NATIONS=jp,usmc SOLDIER_OUT=public/models/soldier_pacific.glb
# jp: Japanese Special Naval Landing Force (Rikusentai); usmc: US Marines, 2nd Marine Division.
# uk: British Eighth Army and dak: Afrikakorps, El Alamein 1942 (soldier_desert.py): built here with the rest (the
# tropical tunic and boots share the German cut) but exported to their own file, DESERT_OUT (main() below).
NATIONS = tuple(os.environ.get('SOLDIER_NATIONS', 'de,pl,us,de44,uk,dak').split(','))
DESERT_OUT = os.environ.get('SOLDIER_DESERT_OUT') or os.path.join(os.path.dirname(OUT), 'soldier_desert.glb')
# the meshes that go to DESERT_OUT: uk_kit, uk_patch_hd, uk_rank_*, dak_kit, dak_rank_*, pack_uk, the Brodie, the
# sand M35 and the Tropenhelm (with their nets), lod1/lod2_uk and _dak. cap_de, pack and breadbag (worn by the
# Afrikakorps too) stay in the main file.
DESERT_PART = re.compile(r'^(uk_|dak_|lod[12]_(uk|dak)$|pack_uk$|helmet_(brodie|dak|tropen)(_net)?$)')
J = {}
HANDLE = {}


# ------------------------------------------------------------------------------------------------
# Helpers: placing parts on a garment surface
# ------------------------------------------------------------------------------------------------
def bvh_of(objs):
    bm = bmesh.new()
    for o in objs:
        tmp = bmesh.new()
        tmp.from_mesh(o.data)
        tmp.transform(o.matrix_world)
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        tmp.free()
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def on_surface(bvh, x, z, front=True, depth_from=None):
    """Point and normal where a ray along +y (front) or -y (back) at (x, z) meets the surface."""
    o = Vector((x, -1.0 if front else 1.0, z))
    d = Vector((0, 1, 0)) if front else Vector((0, -1, 0))
    hit, nrm, _, _ = bvh.ray_cast(o, d)
    return hit, nrm


def patch(name, bvh, cx, cz, w, h, offset, front=True, nx=6, nz=6, point=0.0, thick=0.004):
    """A thin piece of cloth or leather lying on a surface: a grid projected onto it (pockets, flaps,
    patches). `point` drops the middle of the bottom edge into a point (a scalloped flap)."""
    verts, faces = [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / nz
            x = cx + (u - 0.5) * w
            z = cz + (0.5 - v) * h
            if j == nz and point:
                z -= point * (1 - abs(u - 0.5) * 2)
            hit, n = on_surface(bvh, x, z, front)
            if hit is None:
                hit, n = Vector((x, -0.15 if front else 0.15, z)), Vector((0, -1 if front else 1, 0))
            verts.append(hit + n * offset)
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1) if front else (a, a + nx + 1, a + nx + 2, a + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = thick
    sol.offset = 1.0
    W.apply_mods(ob)
    W.shade_smooth(ob, 40)
    return ob


def ring_outline(objs, z, clearance, cy, segs=40):
    """Closed outline (list of points) round the given meshes at height z, `clearance` outside them."""
    P = []
    for o in objs:
        P += [o.matrix_world @ v.co for v in o.data.vertices if abs((o.matrix_world @ v.co).z - z) < 0.015]
    P = [p for p in P if abs(p.x) < 0.26]
    rad = [0.0] * segs
    for p in P:
        a = math.atan2(p.y - cy, p.x)
        i = int((a + math.pi) / (2 * math.pi) * segs) % segs
        rad[i] = max(rad[i], math.hypot(p.x, p.y - cy))
    for _ in range(segs):
        for i in range(segs):
            if rad[i] == 0:
                rad[i] = max(rad[i - 1], rad[(i + 1) % segs])
    for _ in range(3):
        rad = [max(rad[i], (rad[i - 1] + rad[i] + rad[(i + 1) % segs]) / 3) for i in range(segs)]
    out = []
    for i in range(segs):
        a = -math.pi + (i + 0.5) / segs * 2 * math.pi
        r = rad[i] + clearance
        out.append(Vector((math.cos(a) * r, cy + math.sin(a) * r, z)))
    return out


def band(name, objs, z, height, clearance, thick, cy):
    """A belt-like band round the body at height z."""
    top = ring_outline(objs, z + height / 2, clearance, cy)
    bot = ring_outline(objs, z - height / 2, clearance, cy)
    n = len(top)
    verts = [tuple(p) for p in top] + [tuple(p) for p in bot]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = thick
    sol.offset = -1
    W.apply_mods(ob)
    W.shade_smooth(ob, 50)
    return ob, top


def strap_along(name, pts, normals, width, thick, offset):
    """A flat strap along a polyline lying on a surface (normals = surface normals at the points)."""
    verts, faces = [], []
    # average the surface normals along the strap so it does not twist over edges
    normals = [(normals[max(i - 1, 0)] + normals[i] * 2 + normals[min(i + 1, len(normals) - 1)]).normalized() for i in range(len(normals))]
    for i, (p, n) in enumerate(zip(pts, normals)):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(n).normalized()
        c = p + n * offset
        verts += [tuple(c - side * width / 2), tuple(c + side * width / 2)]
    for i in range(len(pts) - 1):
        a = 2 * i
        faces.append((a, a + 1, a + 3, a + 2))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = thick
    W.apply_mods(ob)
    W.shade_smooth(ob, 40)
    return ob


def place(ob, loc, rot=(0, 0, 0)):
    ob.location = loc
    ob.rotation_euler = rot
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


# ------------------------------------------------------------------------------------------------
# Head details: hair and eyes
# ------------------------------------------------------------------------------------------------
def hair(body, mats):
    """Short 1930s military haircut: the scalp above the hairline, lifted 3-6 mm, sides cut close."""
    head_y = J['head'].y
    brow_z = J['head'].z + 0.035
    ear_z = J['head'].z - 0.005

    def keep(c, f):
        if c.z < ear_z - 0.02:
            return False
        if c.y < head_y - 0.055 and c.z < brow_z + 0.035:
            return False  # forehead and face
        part, t, s = SC.classify(c, J)
        if part != 'head':
            return False
        # behind and above the ears, nape down to the base of the skull
        if c.z < ear_z + 0.03 and abs(c.x) > 0.06 and c.y < head_y + 0.02:
            return False  # in front of and around the ears
        return True
    h = SC._extract(body, keep, 'hair')
    # clean hairline: along a plane low at the nape and high at the temples, and above the forehead
    SC.cut(h, Vector((0, head_y, ear_z + 0.012)), Vector((0, -0.45, -1.0)).normalized())
    SC.cut(h, Vector((0, head_y - 0.05, brow_z + 0.03)), Vector((0, -1.0, -0.35)).normalized())
    for v in h.data.vertices:
        lift = 0.0035 + 0.003 * max(0.0, min(1.0, (v.co.z - ear_z) / 0.08))
        n = v.normal.copy()
        v.co += n * lift
    W.assign(h, mats['hair'])
    W.shade_smooth(h, 60)
    return h


def eyes(eye_objs, mats):
    out = []
    for e in eye_objs:
        e.data.materials.clear()
        e.data.materials.append(mats['eye'])
        e.data.materials.append(mats['iris'])
        c = sum((v.co for v in e.data.vertices), Vector()) / len(e.data.vertices)
        for p in e.data.polygons:
            d = (p.center - c).normalized()
            p.material_index = 1 if d.y < -0.82 else 0
        W.decimate(e, 0.3)
        W.shade_smooth(e, 80)
        out.append(e)
    return out


# ------------------------------------------------------------------------------------------------
# Uniform details and kit
# ------------------------------------------------------------------------------------------------
def helmet_shell(name, centre, rx, ry, rz, rim, flare, visor=0.0, segs=36, dome_rows=11, skirt_rows=5, thick=0.0035):
    """Steel helmet shell fitted to the head: an elliptic dome down to its equator, then a skirt that runs
    down to a rim whose height depends on the direction (`rim(a)`, a = 0 at the front), flaring outward by
    `flare` per metre of drop. `visor` pushes the front of the rim forward."""
    verts, faces = [], []
    cz = centre.z
    for r in range(dome_rows + skirt_rows + 1):
        for i in range(segs):
            a = i / segs * 2 * math.pi
            ux, uy = math.sin(a), -math.cos(a)
            if r <= dome_rows:
                phi = (r / dome_rows) * math.pi / 2
                x, y, z = rx * ux * math.sin(phi), ry * uy * math.sin(phi), cz + rz * math.cos(phi)
            else:
                t = (r - dome_rows) / skirt_rows
                z = cz - (cz - rim(a)) * t
                k = 1 + flare * (cz - z)
                front = max(0.0, -uy) ** 2 * visor * t
                x, y = rx * ux * k, ry * uy * k - front
            verts.append((centre.x + x, centre.y + y, z))
    for r in range(dome_rows + skirt_rows):
        for i in range(segs):
            a0, a1 = r * segs + i, r * segs + (i + 1) % segs
            faces.append((a0, a1, a1 + segs, a0 + segs))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if thick:
        sol = ob.modifiers.new('sol', 'SOLIDIFY')
        sol.thickness = thick
        sol.offset = -1
        W.apply_mods(ob)
    W.shade_smooth(ob, 70)
    return ob


def helmet_net(name, centre, rx, ry, rz, rim, flare, visor, mat, segs=16, rows=5):
    """A camouflage net over a helmet: a coarse copy of the shell 4 mm proud of it, turned into cords by a
    wireframe modifier (real holes, no transparency), tucked under the rim at the edge."""
    net = helmet_shell(name, centre, rx + 0.005, ry + 0.005, rz + 0.005, lambda a: rim(a) - 0.004, flare, visor=visor,
                       segs=segs, dome_rows=rows, skirt_rows=2, thick=0.0)
    wf = net.modifiers.new('wf', 'WIREFRAME')
    wf.thickness = 0.0028
    wf.use_even_offset = True
    wf.use_replace = True
    W.apply_mods(net)
    W.shade_smooth(net, 180)  # one normal per vertex: no split vertices in the file
    W.assign(net, mat)
    return net


def chin_strap(name, skin, side_pts, width=0.014):
    """A leather strap from one side of the helmet, along the jaw and under the chin to the other side,
    lying on the skin (points projected onto the face from outside)."""
    bv = bvh_of([skin])
    centre = Vector((0, J['head'].y + 0.01, J['head'].z - 0.04))
    pts, nrms = [], []
    a0, a1 = side_pts
    for k in range(21):
        t = k / 20
        ang = math.pi * t  # from the left side, under the chin, to the right side
        d = Vector((math.cos(ang), -0.55 * math.sin(ang), -1.05 * math.sin(ang))).normalized()
        p0 = a0.lerp(a1, t)
        o = centre + d * 0.3
        hit, nn, _, _ = bv.ray_cast(o, -d)
        if hit is None:
            continue
        if k in (0, 20):
            hit = p0
        pts.append(hit)
        nrms.append(nn)
    return strap_along(name, pts, nrms, width, 0.003, 0.0025)


def helmets(mats, skin):
    """M35 Stahlhelm and Polish wz. 31, fitted to this head (measured: brow 1.665 m, eye tops 1.648 m,
    head 0.162 m wide and 0.205 m long). Liner clearance about 2.5-3 cm."""
    parts = []
    hy = J['head'].y + 0.005
    side = (lambda a: abs(math.sin(a)))
    fr = (lambda a: max(0.0, math.cos(a)) ** 1.6)
    bk = (lambda a: max(0.0, -math.cos(a)) ** 1.6)
    # M35: deep skirt over the ears and neck, short visor; rim 1.69 at the front, 1.625 at the sides, 1.605 behind
    m35_rim = lambda a: 1.625 + (1.692 - 1.625) * fr(a) + (1.603 - 1.625) * bk(a)
    m35 = helmet_shell('helmet_m35', Vector((0, hy, 1.70)), 0.106, 0.124, 0.084, m35_rim, flare=2.4, visor=0.012)
    W.assign(m35, mats['helmet'])
    parts.append((m35, 'head'))
    for x in (-1, 1):  # ventilation lugs
        lug = W.cyl(f'helmet_m35_lug{x}', 0.0065, 0.006, (x * 0.104, hy - 0.005, 1.672), axis='X', segs=10, bevel=0.0015)
        W.assign(lug, mats['helmet'])
        parts.append((lug, 'head'))
    st = chin_strap('helmet_m35_strap', skin, (Vector((0.098, hy - 0.01, 1.632)), Vector((-0.098, hy - 0.01, 1.632))))
    W.assign(st, mats['leather'])
    parts.append((st, 'head'))
    # wz. 31: rounder dome, narrow brim all round; rim 1.688 front, 1.648 sides, 1.640 behind
    wz_rim = lambda a: 1.648 + (1.688 - 1.648) * fr(a) + (1.640 - 1.648) * bk(a)
    wz = helmet_shell('helmet_wz31', Vector((0, hy, 1.695)), 0.108, 0.126, 0.09, wz_rim, flare=3.2, visor=0.008)
    W.assign(wz, mats['helmet'])
    parts.append((wz, 'head'))
    st = chin_strap('helmet_wz31_strap', skin, (Vector((0.1, hy - 0.01, 1.652)), Vector((-0.1, hy - 0.01, 1.652))))
    W.assign(st, mats['leather'])
    parts.append((st, 'head'))
    # M42: the M35 shell pressed in one piece, the rim left raw (not rolled) and flaring a little more
    m42_rim = lambda a: 1.623 + (1.692 - 1.623) * fr(a) + (1.600 - 1.623) * bk(a)
    m42_args = (Vector((0, hy, 1.70)), 0.106, 0.124, 0.084, m42_rim, 2.9, 0.012)
    m42 = helmet_shell('helmet_m42', *m42_args[:5], flare=m42_args[5], visor=m42_args[6], thick=0.003)
    W.assign(m42, mats['helmet'])
    parts.append((m42, 'head'))
    for x in (-1, 1):
        lug = W.cyl(f'helmet_m42_lug{x}', 0.006, 0.005, (x * 0.104, hy - 0.005, 1.672), axis='X', segs=8, bevel=0.0012)
        W.assign(lug, mats['helmet'])
        parts.append((lug, 'head'))
    st = chin_strap('helmet_m42_strap', skin, (Vector((0.098, hy - 0.01, 1.632)), Vector((-0.098, hy - 0.01, 1.632))))
    W.assign(st, mats['leather'])
    parts.append((st, 'head'))
    parts.append((helmet_net('helmet_m42_net', *m42_args[:5], m42_args[5], m42_args[6], mats['net']), 'head'))
    # M1 (US): a wide round pot, the rim nearly level (a little lower over the ears and at the back) with a
    # rolled steel edge, a short peak; the fibre liner's edge shows just inside the rim. Cotton web chin
    # strap hanging loose from the bales on each side (on 6 June most were worn unbuckled).
    m1_rim = lambda a: 1.648 + (1.688 - 1.648) * fr(a) + (1.640 - 1.648) * bk(a)
    m1_args = (Vector((0, hy + 0.004, 1.698)), 0.113, 0.131, 0.094, m1_rim, 1.0, 0.012)
    m1 = helmet_shell('helmet_m1', *m1_args[:5], flare=m1_args[5], visor=m1_args[6], thick=0.003)
    W.assign(m1, mats['helmet'])
    parts.append((m1, 'head'))
    edge = helmet_shell('helmet_m1_edge', Vector((0, hy + 0.004, 1.698)), 0.113, 0.131, 0.094, lambda a: m1_rim(a) - 0.006, flare=1.0,
                        visor=0.012, segs=36, dome_rows=11, skirt_rows=5, thick=0.0)
    bm = bmesh.new()  # keep only the band round the rim: the rolled edge (a rounder lip than the shell)
    bm.from_mesh(edge.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if min(v.co.z for v in f.verts) > m1_rim(math.atan2(f.calc_center_median().x, -(f.calc_center_median().y - hy))) + 0.004], context='FACES')
    bm.to_mesh(edge.data)
    bm.free()
    sol = edge.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.005
    sol.offset = 0
    W.apply_mods(edge)
    W.assign(edge, mats['helmet'])
    parts.append((edge, 'head'))
    liner = helmet_shell('helmet_m1_liner', Vector((0, hy + 0.004, 1.698)), 0.108, 0.126, 0.089, lambda a: m1_rim(a) + 0.004, flare=1.0,
                         visor=0.008, segs=28, dome_rows=1, skirt_rows=2, thick=0.0)
    bm = bmesh.new()
    bm.from_mesh(liner.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > m1_rim(math.atan2(f.calc_center_median().x, -(f.calc_center_median().y - hy))) + 0.02], context='FACES')
    bm.to_mesh(liner.data)
    bm.free()
    sol = liner.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.002
    W.apply_mods(liner)
    W.assign(liner, mats['liner'])
    parts.append((liner, 'head'))
    for x, s_ in ((1, 'L'), (-1, 'R')):  # bales and the loose strap ends
        bale = rounded_box(f'helmet_m1_bale{s_}', (0.004, 0.016, 0.012), (x * 0.116, hy + 0.004, 1.648), bevel=0.0015, subsurf=0)
        W.assign(bale, mats['metal_paint'])
        parts.append((bale, 'head'))
        top = Vector((x * 0.118, hy + 0.004, 1.646))
        pts = [top + Vector((x * 0.004 * min(1, k / 2), -0.006 * k, -0.019 * k)) for k in range(6)]
        nrm = [Vector((x, 0, 0))] * len(pts)
        st = strap_along(f'helmet_m1_strap{s_}', pts, nrm, 0.016, 0.0018, 0.001)
        W.assign(st, mats['canvas'])
        parts.append((st, 'head'))
        if x > 0:  # the buckle on the left strap, the hook end on the right
            bk_ = rounded_box('helmet_m1_buckle', (0.004, 0.02, 0.016), tuple(pts[-1] + Vector((x * 0.003, 0, 0.004))), bevel=0.001, subsurf=0)
            W.assign(bk_, mats['metal_paint'])
            parts.append((bk_, 'head'))
    parts.append((helmet_net('helmet_m1_net', *m1_args[:5], m1_args[5], m1_args[6], mats['net']), 'head'))
    # US Marine Corps camouflage helmet cover (first worn in numbers on Tarawa): a herringbone twill cover printed
    # in the "Mitchell" leaf pattern, green side out, pulled over the M1 shell and tucked under the rim, a slit
    # for the foliage on each side
    cover = helmet_shell('helmet_m1_cover', Vector((0, hy + 0.004, 1.698)), 0.116, 0.134, 0.097, lambda a: m1_rim(a) + 0.001, flare=1.0,
                         visor=0.012, segs=36, dome_rows=11, skirt_rows=5, thick=0.0018)
    W.assign(cover, mats['camo'])
    W.unwrap(cover, margin=0.01)
    parts.append((cover, 'head'))
    # Japanese Type 90 (1930) steel helmet, the Navy's with the brass anchor badge of the Special Naval Landing
    # Force on the front: a high rounded pot with a short flared brim all round, the cloth tapes tied under the
    # chin (no leather strap), often under a string net or a cloth cover
    t90_rim = lambda a: 1.660 + (1.684 - 1.660) * fr(a) + (1.650 - 1.660) * bk(a)
    t90_args = (Vector((0, hy + 0.002, 1.706)), 0.106, 0.124, 0.092, t90_rim, 2.2, 0.006)
    t90 = helmet_shell('helmet_t90', *t90_args[:5], flare=t90_args[5], visor=t90_args[6], thick=0.003)
    W.assign(t90, mats['helmet'])
    parts.append((t90, 'head'))
    # the brim: a band flaring out about 11 mm all round from the bottom edge of the pot (a little more at the front)
    c90 = t90_args[0]
    ring_in, ring_out = [], []
    for i in range(48):
        a = i / 48 * 2 * math.pi
        ux, uy = math.sin(a), -math.cos(a)
        z = t90_rim(a)
        k = 1 + 2.2 * (c90.z - z)
        front = max(0.0, -uy) ** 2 * 0.006
        p_in = Vector((c90.x + 0.106 * ux * k, c90.y + 0.124 * uy * k - front, z + 0.006))
        out = Vector((ux, uy, 0)).normalized()
        ring_in.append(p_in)
        ring_out.append(p_in + out * (0.011 + 0.004 * max(0.0, -uy)) + Vector((0, 0, -0.008)))
    me = bpy.data.meshes.new('helmet_t90_lip')
    n = len(ring_in)
    me.from_pydata([tuple(p) for p in ring_in + ring_out], [], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    lip = bpy.data.objects.new('helmet_t90_lip', me)
    bpy.context.scene.collection.objects.link(lip)
    W.shade_smooth(lip, 60)
    sol = lip.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.003
    sol.offset = 0
    W.apply_mods(lip)
    W.assign(lip, mats['helmet'])
    parts.append((lip, 'head'))
    for x in (-1, 1):  # the rivets of the liner and tape loops
        rv = W.cyl(f'helmet_t90_rivet{x}', 0.0045, 0.004, (x * 0.112, hy + 0.002, 1.672), axis='X', segs=10, bevel=0.0012)
        W.assign(rv, mats['helmet'])
        parts.append((rv, 'head'))
    st = chin_strap('helmet_t90_tapes', skin, (Vector((0.104, hy - 0.004, 1.662)), Vector((-0.104, hy - 0.004, 1.662))), width=0.011)
    W.assign(st, mats['canvas'])
    parts.append((st, 'head'))
    parts.append((anchor_badge('helmet_t90_badge', Vector((0, hy + 0.002 - 0.1235 - 0.0013, 1.714)), mats['metal']), 'head'))
    parts.append((helmet_net('helmet_t90_net', *t90_args[:5], t90_args[5], t90_args[6], mats['net']), 'head'))
    return parts


def anchor_badge(name, front, mat):
    """The Special Naval Landing Force's helmet badge: a brass fouled anchor about 35 mm tall under a five-petal
    cherry blossom, standing proud on the front of the Type 90 (front: the point on the shell, facing -Y)."""
    pieces = []
    x, y, z = front
    pieces.append(W.box(name + '_shank', (0.0032, 0.0022, 0.026), (x, y, z - 0.002), bevel=0.0006))
    pieces.append(W.box(name + '_stock', (0.016, 0.0022, 0.0030), (x, y, z + 0.008), bevel=0.0006))
    pieces.append(W.torus_arc(name + '_arms', 0.010, 0.0016, math.radians(200), math.radians(340), (x, y, z - 0.006), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    for s_ in (-1, 1):
        pieces.append(W.box(name + f'_fluke{s_}', (0.0045, 0.0022, 0.0035), (x + s_ * 0.0095, y, z - 0.0115), bevel=0.0005))
    pieces.append(W.torus_arc(name + '_ring', 0.0028, 0.0009, 0, 2 * math.pi, (x, y, z + 0.0122), rot=(math.radians(90), 0, 0), segs=10, tube=5))
    for k in range(5):  # the cherry blossom above
        a = math.radians(90 + k * 72)
        pieces.append(W.cyl(name + f'_petal{k}', 0.0030, 0.0022, (x + 0.0035 * math.cos(a), y, z + 0.0185 + 0.0035 * math.sin(a)), axis='Y', segs=10))
    ob = W.join(name, pieces)
    W.assign(ob, mat)
    return ob


def catmull(ctrl, n):
    """Points along a Catmull-Rom spline through the control points, n per segment."""
    P = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(ctrl[-1].copy())
    return out


def surface_path(bv, ctrl, n=8, iters=4):
    """A smooth path through the control points lying on the surface: projected onto the nearest surface
    point, smoothed, projected again (no kinks where the surface has edges). Returns points and normals."""
    pts = catmull([Vector(c) for c in ctrl], n)
    for it in range(iters):
        pts = [bv.find_nearest(p)[0] for p in pts]
        if it < iters - 1:
            pts = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)] + [pts[-1]]
    return pts, [bv.find_nearest(p)[1] for p in pts]


def seat_rigid(ob, bv, offset=0.001):
    """Rests a rigid object (pouch, bag, can, buckle) flat against a surface without bending it: turned so
    its thin side faces the surface (normal averaged over the contact area, the object kept upright), then
    moved along the normal until its closest point is `offset` from the surface."""
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    V = [v.co.copy() for v in me.vertices]
    c = sum(V, Vector()) / len(V)
    dx = max(v.x for v in V) - min(v.x for v in V)
    dy = max(v.y for v in V) - min(v.y for v in V)
    q, n0, _, _ = bv.find_nearest(c)
    acc = Vector()
    side0 = Vector((-n0.y, n0.x, 0)).normalized() if Vector((n0.x, n0.y, 0)).length > 1e-4 else Vector((1, 0, 0))
    for a in (-0.03, 0.0, 0.03):
        for b in (-0.03, 0.0, 0.03):
            r = bv.find_nearest(q + side0 * a + Vector((0, 0, b)))
            if r[1] is not None:
                acc += r[1]
    n = acc.normalized()
    h = Vector((n.x, n.y, 0))
    if h.length > 1e-4:
        h.normalize()
        thin = (1.0, 0.0) if dx < dy else (0.0, 1.0)
        yaw = math.atan2(h.y, h.x) - math.atan2(thin[1], thin[0])
        while yaw > math.pi / 2:
            yaw -= math.pi
        while yaw < -math.pi / 2:
            yaw += math.pi
        R = Matrix.Rotation(yaw, 4, 'Z')
        side = Vector((-h.y, h.x, 0))
        tilt = math.asin(max(-0.5, min(0.5, n.z)))
        R = Matrix.Rotation(tilt, 4, side) @ R
        for v in me.vertices:
            v.co = c + (R @ (v.co - c))
    dmin = 1e9
    for v in me.vertices:
        loc, nn, _, _ = bv.find_nearest(v.co)
        dmin = min(dmin, (v.co - loc).dot(nn))
    for v in me.vertices:
        v.co += n * (offset - dmin)
    me.update()
    return ob


def seat(ob, bv, offset=0.0015, follow=0.015):
    """Rests an object against a surface: moved along the surface normal until its nearest point touches,
    then its back (the vertices within `follow` of the surface) laid onto the surface, so it follows the
    curve of the body instead of touching at one corner."""
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    ds = []
    for v in me.vertices:
        loc, n, _, _ = bv.find_nearest(v.co)
        ds.append(((v.co - loc).dot(n), n))
    i = min(range(len(ds)), key=lambda k: ds[k][0])
    shift = ds[i][1] * (offset - ds[i][0])
    for v in me.vertices:
        v.co += shift
    for v in me.vertices:
        loc, n, _, _ = bv.find_nearest(v.co)
        d = (v.co - loc).dot(n)
        if d < offset + follow:
            k = max(0.0, min(1.0, (d - offset) / follow))
            v.co = (loc + n * offset).lerp(v.co, k * k)
    me.update()
    return ob


def trunk_of(tunic):
    """A copy of the tunic without its sleeves: the surface things rest on (a bag at the hip must not be
    pulled onto the arm hanging beside it)."""
    t = tunic.copy()
    t.data = tunic.data.copy()
    bpy.context.scene.collection.objects.link(t)
    bm = bmesh.new()
    bm.from_mesh(t.data)
    kill = [f for f in bm.faces if SC.classify(f.calc_center_median(), J)[0] in ('uarm', 'farm', 'hand')]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(t.data)
    bm.free()
    return t


def rounded_box(name, size, loc, bevel=0.008, rot=(0, 0, 0), subsurf=1):
    b = W.box(name, size, loc, bevel=bevel, rot=rot)
    if subsurf:
        W.add_mods(b, subsurf=subsurf)
    W.apply_mods(b)
    W.select_only(b)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    W.shade_smooth(b, 45)
    return b


def collar_from(tunic, height, tilt_in, name):
    """The collar grown from the tunic's own neck opening: its lower edge IS the tunic's neck edge (same
    points), so there is no gap; it rises `height` and leans in by `tilt_in` toward the neck."""
    bm = bmesh.new()
    bm.from_mesh(tunic.data)
    nz = J['neck'].z - 0.03
    edges = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - nz) < 0.06 and abs(v.co.x) < 0.14 for v in e.verts)]
    adj = {}
    for e in edges:
        a, b = e.verts
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    start = max(adj, key=lambda v: v.co.y)  # start at the back
    loop, prev, cur = [start], None, start
    while True:
        nxt = [u for u in adj[cur] if u is not prev]
        if not nxt:
            break
        prev, cur = cur, nxt[0]
        if cur is start:
            break
        loop.append(cur)
    pts = [v.co.copy() for v in loop]
    bm.free()
    c = sum(pts, Vector()) / len(pts)
    n = len(pts)
    top = []
    for p in pts:
        q = p + Vector((0, 0, height))
        r = Vector((q.x - c.x, q.y - c.y, 0))
        top.append(Vector((c.x, c.y, q.z)) + r * (1 - tilt_in))
    verts = [tuple(p) for p in pts] + [tuple(p) for p in top]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.005
    sol.offset = 1
    W.apply_mods(ob)
    W.shade_smooth(ob, 50)
    print('COLLAR', name, 'loop points', n)
    return ob, top


def surface_button(name, src, x, z, lift, mat, r=0.0085):
    hit, nn = on_surface(src, x, z)
    if hit is None:
        return None
    b = W.cyl(name, r, 0.0045, (0, 0, 0), axis='Y', segs=14, bevel=0.0018)
    b.matrix_world = Matrix.Translation(hit + nn * lift) @ nn.to_track_quat('Y', 'Z').to_matrix().to_4x4()
    W.select_only(b)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    W.assign(b, mat)
    return b


def caps(mats):
    """Field caps. Germany: M34 Feldmuetze, a low boat-shaped side cap with a turned-up flap all round.
    Poland: rogatywka wz. 35, a stiff band, a crown flaring to a square top with its corners to the front,
    back and sides, and a black peak. Both in the uniform material (tinted by the game)."""
    parts = []
    hy = J['head'].y + 0.005
    # M34: band from the brow line up, then a soft low crown
    band_z = 1.672
    m34 = helmet_shell('cap_de', Vector((0, hy, band_z + 0.035)), 0.09, 0.114, 0.115,
                       lambda a: band_z - 0.004 * abs(math.cos(a)), flare=0.0, segs=32, dome_rows=10, skirt_rows=3, thick=0.003)
    # the side cap's ridge: above the skull the crown narrows side to side into a fold along the top
    top = J['crown'].z + 0.008
    for v in m34.data.vertices:
        if v.co.z > top:
            k = min(1.0, (v.co.z - top) / (band_z + 0.15 - top))
            v.co.x *= 1.0 - 0.8 * k
    for v in m34.data.vertices:  # flatten the very top into a ridge line
        v.co.z = min(v.co.z, J['crown'].z + 0.04)
    flap = helmet_shell('cap_de_flap', Vector((0, hy, band_z + 0.004)), 0.0935, 0.1175, 0.001,
                        lambda a: band_z - 0.006, flare=0.0, segs=32, dome_rows=1, skirt_rows=2, thick=0.003)
    # keep only the flap ring (drop its tiny dome) and raise it front and back like the real cap
    bm = bmesh.new()
    bm.from_mesh(flap.data)
    kill = [f for f in bm.faces if f.calc_center_median().z > band_z + 0.0035]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    for v in bm.verts:
        a = math.atan2(v.co.x, -(v.co.y - hy))
        v.co.z += 0.018 * abs(math.cos(a)) ** 3 * (1 if v.co.z > band_z - 0.003 else 0.5)
    bm.to_mesh(flap.data)
    bm.free()
    for o in (m34, flap):
        W.assign(o, mats['uniform'])
        parts.append((o, 'head'))
    # Rogatywka: band, flared four-cornered crown, peak
    rb_z = 1.69
    verts, faces = [], []
    segs = 32
    rows = [(rb_z - 0.004, 0.0), (rb_z + 0.035, 0.0), (rb_z + 0.07, 1.0), (rb_z + 0.082, 1.0)]
    for z, k in rows:
        for i in range(segs):
            a = i / segs * 2 * math.pi
            ux, uy = math.sin(a), -math.cos(a)
            r0x, r0y = 0.09, 0.112
            # square top: a superellipse rotated 45 degrees, corners to the front, back and sides
            sq = (abs(math.cos(a) * 0.7071 - math.sin(a) * 0.7071) ** 4 + abs(math.cos(a) * 0.7071 + math.sin(a) * 0.7071) ** 4) ** -0.25
            r = 1.0 + k * (0.42 * sq - 0.12)
            x, y = r0x * ux * r, r0y * uy * r
            verts.append((x, hy + y, z if z < rb_z + 0.08 else z))
    for r in range(len(rows) - 1):
        for i in range(segs):
            a0, a1 = r * segs + i, r * segs + (i + 1) % segs
            faces.append((a0, a1, a1 + segs, a0 + segs))
    # flat top
    top0 = (len(rows) - 1) * segs
    verts.append((0, hy, rb_z + 0.082))
    c = len(verts) - 1
    for i in range(segs):
        faces.append((top0 + i, top0 + (i + 1) % segs, c))
    me = bpy.data.meshes.new('cap_pl')
    me.from_pydata(verts, [], faces)
    rog = bpy.data.objects.new('cap_pl', me)
    bpy.context.scene.collection.objects.link(rog)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    rog.modifiers.new('sol', 'SOLIDIFY').thickness = 0.003
    W.apply_mods(rog)
    W.shade_smooth(rog, 40)
    W.assign(rog, mats['uniform'])
    parts.append((rog, 'head'))
    # peak: a curved half-disc at the front of the band, angled down
    pv, pf = [], []
    for i in range(13):
        a = math.radians(-70 + i * (140 / 12))
        for rr in (1.0, 1.55):
            x = math.sin(a) * 0.092 * rr
            y = hy - math.cos(a) * 0.114 * rr
            z = rb_z - (rr - 1.0) * 0.06
            pv.append((x, y, z))
    for i in range(12):
        pf.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    me = bpy.data.meshes.new('cap_pl_peak')
    me.from_pydata(pv, [], pf)
    peak = bpy.data.objects.new('cap_pl_peak', me)
    bpy.context.scene.collection.objects.link(peak)
    peak.modifiers.new('sol', 'SOLIDIFY').thickness = 0.003
    W.apply_mods(peak)
    W.shade_smooth(peak, 40)
    W.assign(peak, mats['visor'])
    parts.append((peak, 'head'))
    return parts


def uniform_details(nation, g, mats):
    """Collar, placket, buttons, pockets with flaps and shoulder straps, all built onto the tunic surface.
    de: M36 (dark green collar, pleated pockets, scalloped flaps); de44: M43 (field-grey collar, plain pockets,
    straight flaps, six buttons); pl: wz. 36; us: M1941 field jacket (lay-down collar, buttoned fly, slanted
    hip pockets with flaps, no breast pockets); dak: the tropical tunic (the M36's pockets and scalloped flaps, the
    collar worn open); uk: the battledress blouse (soldier_desert.py)."""
    if nation == 'uk':
        return SD.uniform_details_uk(g, mats)
    pre = f'{nation}_'
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    bv = bvh_of([tunic, skirt])
    bvs = bvh_of([skirt])
    cz = J['chest'].z
    # jp: brass buttons; usmc: the dark blackened steel tack buttons of the HBT utilities
    btn = mats['metal'] if nation in ('pl', 'jp') else mats['metal_paint']
    # the open falling collar of the M1941 jacket, the Marines' P41 utility jacket and the tropical tunic (worn open)
    usl = nation in ('us', 'usmc', 'dak')
    if usl:
        # a falling collar lying out over the shoulders (the tropical tunic's worn open, a little taller)
        col, col_top = collar_from(tunic, 0.013 if nation == 'dak' else 0.014, -0.5 if nation == 'dak' else -0.4, pre + 'collar')
    else:
        col, col_top = collar_from(tunic, 0.042 if nation in ('de', 'de44') else 0.045 if nation == 'jp' else 0.048, 0.1, pre + 'collar')
    W.assign(col, mats['collar_de'] if nation == 'de' else mats['uniform'])
    parts.append((col, 'skin'))
    neck_z = J['neck'].z - 0.03
    if nation == 'pl':
        # branch-of-service patches (lapki) on the collar fronts, laid on the collar
        bvc = bvh_of([col])
        for x in (-1, 1):
            p = rounded_box(pre + f'lapka{x}', (0.03, 0.0025, 0.022), (x * 0.038, J['neck'].y - 0.08, neck_z + 0.024), bevel=0.001, subsurf=0)
            seat_rigid(p, bvc, 0.0005)
            W.assign(p, mats['patch_pl'])
            parts.append((p, 'skin'))
    # Placket and buttons down the front
    top_z, bot_z = neck_z - 0.015, J['waist'].z - 0.1
    if usl:
        top_z -= 0.03  # the collar is worn open: the fly starts lower
    plk = patch(pre + 'placket', bv, 0.0, (top_z + bot_z) / 2 - 0.02, 0.036 if not usl else 0.042, top_z - bot_z + 0.06, 0.0012, nx=2, nz=12, thick=0.0025)
    W.assign(plk, mats['uniform'])
    parts.append((plk, 'skin'))
    nb = {'de': 5, 'de44': 6, 'pl': 4, 'us': 5, 'jp': 5, 'usmc': 4, 'dak': 4}[nation]
    for i in range(nb):
        z = top_z - 0.01 - (top_z - 0.01 - bot_z) * i / (nb - 1)
        b = surface_button(pre + f'button{i}', bv, 0.006 if usl else 0.0, z, 0.0045, btn, r=0.0085 if not usl else 0.007)
        if b:
            parts.append((b, 'skin'))
    # Pockets: a patch with real thickness (pleat) and a flap standing slightly proud, with a button
    point = {'de': (0.018, 0.02), 'pl': (0.006, 0.006), 'de44': (0.0, 0.0), 'us': (0.0, 0.0), 'jp': (0.0, 0.0), 'usmc': (0.0, 0.0), 'dak': (0.018, 0.02)}[nation]
    pleat = 0.007 if nation in ('de', 'pl', 'dak') else 0.0035  # the M43 pockets have no pleats
    for x in (-1, 1):
        pieces = []
        if nation == 'us':
            # slanted hip pockets: only the flap shows on the front of the jacket
            sf = patch(pre + f'flap_s{x}', bvs, x * 0.085, J['hip.L'].z + 0.1, 0.13, 0.04, 0.003, nx=6, nz=2, thick=0.003)
            for v in sf.data.vertices:  # slant: the outer end higher
                v.co.z += (abs(v.co.x) - 0.085) * 0.35
            pieces = [sf]
            btns = ((x * 0.085, J['hip.L'].z + 0.092, bvs),)
        elif nation == 'usmc':
            # P41 HBT utility jacket: three open patch pockets without flaps, one on the left breast (stencilled
            # with the eagle, globe and anchor) and two large ones low on the front
            pieces = [patch(pre + f'pocket_s{x}', bvs, x * 0.095, J['hip.L'].z + 0.045, 0.165, 0.17, 0.0012, nx=5, nz=6, thick=0.003)]
            if x > 0:
                pieces.append(patch(pre + 'pocket_b', bv, 0.085, cz + 0.065, 0.12, 0.13, 0.0012, nx=5, nz=6, thick=0.003))
            btns = ()
        else:
            bp = patch(pre + f'pocket_b{x}', bv, x * 0.085, cz + 0.07, 0.115, 0.13, 0.0012, nx=5, nz=6, thick=pleat)
            fl = patch(pre + f'flap_b{x}', bv, x * 0.085, cz + 0.128, 0.126, 0.048, 0.0085 if pleat > 0.004 else 0.005, nx=6, nz=2, point=point[0], thick=0.004)
            sp = patch(pre + f'pocket_s{x}', bvs, x * 0.1, J['hip.L'].z + 0.03, 0.16, 0.17, 0.0012, nx=5, nz=6, thick=pleat)
            sf = patch(pre + f'flap_s{x}', bvs, x * 0.1, J['hip.L'].z + 0.118, 0.172, 0.052, 0.0085 if pleat > 0.004 else 0.005, nx=6, nz=2, point=point[1], thick=0.004)
            pieces = [bp, fl, sp, sf]
            btns = ((x * 0.085, cz + 0.118, bv), (x * 0.1, J['hip.L'].z + 0.105, bvs))
        for o in pieces:
            W.assign(o, mats['uniform'])
            parts.append((o, 'skin'))
        for k, (px, pz, src) in enumerate(btns):
            b = surface_button(pre + f'pbutton{x}{k}', src, px, pz, 0.0145 if pleat > 0.004 else 0.009, btn, r=0.0075 if nation != 'us' else 0.006)
            if b:
                parts.append((b, 'skin'))
    # Shoulder straps: from beside the collar to the shoulder seam, lying on the shoulder (none on the Japanese
    # Navy's green landing uniform or the Marines' utilities)
    bvt = bvh_of([tunic])
    for s, x in ((('L', 1), ('R', -1)) if nation not in ('jp', 'usmc') else ()):
        sh = J[f'shoulder.{s}']
        a = bvt.ray_cast(Vector((x * 0.075, J['neck'].y + 0.005, 2.0)), Vector((0, 0, -1)))[0]
        b = bvt.ray_cast(Vector((x * (abs(sh.x) + 0.02), sh.y, 2.0)), Vector((0, 0, -1)))[0]
        if a is None or b is None:
            continue
        pts, nrms = surface_path(bvt, [a, a.lerp(b, 0.5), b], n=6)
        st = strap_along(pre + f'shoulderstrap{s}', pts, nrms, 0.046 if nation != 'us' else 0.038, 0.0035, 0.0012)
        W.assign(st, mats['collar_de'] if nation == 'de' else mats['uniform'])
        parts.append((st, 'skin'))
        nn = nrms[2]
        bb = W.cyl(pre + f'sbutton{s}', 0.0065, 0.004, (0, 0, 0), axis='Y', segs=12, bevel=0.0012)
        bb.matrix_world = Matrix.Translation(pts[2] + nn * 0.0065) @ nn.to_track_quat('Y', 'Z').to_matrix().to_4x4()
        W.select_only(bb)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        W.assign(bb, btn)
        parts.append((bb, 'skin'))
    return parts


def kit(nation, g, mats):
    """Belt and everything on it, built against the uniform: nothing floats."""
    if nation == 'uk':
        return SD.kit_uk(g, mats)
    pre = f'{nation}_'
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    cy = J['pelvis'].y
    belt_z = J['waist'].z - 0.005
    bvb = bvh_of([tunic, skirt])
    # Belt: its outline projected onto the tunic, 2 mm off the cloth
    usb = nation in ('us', 'usmc')
    bh = 0.03 if usb else 0.0225  # the M1923 cartridge belt is a wide web belt
    top = ring_outline([tunic, skirt], belt_z + bh, 0.003, cy, segs=48)
    bot = ring_outline([tunic, skirt], belt_z - bh, 0.003, cy, segs=48)
    n = len(top)
    me = bpy.data.meshes.new(pre + 'belt')
    me.from_pydata([tuple(p) for p in top] + [tuple(p) for p in bot], [], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    belt = bpy.data.objects.new(pre + 'belt', me)
    bpy.context.scene.collection.objects.link(belt)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    belt.modifiers.new('sol', 'SOLIDIFY').thickness = 0.0045
    W.apply_mods(belt)
    W.shade_smooth(belt, 50)
    W.assign(belt, mats['canvas'] if usb else mats['leather'])
    parts.append((belt, 'skin'))
    trunk = trunk_of(tunic)
    bv_belt = bvh_of([belt, skirt, trunk])
    front = min(top, key=lambda p: p.y)
    de = nation in ('de', 'de44', 'dak')
    bk = rounded_box(pre + 'buckle', (0.056 if de else 0.05 if nation == 'pl' else 0.045, 0.006, 0.044 if not usb else 0.05), (0, front.y - 0.01, belt_z), bevel=0.003, subsurf=0)
    seat_rigid(bk, bvh_of([belt]), 0.0005)
    W.assign(bk, mats['metal_paint'] if de or usb else mats['metal'])
    parts.append((bk, 'skin'))

    def belt_point(x, back=False):
        cands = [p for p in top if (p.y - cy) * (1 if back else -1) > 0]
        return min(cands, key=lambda p: abs(p.x - x))

    def hang(ob, x, back=False, drop=0.0, surf=None):
        """Puts an object's top edge at the top of the belt at x and rests it against the body below."""
        p = belt_point(x, back)
        W.select_only(ob)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        zmax = max(v.co.z for v in ob.data.vertices)
        c = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
        shift = Vector((p.x - c.x, p.y - c.y + (0.03 if back else -0.03), p.z + 0.012 - drop - zmax))
        for v in ob.data.vertices:
            v.co += shift
        seat_rigid(ob, surf or bv_belt, 0.001)
        return ob

    def loop_over_belt(name, x, width, back=False):
        """The leather loop by which a pouch or bag hangs: over the top of the belt and down behind it."""
        p = belt_point(x, back)
        nn = bvb.find_nearest(p)[1]
        ctrl = [p + Vector((0, 0, -0.035)) + nn * 0.012, p + Vector((0, 0, 0.026)) + nn * 0.008, p + Vector((0, 0, 0.03)) - nn * 0.002]
        pts, nrms = surface_path(bvh_of([belt]), ctrl, n=4, iters=2)
        st = strap_along(name, pts, nrms, width, 0.003, 0.0015)
        W.assign(st, mats['leather'])
        return st

    if de:
        # K98k pouches: three pockets on one back plate each side of the buckle, hung on the belt
        for x in (-1, 1):
            pieces = []
            for k in range(3):
                pieces.append(rounded_box(pre + f'pouchc{x}{k}', (0.043, 0.032, 0.07), (k * 0.045 * x, 0, 0), bevel=0.007))
                pieces.append(rounded_box(pre + f'pouchl{x}{k}', (0.046, 0.036, 0.018), (k * 0.045 * x, -0.002, 0.03), bevel=0.005))
            pieces.append(rounded_box(pre + f'pouchp{x}', (0.14, 0.006, 0.075), (x * 0.045, 0.018, 0.0), bevel=0.003, subsurf=0))
            pouch = W.join(pre + f'pouch{x}', pieces)
            hang(pouch, x * 0.105)
            W.assign(pouch, mats['leather'])
            parts.append((pouch, 'skin'))
            for k in range(2):
                parts.append((loop_over_belt(pre + f'ploop{x}{k}', x * (0.075 + k * 0.06), 0.02), 'skin'))
        # Y-straps: hooks on the belt front, over the shoulders, a D-ring in the middle of the back,
        # one strap down to the belt behind.
        bvt = bvh_of([tunic])
        bvtb = bvh_of([tunic, belt])
        ring_pt = on_surface(bvt, 0.0, J['chest'].z + 0.02, front=False)[0]
        for s, x in (('L', 1), ('R', -1)):
            f0 = belt_point(x * 0.1)
            f1 = on_surface(bvt, x * 0.1, J['chest'].z, True)[0]
            f2 = on_surface(bvt, x * 0.098, J['uchest'].z + 0.02, True)[0]
            sh = bvt.ray_cast(Vector((x * 0.1, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
            b1 = on_surface(bvt, x * 0.095, J['uchest'].z + 0.02, False)[0]
            b2 = on_surface(bvt, x * 0.05, J['chest'].z + 0.07, False)[0]
            ctrl = [p for p in (f0 + Vector((0, 0, 0.02)), f1, f2, sh, b1, b2, ring_pt) if p is not None]
            pts, nrms = surface_path(bvtb, ctrl, n=8)
            st = strap_along(pre + f'ystrap{s}', pts, nrms, 0.03, 0.0035, 0.0025)
            W.assign(st, mats['leather'])
            parts.append((st, 'skin'))
            hook = rounded_box(pre + f'yhook{s}', (0.022, 0.006, 0.03), (f0.x, f0.y - 0.008, f0.z + 0.01), bevel=0.002, subsurf=0)
            seat_rigid(hook, bvh_of([belt]), 0.0005)
            W.assign(hook, mats['metal_paint'])
            parts.append((hook, 'skin'))
        rb = belt_point(0.0, back=True)
        pts, nrms = surface_path(bvtb, [ring_pt, ring_pt.lerp(rb, 0.5), rb + Vector((0, 0, 0.015))], n=6)
        st = strap_along(pre + 'ystrap_back', pts, nrms, 0.034, 0.0035, 0.0025)
        W.assign(st, mats['leather'])
        parts.append((st, 'skin'))
        ring = W.torus_arc(pre + 'dring', 0.016, 0.003, 0, 2 * math.pi, (0, 0, 0))
        nn = bvt.find_nearest(ring_pt)[1]
        ring.matrix_world = Matrix.Translation(ring_pt + nn * 0.006) @ nn.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        W.select_only(ring)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        W.assign(ring, mats['metal_paint'])
        parts.append((ring, 'skin'))
        # Gas-mask canister: fluted can across the back on the right, against the body
        can = W.lathe(pre + 'gascan', [(0, 0), (0, 0.052), (0.012, 0.056), (0.235, 0.056), (0.25, 0.048), (0.255, 0)], segs=24)
        can.rotation_euler = (0, math.radians(90), math.radians(-10))
        W.select_only(can)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        hang(can, -0.1, back=True, drop=0.07, surf=bv_belt)
        W.assign(can, mats['metal_paint'])
        parts.append((can, 'skin'))
        # Bayonet in its frog on the left hip
        bay = rounded_box(pre + 'bayonet', (0.024, 0.014, 0.3), (0, 0, 0), bevel=0.004)
        hang(bay, 0.19, back=False, drop=0.02)
        W.assign(bay, mats['metal_paint'])
        parts.append((bay, 'skin'))
        parts.append((loop_over_belt(pre + 'bayloop', 0.19, 0.022), 'skin'))
    elif usb:
        parts += us_kit(pre, g, mats, belt, belt_point, hang, bvb, marine=nation == 'usmc')
    elif nation == 'jp':
        parts += jp_kit(pre, g, mats, belt, belt_point, hang, loop_over_belt)
    else:
        # Polish pouches: two large leather pouches either side of the buckle, on belt loops
        for x in (-1, 1):
            body_ = rounded_box(pre + f'pouchb{x}', (0.088, 0.036, 0.078), (0, 0, 0), bevel=0.01)
            lid = rounded_box(pre + f'pouchl{x}', (0.092, 0.04, 0.022), (0, -0.002, 0.033), bevel=0.006)
            pouch = W.join(pre + f'pouch{x}', [body_, lid])
            hang(pouch, x * 0.1)
            W.assign(pouch, mats['leather'])
            parts.append((pouch, 'skin'))
            parts.append((loop_over_belt(pre + f'ploop{x}', x * 0.1, 0.024), 'skin'))
        # Gas-mask bag on the left hip, on a sling over the right shoulder
        gb = rounded_box(pre + 'gasbag', (0.075, 0.17, 0.2), (0, 0, 0), bevel=0.03)
        hang(gb, 0.2, back=False, drop=0.05)
        W.assign(gb, mats['canvas'])
        parts.append((gb, 'skin'))
        bvt = bvh_of([tunic])
        top_bag = max(gb.data.vertices, key=lambda v: v.co.z).co.copy()
        sh = bvt.ray_cast(Vector((-0.11, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
        ctrl = [top_bag + Vector((0, 0, -0.01)), on_surface(bvt, 0.1, J['chest'].z - 0.05, True)[0],
                on_surface(bvt, -0.02, J['uchest'].z, True)[0], sh, on_surface(bvt, -0.02, J['uchest'].z, False)[0],
                on_surface(bvt, 0.12, J['chest'].z - 0.05, False)[0], top_bag + Vector((0, 0.03, -0.01))]
        pts, nrms = surface_path(bvh_of([tunic, belt, gb]), [p for p in ctrl if p is not None], n=8)
        sl = strap_along(pre + 'gassling', pts, nrms, 0.025, 0.003, 0.0035)
        W.assign(sl, mats['canvas'])
        parts.append((sl, 'skin'))
    if nation not in ('us', 'usmc'):  # the US entrenching tool rides on the haversack (pack_us)
        # Spade on the left hip behind, hung on the belt
        sp = rounded_box(pre + 'spade', (0.032, 0.15, 0.21), (0, 0, 0), bevel=0.012)
        hang(sp, 0.15, back=True, drop=0.02)
        W.assign(sp, mats['leather'])
        parts.append((sp, 'skin'))
        parts.append((loop_over_belt(pre + 'sploop', 0.15, 0.022, back=True), 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


def us_kit(pre, g, mats, belt, belt_point, hang, bvb, marine=False):
    """US rifleman, Omaha Beach: M1923 cartridge belt with ten pockets, M1910 canteen and first-aid pouch,
    haversack shoulder straps, the inflatable US Navy life belt round the waist above the cartridge belt, and
    the assault gas mask in its black waterproof bag on the chest.
    marine: a US Marine on Tarawa: the same cartridge belt with two canteens (water was short on Betio), the
    first-aid pouch, the M1941 pack suspenders, the Ka-Bar fighting knife on the left hip; no life belt, and
    the gas mask left aboard ship by most."""
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    cy = J['pelvis'].y
    belt_z = J['waist'].z - 0.005
    bv_belt = bvh_of([belt, skirt])
    # cartridge pockets: five each side, the front three and two round the hip
    for x in (-1, 1):
        for k, (px, back) in enumerate(((0.05, False), (0.098, False), (0.143, False), (0.172, True), (0.135, True))):
            pk = rounded_box(pre + f'cpocket{x}{k}', (0.044, 0.026, 0.07), (0, 0, 0), bevel=0.006, subsurf=0)
            lid = rounded_box(pre + f'cpocketl{x}{k}', (0.046, 0.03, 0.02), (0, -0.002, 0.028), bevel=0.004, subsurf=0)
            pc = W.join(pre + f'cpocketj{x}{k}', [pk, lid])
            hang(pc, x * px, back=back, drop=0.016)
            W.assign(pc, mats['canvas'])
            parts.append((pc, 'skin'))
    # M1910 canteen in its felt-lined cover on the right hip behind, first-aid pouch behind on the left
    can = rounded_box(pre + 'canteen', (0.1, 0.055, 0.16), (0, 0, 0), bevel=0.02)
    hang(can, -0.105, back=True, drop=0.012)
    if marine:  # a second canteen behind the left hip, the Ka-Bar in its leather sheath on the left front
        can2 = rounded_box(pre + 'canteen2', (0.1, 0.055, 0.16), (0, 0, 0), bevel=0.02)
        hang(can2, 0.16, back=True, drop=0.012)
        W.assign(can2, mats['canvas'])
        parts.append((can2, 'skin'))
        kb = rounded_box(pre + 'kabar', (0.028, 0.016, 0.30), (0, 0, 0), bevel=0.006)
        hang(kb, 0.19, back=False, drop=0.0)
        W.assign(kb, mats['leather'])
        parts.append((kb, 'skin'))
        pom = W.cyl(pre + 'kabar_pommel', 0.012, 0.012, (0, 0, 0), axis='Z', segs=10, bevel=0.002)
        kc = sum((v.co for v in kb.data.vertices), Vector()) / len(kb.data.vertices)
        place(pom, (kc.x, kc.y, max(v.co.z for v in kb.data.vertices) + 0.05))
        W.assign(pom, mats['metal_paint'])
        parts.append((pom, 'skin'))
        grip = W.cyl(pre + 'kabar_grip', 0.013, 0.075, (0, 0, 0), axis='Z', segs=12, bevel=0.003)
        place(grip, (kc.x, kc.y, max(v.co.z for v in kb.data.vertices) + 0.012))
        W.assign(grip, mats['leather'])
        parts.append((grip, 'skin'))
    W.assign(can, mats['canvas'])
    parts.append((can, 'skin'))
    cap = W.cyl(pre + 'canteen_cap', 0.013, 0.02, (0, 0, 0), axis='Z', segs=10, bevel=0.002)
    ccen = sum((v.co for v in can.data.vertices), Vector()) / len(can.data.vertices)
    place(cap, (ccen.x - 0.025, ccen.y + 0.012, max(v.co.z for v in can.data.vertices) + 0.004))
    W.assign(cap, mats['metal_paint'])
    parts.append((cap, 'skin'))
    fa = rounded_box(pre + 'firstaid', (0.07, 0.03, 0.085), (0, 0, 0), bevel=0.008)
    hang(fa, 0.075, back=True, drop=0.01)
    W.assign(fa, mats['canvas'])
    parts.append((fa, 'skin'))
    # haversack straps: from the belt in front, over each shoulder, straight down the back to the belt
    bvt = bvh_of([tunic])
    bvtb = bvh_of([tunic, belt])
    for s, x in (('L', 1), ('R', -1)):
        f0 = belt_point(x * 0.085)
        f1 = on_surface(bvt, x * 0.09, J['chest'].z, True)[0]
        f2 = on_surface(bvt, x * 0.092, J['uchest'].z + 0.02, True)[0]
        sh = bvt.ray_cast(Vector((x * 0.1, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
        b1 = on_surface(bvt, x * 0.095, J['uchest'].z + 0.02, False)[0]
        b2 = on_surface(bvt, x * 0.088, J['chest'].z - 0.05, False)[0]
        rb = belt_point(x * 0.085, back=True)
        ctrl = [p for p in (f0 + Vector((0, 0, 0.025)), f1, f2, sh, b1, b2, rb + Vector((0, 0, 0.025))) if p is not None]
        pts, nrms = surface_path(bvtb, ctrl, n=8)
        st = strap_along(pre + f'hstrap{s}', pts, nrms, 0.032, 0.003, 0.0035)
        W.assign(st, mats['canvas'])
        parts.append((st, 'skin'))
        hook = rounded_box(pre + f'hhook{s}', (0.02, 0.006, 0.026), (f0.x, f0.y - 0.008, f0.z + 0.012), bevel=0.002, subsurf=0)
        seat_rigid(hook, bvh_of([belt]), 0.0005)
        W.assign(hook, mats['metal_paint'])
        parts.append((hook, 'skin'))
    if marine:
        return parts
    # US Navy inflatable life belt: two rubberised chambers round the waist above the cartridge belt, with
    # the CO2 cylinders and their release levers at the front
    trunk = trunk_of(tunic)
    lb, ltop = band(pre + 'lifebelt', [trunk], belt_z + 0.07, 0.055, 0.022, 0.018, cy)
    W.assign(lb, mats['lifebelt'])
    parts.append((lb, 'skin'))
    front = min(ltop, key=lambda p: p.y)
    for x in (-1, 1):
        cyl = W.cyl(pre + f'co2_{x}', 0.009, 0.075, (0, 0, 0), axis='X', segs=10, bevel=0.003)
        place(cyl, (x * 0.05, front.y - 0.02, belt_z + 0.07))
        W.assign(cyl, mats['co2'])
        parts.append((cyl, 'skin'))
    # Assault gas mask in its waterproof bag, worn high on the chest, on a strap round the neck
    bvk = bvh_of([trunk])
    gb = rounded_box(pre + 'gasbag', (0.19, 0.075, 0.14), (0.02, J['chest'].y - 0.2, J['chest'].z + 0.04), bevel=0.03)
    seat_rigid(gb, bvh_of([trunk, lb]), 0.004)
    W.assign(gb, mats['rubber'])
    parts.append((gb, 'skin'))
    top_l = max((v.co for v in gb.data.vertices if v.co.x > 0.08), key=lambda c: c.z)
    top_r = max((v.co for v in gb.data.vertices if v.co.x < -0.04), key=lambda c: c.z)
    ctrl = [top_l + Vector((0, 0.01, -0.01)), on_surface(bvk, 0.075, J['uchest'].z + 0.03, True)[0],
            bvk.ray_cast(Vector((0.06, J['neck'].y + 0.02, 2.0)), Vector((0, 0, -1)))[0],
            on_surface(bvk, 0.0, J['neck'].z - 0.06, False)[0],
            bvk.ray_cast(Vector((-0.06, J['neck'].y + 0.02, 2.0)), Vector((0, 0, -1)))[0],
            on_surface(bvk, -0.07, J['uchest'].z + 0.03, True)[0], top_r + Vector((0, 0.01, -0.01))]
    pts, nrms = surface_path(bvh_of([trunk, gb]), [p for p in ctrl if p is not None], n=6)
    sl = strap_along(pre + 'gassling', pts, nrms, 0.022, 0.0025, 0.004)
    W.assign(sl, mats['rubber'])
    parts.append((sl, 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


def jp_kit(pre, g, mats, belt, belt_point, hang, loop_over_belt):
    """Japanese naval infantryman (Special Naval Landing Force), Betio 1943: the brown leather belt with the two
    Type 30 front cartridge pouches (30 rounds each) and the large rear pouch (60 rounds and the oil can), the
    Type 30 bayonet in its scabbard on the left hip, the aluminium canteen in its cover on the right hip on a
    sling over the left shoulder. No Y-straps."""
    parts = []
    tunic = g['tunic']
    for x in (-1, 1):
        body_ = rounded_box(pre + f'pouchb{x}', (0.075, 0.034, 0.062), (0, 0, 0), bevel=0.009)
        lid = rounded_box(pre + f'pouchl{x}', (0.079, 0.038, 0.02), (0, -0.002, 0.026), bevel=0.006)
        pouch = W.join(pre + f'pouch{x}', [body_, lid])
        hang(pouch, x * 0.095)
        W.assign(pouch, mats['leather'])
        parts.append((pouch, 'skin'))
        parts.append((loop_over_belt(pre + f'ploop{x}', x * 0.095, 0.022), 'skin'))
    rb = rounded_box(pre + 'rearpouch', (0.115, 0.042, 0.072), (0, 0, 0), bevel=0.01)
    hang(rb, 0.0, back=True, drop=0.004)
    W.assign(rb, mats['leather'])
    parts.append((rb, 'skin'))
    parts.append((loop_over_belt(pre + 'rloop', 0.0, 0.024, back=True), 'skin'))
    # Type 30 bayonet: the steel scabbard (about 420 mm) in its leather frog, the hilt and hooked quillon above it
    sc = rounded_box(pre + 'bayonet', (0.026, 0.014, 0.42), (0, 0, 0), bevel=0.005, rot=(math.radians(14), 0, 0))  # hangs angled back
    hang(sc, 0.19, back=False, drop=0.0)
    W.assign(sc, mats['metal_paint'])
    parts.append((sc, 'skin'))
    top = max(v.co.z for v in sc.data.vertices)
    scc = sum((v.co for v in sc.data.vertices), Vector()) / len(sc.data.vertices)
    hilt = rounded_box(pre + 'bayonet_hilt', (0.026, 0.020, 0.11), (scc.x, scc.y, top + 0.055), bevel=0.006)
    W.assign(hilt, mats['leather'])
    parts.append((hilt, 'skin'))
    parts.append((loop_over_belt(pre + 'bayloop', 0.19, 0.026), 'skin'))
    # Canteen on the right hip, its sling over the left shoulder
    can = rounded_box(pre + 'canteen', (0.06, 0.11, 0.17), (0, 0, 0), bevel=0.028)
    hang(can, -0.2, back=False, drop=0.03)
    W.assign(can, mats['canvas'])
    parts.append((can, 'skin'))
    cap = W.cyl(pre + 'canteen_cap', 0.012, 0.018, (0, 0, 0), axis='Z', segs=10, bevel=0.002)
    ccen = sum((v.co for v in can.data.vertices), Vector()) / len(can.data.vertices)
    place(cap, (ccen.x, ccen.y, max(v.co.z for v in can.data.vertices) + 0.006))
    W.assign(cap, mats['metal'])
    parts.append((cap, 'skin'))
    bvt = bvh_of([tunic])
    top_c = max(can.data.vertices, key=lambda v: v.co.z).co.copy()
    sh = bvt.ray_cast(Vector((0.11, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
    ctrl = [top_c + Vector((0, 0, -0.01)), on_surface(bvt, -0.1, J['chest'].z - 0.05, True)[0],
            on_surface(bvt, 0.02, J['uchest'].z, True)[0], sh, on_surface(bvt, 0.02, J['uchest'].z, False)[0],
            on_surface(bvt, -0.12, J['chest'].z - 0.05, False)[0], top_c + Vector((0, 0.03, -0.01))]
    pts, nrms = surface_path(bvh_of([tunic, belt, can]), [p for p in ctrl if p is not None], n=8)
    sl = strap_along(pre + 'cantsling', pts, nrms, 0.018, 0.003, 0.0035)
    W.assign(sl, mats['canvas'])
    parts.append((sl, 'skin'))
    return parts


def optional_kit(mats, g):
    """Bread bag with canteen (right hip, behind) and pack (on the back): shown or hidden per soldier."""
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    trunk = trunk_of(tunic)
    bv = bvh_of([trunk, skirt])
    belt_z = J['waist'].z - 0.005
    cy = J['pelvis'].y
    bag = rounded_box('breadbag', (0.07, 0.21, 0.18), (-0.17, cy + 0.09, belt_z - 0.1), bevel=0.025)
    seat_rigid(bag, bv, 0.001)
    W.assign(bag, mats['canvas'])
    parts.append((bag, 'skin'))
    cant = W.sphere('breadbag_canteen', 0.065, (0, 0, 0), segs=16)
    cant.scale = (0.5, 0.95, 1.3)
    xmin = min(v.co.x for v in bag.data.vertices)
    place(cant, (xmin - 0.03, cy + 0.11, belt_z - 0.12))
    seat_rigid(cant, bvh_of([bag]), 0.001)
    W.assign(cant, mats['metal_paint'])
    parts.append((cant, 'skin'))
    pack = rounded_box('pack', (0.32, 0.12, 0.3), (0, J['chest'].y + 0.22, J['chest'].z + 0.08), bevel=0.025)
    seat_rigid(pack, bvh_of([trunk]), 0.002)
    bpy.data.objects.remove(trunk)
    W.assign(pack, mats['canvas'])
    parts.append((pack, 'skin'))
    return parts


def us_pack(mats, g):
    """M1928 haversack on the back (shown or hidden per soldier like the pack): the tall narrow roll from the
    shoulder blades to the belt, the M1910 T-handle entrenching tool in its carrier on its back, blade down,
    and the M1905 bayonet in its scabbard along its left side."""
    parts = []
    trunk = trunk_of(g['tunic'])
    bv = bvh_of([trunk])
    by = J['chest'].y + 0.2
    hv = rounded_box('pack_us', (0.22, 0.09, 0.38), (0, by, J['chest'].z + 0.02), bevel=0.03)
    seat_rigid(hv, bv, 0.004)
    W.assign(hv, mats['canvas'])
    parts.append((hv, 'skin'))
    back = max(v.co.y for v in hv.data.vertices)
    zhi = max(v.co.z for v in hv.data.vertices)
    # the shovel carrier high on the haversack flap, the T-handle pointing down past the belt
    car = rounded_box('pack_us_tool', (0.15, 0.035, 0.2), (0, back + 0.014, zhi - 0.13), bevel=0.012)
    W.assign(car, mats['canvas'])
    parts.append((car, 'skin'))
    handle = W.cyl('pack_us_handle', 0.014, 0.24, (0, back + 0.022, zhi - 0.35), axis='Z', segs=10, bevel=0.003)
    W.assign(handle, mats['leather'])
    parts.append((handle, 'skin'))
    tee = W.cyl('pack_us_tee', 0.011, 0.09, (0, back + 0.022, zhi - 0.47), axis='X', segs=8, bevel=0.003)
    W.assign(tee, mats['leather'])
    parts.append((tee, 'skin'))
    xmax = max(v.co.x for v in hv.data.vertices)
    bay = rounded_box('pack_us_bayonet', (0.022, 0.018, 0.42), (xmax - 0.004, back - 0.02, J['chest'].z - 0.02), bevel=0.005)
    W.assign(bay, mats['canvas'])
    parts.append((bay, 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


# ------------------------------------------------------------------------------------------------
# Skeleton (same bones as before, new joints)
# ------------------------------------------------------------------------------------------------
BONES = [
    ('hips', 'pelvis', 'waist', None), ('spine', 'waist', 'chest', 'hips'), ('chest', 'chest', 'uchest', 'spine'),
    ('neck', 'neck', 'headb', 'chest'), ('head', 'headb', 'crown', 'neck'),
]
for _s in 'LR':
    BONES += [
        (f'shoulder.{_s}', 'uchest', f'shoulder.{_s}', 'chest'), (f'upperarm.{_s}', f'shoulder.{_s}', f'elbow.{_s}', f'shoulder.{_s}'),
        (f'forearm.{_s}', f'elbow.{_s}', f'wrist.{_s}', f'upperarm.{_s}'), (f'hand.{_s}', f'wrist.{_s}', None, f'forearm.{_s}'),
        (f'thigh.{_s}', f'hip.{_s}', f'knee.{_s}', 'hips'), (f'shin.{_s}', f'knee.{_s}', f'ankle.{_s}', f'thigh.{_s}'),
        (f'foot.{_s}', f'ankle.{_s}', f'toe.{_s}', f'shin.{_s}'),
    ]


def skeleton():
    arm = bpy.data.armatures.new('rig')
    rig = W.new_obj('rig', arm)
    W.select_only(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    for name, h, t, parent in BONES:
        b = eb.new(name)
        b.head = J[h].copy()
        if t is None:
            s = name[-1]
            b.tail = b.head + SB.HAND_FRAMES[s][0] * 0.16
        else:
            b.tail = J[t].copy()
        b.align_roll(Vector((0, -1, 0)))
        if parent:
            b.parent = eb[parent]
            b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
    return rig


def bind(body, rig):
    W.select_only(body)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')


ARM_BONES = tuple(f'{b}.{s}' for b in ('upperarm', 'forearm', 'hand') for s in 'LR')


def skin_like(ob, src, rig, arms='none', skirt=False):
    """Weights copied from the skinned body (nearest surface point).

    arms: 'all' keeps arm weights everywhere (hands, skin), 'sleeves' only where the garment is a sleeve,
    'none' removes them (skirt, trousers, kit: at rest the hands hang beside the hips, and without this the
    skirt would follow the hands). A vertex left with no weight goes to the trunk bone at its height.
    skirt: the tunic skirt follows the thighs only halfway (the rest from the hips), so it swings instead of
    splitting with each leg."""
    for g in src.vertex_groups:
        if g.name not in ob.vertex_groups:
            ob.vertex_groups.new(name=g.name)
    dt = ob.modifiers.new('wt', 'DATA_TRANSFER')
    dt.object = src
    dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'
    W.select_only(ob)
    bpy.ops.object.modifier_apply(modifier='wt')
    if arms == 'all' and not skirt:
        return
    vg = ob.vertex_groups
    idx = {g.index: g.name for g in vg}
    arm_idx = {vg[n].index for n in ARM_BONES if n in vg}
    thigh_idx = {vg[n].index for n in ('thigh.L', 'thigh.R') if n in vg}
    for v in ob.data.vertices:
        keep_arms = arms == 'all' or (arms == 'sleeves' and SC.classify(v.co, J)[0] in ('uarm', 'farm', 'hand'))
        ws = {g.group: g.weight for g in v.groups}
        if not keep_arms:
            for gi in arm_idx:
                if gi in ws:
                    vg[idx[gi]].remove([v.index])
                    ws.pop(gi)
        if skirt:
            moved = 0.0
            for gi in thigh_idx:
                if gi in ws:
                    half = ws[gi] * 0.5
                    vg[idx[gi]].add([v.index], half, 'REPLACE')
                    moved += half
            if moved:
                vg['hips'].add([v.index], ws.get(vg['hips'].index, 0.0) + moved, 'REPLACE')
        if sum(ws.values()) < 1e-3:
            z = v.co.z
            bone = 'chest' if z > J['chest'].z - 0.05 else 'spine' if z > J['waist'].z else 'hips'
            vg[bone].add([v.index], 1.0, 'REPLACE')


def attach(ob, bone):
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')


# ------------------------------------------------------------------------------------------------
# Animation (procedural, unchanged in kind)
# ------------------------------------------------------------------------------------------------
def key_pose(rig, frame, rot, hips_z=0.0, hips_y=0.0):
    for pb in rig.pose.bones:
        pb.rotation_euler = Euler(rot.get(pb.name, (0, 0, 0)), 'XYZ')
        pb.keyframe_insert('rotation_euler', frame=frame)
    hb = rig.pose.bones['hips']
    # Pose-bone location is in the bone's own axes: Y runs up the spine (vertical), Z was rolled to point
    # forward (-Y in Blender). hips_z is the vertical drop, hips_y a shift backward.
    hb.location = (0, hips_z, -hips_y)
    hb.keyframe_insert('location', frame=frame)


def gait(t, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist):
    rot = {}
    for s, ph in (('L', 0.0), ('R', 0.5)):
        a = 2 * math.pi * (t + ph)
        sw = math.sin(a)
        thigh = (thigh_f if sw > 0 else thigh_b) * sw
        swing = max(0.0, math.cos(a - 0.6))
        knee = -(knee_stance + knee_swing * swing ** 1.4)
        foot = -0.5 * (thigh + knee) * 0.6
        rot[f'thigh.{s}'] = (thigh, 0, 0)
        rot[f'shin.{s}'] = (knee, 0, 0)
        rot[f'foot.{s}'] = (foot, 0, 0)
    tw = twist * math.sin(2 * math.pi * t)
    rot['hips'] = (lean * 0.3, 0, tw)
    rot['spine'] = (lean * 0.4, 0, -tw * 0.8)
    rot['chest'] = (lean * 0.3, 0, -tw * 0.5)
    rot['neck'] = (-lean * 0.6, 0, 0)
    hz = -bob * (0.5 + 0.5 * math.cos(4 * math.pi * t))
    return rot, hz


ARMS_READY = {
    'upperarm.L': (math.radians(20), 0, math.radians(-15)), 'forearm.L': (math.radians(45), 0, 0),
    'upperarm.R': (math.radians(10), 0, math.radians(15)), 'forearm.R': (math.radians(50), 0, 0),
}


def action(rig, name, frames, fn, loop=True):
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in range(frames + (1 if loop else 0)):
        t = (f % frames) / frames if loop else f / frames
        rot, hz, hy = fn(t)
        rot = {**ARMS_READY, **rot}
        key_pose(rig, f + 1, rot, hz, hy)
    act.use_fake_user = True
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, act)
    strip.name = name
    rig.animation_data.action = None
    return act


def animations(rig):
    stride = {}
    leg = J['hip.L'].z - J['ankle.L'].z
    crouch_drop = 0.37 * leg / 0.83

    def loco(name, secs, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist):
        frames = int(round(secs * FPS))
        action(rig, name, frames, lambda t: (*gait(t, thigh_f, thigh_b, knee_swing, knee_stance, lean, bob, twist), 0.0))
        step = leg * (math.sin(thigh_f) + math.sin(thigh_b))
        stride[name] = (2 * step) / secs

    action(rig, 'idle', 60, lambda t: ({'chest': (math.radians(1.5) * math.sin(2 * math.pi * t), 0, 0), 'spine': (math.radians(2), 0, 0)}, 0.0, 0.0))
    loco('walk', 1.05, math.radians(24), math.radians(18), math.radians(55), math.radians(6), math.radians(4), 0.022, math.radians(5))
    loco('run', 0.70, math.radians(42), math.radians(26), math.radians(95), math.radians(14), math.radians(12), 0.04, math.radians(7))
    loco('sprint', 0.58, math.radians(52), math.radians(30), math.radians(115), math.radians(18), math.radians(20), 0.05, math.radians(8))

    def crouch_rot(extra):
        r = {}
        for s in 'LR':
            r[f'thigh.{s}'] = (math.radians(78), 0, math.radians(8 if s == 'L' else -8))
            r[f'shin.{s}'] = (math.radians(-112), 0, 0)
            r[f'foot.{s}'] = (math.radians(32), 0, 0)
        r['hips'] = (math.radians(14), 0, 0)
        r['spine'] = (math.radians(12), 0, 0)
        r['neck'] = (math.radians(-20), 0, 0)
        r.update(extra)
        return r

    action(rig, 'crouch_idle', 60, lambda t: (crouch_rot({'chest': (math.radians(6 + 1.5 * math.sin(2 * math.pi * t)), 0, 0)}), -crouch_drop, 0.05))

    def crouch_walk(t):
        rot, _ = gait(t, math.radians(28), math.radians(22), math.radians(45), math.radians(0), 0, 0, math.radians(4))
        base = crouch_rot({})
        for s in 'LR':
            base[f'thigh.{s}'] = (base[f'thigh.{s}'][0] + rot[f'thigh.{s}'][0] * 0.7, 0, base[f'thigh.{s}'][2])
            base[f'shin.{s}'] = (base[f'shin.{s}'][0] + rot[f'shin.{s}'][0] * 0.5 + math.radians(10), 0, 0)
        return base, -crouch_drop + 0.01 + 0.015 * math.cos(4 * math.pi * t), 0.05

    action(rig, 'crouch_walk', int(1.15 * FPS), crouch_walk)
    stride['crouch_walk'] = 2 * leg * (math.sin(math.radians(28 * 0.7)) + math.sin(math.radians(22 * 0.7))) / 1.15

    # Prone: the trunk turned face down about the hips, the hips lowered to the ground and moved back so
    # the body lies centred on the soldier's position; chest and head raised to look and aim.
    prone_drop = J['pelvis'].z - 0.14

    def prone_rot(extra):
        r = {'hips': (math.radians(88), 0, 0), 'spine': (math.radians(-6), 0, 0), 'chest': (math.radians(-20), 0, 0),
             'neck': (math.radians(-48), 0, 0), 'head': (math.radians(-10), 0, 0)}
        for s, sx in (('L', 1), ('R', -1)):
            r[f'thigh.{s}'] = (math.radians(-3), 0, math.radians(-7 * sx))
            r[f'shin.{s}'] = (math.radians(-4), 0, 0)
            r[f'foot.{s}'] = (math.radians(35), 0, 0)
        r.update(extra)
        return r

    action(rig, 'prone_idle', 60, lambda t: (prone_rot({'chest': (math.radians(-20 + 1.2 * math.sin(2 * math.pi * t)), 0, 0)}), -prone_drop, 0.5))

    def crawl(t):
        r = prone_rot({})
        for s, ph, sx in (('L', 0.0, 1), ('R', 0.5, -1)):
            a = 2 * math.pi * (t + ph)
            k = 0.5 + 0.5 * math.sin(a)  # 1 = knee drawn up
            r[f'thigh.{s}'] = (math.radians(-3 + 28 * k), 0, math.radians(-(7 + 22 * k) * sx))
            r[f'shin.{s}'] = (math.radians(-4 - 70 * k), 0, 0)
        r['spine'] = (math.radians(-6), 0, math.radians(5 * math.sin(2 * math.pi * t)))
        return r, -prone_drop + 0.02 * abs(math.sin(2 * math.pi * t)), 0.5

    action(rig, 'prone_crawl', int(1.4 * FPS), crawl)
    stride['prone_crawl'] = 0.62 / 1.4

    def death(t):
        k = min(1.0, t * 1.6)
        r = {'spine': (math.radians(-20 * k), 0, math.radians(10 * k)), 'neck': (math.radians(-25 * k), 0, 0)}
        for s in 'LR':
            r[f'thigh.{s}'] = (math.radians(40 * min(1, t * 3)) * (1 - t * 0.6), 0, 0)
            r[f'shin.{s}'] = (math.radians(-80 * min(1, t * 3)) * (1 - t * 0.5), 0, 0)
        r['hips'] = (math.radians(-88 * k * k), 0, 0)
        return r, -0.80 * k ** 1.5, 0.25 * k

    action(rig, 'death', 36, death, loop=False)
    print('STRIDE', {k: round(v, 3) for k, v in stride.items()})


# ------------------------------------------------------------------------------------------------
def materials():
    pm = W.plain_material
    return {
        'skin': pm('skin', (0.62, 0.42, 0.32), rough=0.55),
        'hair': pm('hair', (0.06, 0.045, 0.03), rough=0.8),
        'eye': pm('eye', (0.8, 0.78, 0.74), rough=0.2),
        'iris': pm('iris', (0.12, 0.1, 0.08), rough=0.2),
        'uniform': pm('uniform', (0.5, 0.5, 0.5), rough=0.95),
        'collar_de': pm('collar', (0.13, 0.17, 0.14), rough=0.95),
        'patch_pl': pm('patch', (0.06, 0.08, 0.2), rough=0.9),
        'visor': pm('visor', (0.015, 0.013, 0.012), rough=0.35),
        'legwear': pm('legwear', (0.5, 0.5, 0.5), rough=0.95),
        'boots': pm('boots', (0.03, 0.025, 0.02), rough=0.45),
        'helmet': pm('helmet', (0.5, 0.5, 0.5), rough=0.75, metal=0.2),
        'leather': pm('leather', (0.5, 0.5, 0.5), rough=0.55),
        'canvas': pm('canvas', (0.5, 0.5, 0.5), rough=0.95),
        'metal': pm('metal', (0.55, 0.5, 0.35), rough=0.35, metal=1.0),
        'metal_paint': pm('metal_paint', (0.5, 0.5, 0.5), rough=0.7, metal=0.3),
        'trousers': pm('trousers', (0.5, 0.5, 0.5), rough=0.95),
        # fixed colours (not tinted by the game)
        'net': pm('net', (0.07, 0.075, 0.045), rough=1.0),
        'liner': pm('liner', (0.11, 0.1, 0.06), rough=0.8),
        'lifebelt': pm('lifebelt', (0.2, 0.2, 0.15), rough=0.7),
        'rubber': pm('rubber', (0.025, 0.025, 0.022), rough=0.55),
        'co2': pm('co2', (0.5, 0.5, 0.48), rough=0.4, metal=0.8),
        'camo': camo_material(),
    }


def camo_material():
    """The USMC helmet cover's printed leaf pattern ("Mitchell", green side): a light green ground with
    overlapping blotches of dark green, brown and olive, drawn into a small texture (not tinted by the game)."""
    import random
    S = 256
    rnd = random.Random(1943)
    ground = (0.40, 0.42, 0.25)
    cols = [(0.14, 0.20, 0.10), (0.27, 0.19, 0.10), (0.24, 0.30, 0.15), (0.09, 0.12, 0.07)]
    blobs = []
    for c in cols:
        for _ in range(40):
            blobs.append((rnd.random(), rnd.random(), 0.025 + 0.04 * rnd.random(), 0.5 + rnd.random(), rnd.random() * math.pi, c))
    px = []
    for j in range(S):
        for i in range(S):
            u, v = i / S, j / S
            c = ground
            for bx, by, r, e, rot, col in blobs:
                du, dv = (u - bx + 0.5) % 1.0 - 0.5, (v - by + 0.5) % 1.0 - 0.5  # tiles seamlessly
                cu, cv = du * math.cos(rot) + dv * math.sin(rot), -du * math.sin(rot) + dv * math.cos(rot)
                wob = 1 + 0.25 * math.sin(7 * math.atan2(cv, cu) + bx * 20)
                if (cu / e) ** 2 + (cv * e) ** 2 < (r * wob) ** 2:
                    c = col
            px += [c[0], c[1], c[2], 1.0]
    img = bpy.data.images.new('camo_mitchell', S, S)
    img.pixels = px
    img.pack()
    m = bpy.data.materials.new('camo')
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = 0.95
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = img
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


def face_shapes(ob):
    """Shape keys for face variety; the game mixes them per soldier (positive and negative). Smooth
    displacement fields round landmarks measured on this mesh (nose tip, chin), applied to everything in the
    head group (skin, hair, eyes) so the parts stay together. The cranium under the helmet does not move."""
    head, neck = J['head'], J['neck']
    vs = ob.data.vertices
    mid = [v.co.copy() for v in vs if neck.z - 0.02 < v.co.z < head.z + 0.06 and abs(v.co.x) < 0.012 and v.co.y < head.y - 0.03]
    nose = min(mid, key=lambda c: c.y)
    chin = min((c for c in mid if c.z < nose.z - 0.045), key=lambda c: c.y)
    print('FACE landmarks nose', tuple(round(a, 3) for a in nose), 'chin', tuple(round(a, 3) for a in chin))

    def sm(a, b, x):
        t = max(0.0, min(1.0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)

    brow_z = nose.z + 0.064  # brow ridge (measured: eye tops 1.648 m, brow 1.665 m)

    def jaw_wide(c):
        w = sm(head.y + 0.06, head.y - 0.02, c.y) * sm(nose.z, chin.z + 0.012, c.z) * sm(chin.z - 0.035, chin.z - 0.004, c.z)
        return Vector((c.x * 0.15 * w, 0, 0))

    def face_long(c):
        w = sm(head.y + 0.03, nose.y + 0.05, c.y) * sm(nose.z + 0.005, chin.z + 0.02, c.z) * sm(chin.z - 0.045, chin.z - 0.005, c.z)
        return Vector((0, -0.002 * w, -0.013 * w))

    def nose_big(c):
        w = sm(0.032, 0.0, (c - nose).length) * sm(head.y - 0.03, nose.y + 0.03, c.y)
        return Vector((c.x * 0.2 * w, -0.005 * w, -0.002 * w))

    def brow_heavy(c):
        w = sm(0.026, 0.0, math.hypot(abs(c.x) - 0.033, c.z - brow_z)) * sm(nose.y + 0.07, nose.y + 0.035, c.y) * sm(brow_z - 0.017, brow_z - 0.006, c.z)
        return Vector((0, -0.0045 * w, -0.0015 * w))

    def cheeks_full(c):
        w = sm(0.045, 0.0, math.hypot(abs(c.x) - 0.047, c.z - (nose.z - 0.004), (c.y - (nose.y + 0.05)) * 0.7))
        return Vector((math.copysign(0.008 * w, c.x), -0.0035 * w, 0))

    def ears_out(c):
        w = sm(0.062, 0.074, abs(c.x)) * sm(0.045, 0.02, abs(c.z - (nose.z + 0.03))) * sm(0.05, 0.02, abs(c.y - head.y - 0.005))
        return Vector((math.copysign(0.007 * w, c.x), 0.002 * w, 0))

    ob.shape_key_add(name='Basis', from_mix=False)
    for name, fn in (('jaw_wide', jaw_wide), ('face_long', face_long), ('nose_big', nose_big),
                     ('brow_heavy', brow_heavy), ('cheeks_full', cheeks_full), ('ears_out', ears_out)):
        k = ob.shape_key_add(name=name, from_mix=False)
        k.slider_min, k.slider_max = -1.0, 1.0
        n = 0
        for i, v in enumerate(vs):
            d = fn(v.co)
            if d.length > 1e-6:
                k.data[i].co = v.co + d
                n += 1
        print('FACE key', name, 'moves', n, 'vertices')


def join_group(name, objs, rig):
    # every part needs the same UV layer before joining, or parts that have one (the insignia decals)
    # lose their UVs when the first object has none
    for o in objs:
        if not o.data.uv_layers:
            # one constant point: a default layout (a square per face) would split every vertex on export
            uvl = o.data.uv_layers.new(name='UVMap')
            for d in uvl.data:
                d.uv = (0.0, 0.0)
        elif o.data.uv_layers[0].name != 'UVMap' and 'UVMap' not in o.data.uv_layers:
            o.data.uv_layers[0].name = 'UVMap'
    W.select_only(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    ob.parent = rig
    if not any(m.type == 'ARMATURE' for m in ob.modifiers):
        m = ob.modifiers.new('rig', 'ARMATURE')
        m.object = rig
    return ob


def texture_uniform(nation, g, parts, mats, full):
    """Packs the garments' UVs, bakes folds (normal map) and contact shadows (detail map) with the kit in
    place, and gives the garments and the cloth details on them the nation's textured materials."""
    if os.environ.get('SOLDIER_NO_BAKE'):
        return
    SBK.cylinder_uvs(g['skirt'], J['pelvis'].y)
    order = ['tunic', 'skirt', 'trousers', 'boots', 'puttees', 'leggings', 'gaiters', 'anklets', 'shoes']
    lows = [g[k] for k in order if k in g]
    kinds = [k for k in order if k in g]
    SBK.pack(lows)
    occ = [o for o, _ in parts] + [full]
    nimg, dimg = SBK.bake_nation(lows, kinds, occ, J, nation)
    mu = SBK.textured_material(f'uniform.{nation}', 'uniform', nimg, dimg, rough=0.95)
    lg = SBK.textured_material(f'legwear.{nation}', 'legwear', nimg, dimg, rough=0.95)
    bt = SBK.textured_material(f'boots.{nation}', 'boots', nimg, dimg, rough=0.5, normal_strength=0.6)
    # US: wool trousers of a different olive drab from the field jacket, tinted separately
    tr = SBK.textured_material(f'trousers.{nation}', 'trousers', nimg, dimg, rough=0.95) if nation == 'us' else mu
    for k, ob in g.items():
        ob.data.materials.clear()
        ob.data.materials.append(bt if k in ('boots', 'shoes') else lg if k in SC.LEGWEAR.values() else tr if k == 'trousers' else mu)
    # cloth details (pockets, flaps, placket, Polish collar and shoulder straps) take the same material and
    # the UVs of the garment under them, so they carry its folds and shadows
    # Cloth details on top (pockets, flaps, placket, Polish collar and shoulder straps) take the same
    # material, mapped to an unbaked corner of the atlas (plain cloth, flat normal): the garment's own
    # texture under them holds the shadow they cast, which must not show on them.
    for ob, _ in parts:
        if ob.data.materials and ob.data.materials[0] == mats['uniform']:
            if not ob.data.uv_layers:
                ob.data.uv_layers.new(name='UVMap')
            for d in ob.data.uv_layers.active.data:
                d.uv = (0.9995, 0.9995)
            ob.data.materials[0] = mu


def build():
    W.reset()
    mats = materials()
    body, hi, eye_objs = SB.load_base(hi_level=1)
    J.update(SB.mirror(SB.find_joints(body)))
    SB.compute_hand_frames(body, J)
    HANDLE.update(SB.grip([body, hi], J))
    hi.hide_render = True  # kept for the skin normal bake
    # Full skinned body (weights source for every garment), then the visible skin copy
    rig = skeleton()
    full = body.copy()
    full.data = body.data.copy()
    full.name = 'weights_src'
    bpy.context.scene.collection.objects.link(full)
    bind(full, rig)
    groups = {}
    extra = {}  # insignia the game shows per soldier (division patch, rank): group name -> [(object, tag)]
    for nation in NATIONS:
        g = SC.garments(full, J, nation)
        items = []
        mat_of = {'tunic': 'uniform', 'skirt': 'uniform', 'trousers': 'trousers' if nation == 'us' else 'uniform', 'boots': 'boots',
                  'shoes': 'boots', 'puttees': 'legwear', 'leggings': 'legwear', 'gaiters': 'legwear', 'anklets': 'legwear'}
        for name, ob in g.items():
            ob.data.materials.clear()
            ob.data.materials.append(mats[mat_of[name]])
            skin_like(ob, full, rig, arms='sleeves' if name == 'tunic' else 'none', skirt=name == 'skirt')
            items.append(ob)
        parts = uniform_details(nation, g, mats) + kit(nation, g, mats)
        texture_uniform(nation, g, parts, mats, full)
        if nation == 'de':  # breast eagle and collar tabs, after the bake so they cast no baked shadow
            parts += INS.uniform_insignia(g['tunic'], next(o for o, _ in parts if o.name == 'de_collar'), J)
        elif nation == 'de44':
            ins, ranks = INS.uniform_insignia_de44(g['tunic'], next(o for o, _ in parts if o.name == 'de44_collar'), J)
            parts += ins
            for k in ('gefr', 'ogefr', 'uffz'):
                extra['de44_rank_' + k] = ranks[k]
        elif nation == 'us':
            for k, v in INS.us_insignia(g['tunic'], J).items():
                extra['us_' + ('rank_' + k if k in ('pfc', 'ssgt') else k)] = v
        elif nation == 'usmc':
            pocket = next(o for o, _ in parts if o.name == 'usmc_pocket_b')
            parts += INS.usmc_ega(pocket, J)
            for k, v in INS.usmc_ranks(g['tunic'], J).items():
                extra['usmc_rank_' + k] = v
        elif nation == 'jp':
            for k, v in INS.jp_ranks(g['tunic'], J).items():
                extra['jp_rank_' + k] = v
        elif nation == 'dak':
            ins, ranks = INS.uniform_insignia_dak(g['tunic'], next(o for o, _ in parts if o.name == 'dak_collar'), J)
            parts += ins
            for k in ('gefr', 'ogefr', 'uffz'):
                extra['dak_rank_' + k] = ranks[k]
        elif nation == 'uk':
            for k, v in INS.uk_insignia(g['tunic'], J).items():
                extra['uk_' + ('rank_' + k if k in ('lcpl', 'cpl') else k)] = v
        for ob, bone in parts:
            if os.environ.get('SOLDIER_DEBUG'):
                vs = [v.co for v in ob.data.vertices]
                lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
                hi_ = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
                print('PART', ob.name, 'size', tuple(round(a, 3) for a in hi_ - lo), 'at', tuple(round(a, 3) for a in (lo + hi_) / 2))
            skin_like(ob, full, rig) if bone == 'skin' else attach(ob, bone)
            items.append(ob)
        groups[f'{nation}_kit'] = (items, g)
    for gname, objs in extra.items():
        for ob, tag in objs:
            skin_like(ob, full, rig, arms='sleeves' if tag == 'sleeve' else 'none')
    # Optional kit uses the German tunic as the reference surface (same shape for both nations); the Pacific
    # file uses its first variant's
    ref = groups['de_kit' if 'de' in NATIONS else f'{NATIONS[0]}_kit'][1]
    opt = optional_kit(mats, ref)
    us_ref = next((groups[k][1] for k in ('us_kit', 'usmc_kit') if k in groups), None)
    opt_us = us_pack(mats, us_ref) if us_ref else []
    opt_uk = SD.pack_uk(mats, groups['uk_kit'][1]) if 'uk_kit' in groups else []
    hel = helmets(mats, full)
    hel += INS.helmet_decals(hel, J['head'].y + 0.005)
    hel += [(o, 'head') for o in INS.m1_stripes(next(o for o, _ in hel if o.name == 'helmet_m1'), J['head'].y + 0.005)]
    # 1942: the Brodie Mk II, the sand M35 and the Tropenhelm (soldier_desert.py)
    hel42 = SD.helmets(mats, full)
    hel42 += SD.helmet_decals(hel42, J['head'].y + 0.005)
    # Visible skin: head, neck, hands; hair; eyes
    SC.trim_body(body, J)
    body.data.materials.clear()
    if os.environ.get('SOLDIER_NO_BAKE'):
        body.data.materials.append(mats['skin'])
    else:
        SC.trim_body(hi, J)
        hi.hide_render = False
        snimg, sdimg = SBK.bake_skin(body, hi, J, eye_objs)
        body.data.materials.append(SBK.textured_material('skin', 'skin', snimg, sdimg, rough=0.55, normal_strength=1.0))
    bpy.data.objects.remove(hi)
    for p in body.data.polygons:
        p.use_smooth = True
    hr = hair(full, mats)
    ey = eyes(eye_objs, mats)
    skin_like(body, full, rig, arms='all')
    skin_like(hr, full, rig)
    for e in ey:
        attach(e, 'head')
    # First-person arms: sleeves of the German tunic (the Pacific file: its first variant's) and the hands
    fp_src = [body.copy(), ref['tunic'].copy()]
    for o in fp_src:
        o.data = o.data.copy()
        bpy.context.scene.collection.objects.link(o)
    for o in fp_src:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        kill = [v for v in bm.verts if not (abs(v.co.x) > 0.2 and 0.6 < v.co.z < J['shoulder.L'].z + 0.02)]
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
        bm.to_mesh(o.data)
        bm.free()
    meshes = [join_group('body', [body, hr] + ey, rig)]
    face_shapes(meshes[0])
    for gname, (items, g) in groups.items():
        meshes.append(join_group(gname, items, rig))
    for ob, bone in opt:
        skin_like(ob, full, rig)
    bb_parts = [o for o, _ in opt if o.name.startswith('breadbag')]
    pk_parts = [o for o, _ in opt if o.name.startswith('pack')]
    meshes.append(join_group('breadbag', bb_parts, rig))
    meshes.append(join_group('pack', pk_parts, rig))
    for ob, bone in opt_us:
        skin_like(ob, full, rig)
    if opt_us:
        meshes.append(join_group('pack_us', [o for o, _ in opt_us], rig))
    if opt_uk:
        for ob, bone in opt_uk:
            skin_like(ob, full, rig)
        meshes.append(join_group('pack_uk', [o for o, _ in opt_uk], rig))
    for gname, objs in extra.items():
        meshes.append(join_group(gname, [o for o, _ in objs], rig))
    for ob, bone in hel:
        attach(ob, bone)
    europe = 'de' in NATIONS
    if europe:
        cp = caps(mats)
        cp += INS.cap_badges(cp, J['head'].y + 0.005, 1.672, 1.69)
        for ob, bone in cp:
            attach(ob, bone)
        c_de = [o for o, _ in cp if o.name.startswith('cap_de')]
        c_pl = [o for o, _ in cp if o.name.startswith('cap_pl')]
        meshes.append(join_group('cap_de', c_de, rig))
        meshes.append(join_group('cap_pl', c_pl, rig))
    h_m35 = [o for o, _ in hel if o.name.startswith('helmet_m35')]
    solo = ('helmet_m42_net', 'helmet_m1_net', 'helmet_m1_off', 'helmet_m1_nco', 'helmet_m1_cover', 'helmet_t90_net')
    h44 = {n: [o for o, _ in hel if o.name == n] for n in solo}
    h44['helmet_m42'] = [o for o, _ in hel if o.name.startswith('helmet_m42') and o.name not in solo]
    h44['helmet_m1'] = [o for o, _ in hel if o.name.startswith('helmet_m1') and o.name not in solo]
    h44['helmet_t90'] = [o for o, _ in hel if o.name.startswith('helmet_t90') and o.name not in solo]
    h_wz = [o for o, _ in hel if o.name.startswith('helmet_wz31')]
    # each file carries only its own variants' helmets: Europe (M35, wz. 31, M42, M1 with net and the 29th's
    # stripes), the Pacific (M1 with net or the Marines' camouflage cover, the Japanese Type 90 with its net)
    keep = (('helmet_m42_net', 'helmet_m1_net', 'helmet_m1_off', 'helmet_m1_nco', 'helmet_m42', 'helmet_m1') if europe
            else ('helmet_m1', 'helmet_m1_net', 'helmet_m1_cover', 'helmet_t90', 'helmet_t90_net'))
    if europe:
        meshes.append(join_group('helmet_m35', h_m35, rig))
        meshes.append(join_group('helmet_wz31', h_wz, rig))
    # 1944: M42 (Germany) and M1 (US); the nets and the 29th Division's helmet stripes are separate meshes
    for gname, objs in h44.items():
        if gname in keep:
            meshes.append(join_group(gname, objs, rig))
    if europe:
        for ob, bone in hel42:
            attach(ob, bone)
        for gname, objs in SD.helmet_groups(hel42).items():
            meshes.append(join_group(gname, objs, rig))
    meshes.append(join_group('fp_arms', fp_src, rig))
    bpy.data.objects.remove(full)
    # Levels of detail: body + uniform + kit of each nation merged and decimated (helmets, pack and bread bag
    # stay separate so the game can still switch them per soldier).
    byname = {m.name: m for m in meshes}
    for nat in NATIONS:
        # the 1944 variants within the budget (6.6k / 1.9k triangles beyond the helmets); 1939 ones as before
        for level, ratio in (((1, 0.28), (2, 0.07)) if nat in ('de', 'pl') else ((1, 0.2), (2, 0.06))):
            cps = []
            for src in (byname['body'], byname[f'{nat}_kit']):
                c = src.copy()
                c.data = src.data.copy()
                bpy.context.scene.collection.objects.link(c)
                if c.data.shape_keys:  # distant copies: no face shapes (and decimation needs none)
                    c.shape_key_clear()
                cps.append(c)
            lod = join_group(f'lod{level}_{nat}', cps, rig)
            # insignia are too small to see at these distances: drop them before decimating
            ins = {i for i, m in enumerate(lod.data.materials) if m and m.name.startswith('insignia')}
            if ins:
                bm = bmesh.new()
                bm.from_mesh(lod.data)
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in ins], context='FACES')
                bm.to_mesh(lod.data)
                bm.free()
            dec = lod.modifiers.new('dec', 'DECIMATE')
            dec.ratio = ratio
            W.select_only(lod)
            bpy.ops.object.modifier_move_to_index(modifier='dec', index=0)
            bpy.ops.object.modifier_apply(modifier='dec')
            if not os.environ.get('SOLDIER_NO_BAKE'):
                SBK.bake_lod_atlas(lod, nat, size=512 if level == 1 else 256)
            meshes.append(lod)
    animations(rig)
    for s in 'LR':
        d, n, w, c = SB.HAND_FRAMES[s]
        kn, hc = HANDLE[s]
        wr = J[f'wrist.{s}']
        print('HAND', s, 'd', tuple(round(a, 4) for a in d), 'n', tuple(round(a, 4) for a in n),
              'handleD', round((hc - wr).dot(d), 4), 'handleN', round((hc - wr).dot(n), 4))
    print('JOINTS', {k: tuple(round(a, 3) for a in v) for k, v in J.items() if k in ('wrist.L', 'palm.L', 'shoulder.L', 'head', 'crown', 'neck')})
    return rig, meshes


def export(path, rig, meshes, animations):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in [rig] + meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(os.path.dirname(path), exist_ok=True)
    anim = {'export_animation_mode': 'NLA_TRACKS'} if animations else {'export_animations': False}
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                              export_skins=True, export_image_format='JPEG', export_jpeg_quality=90, **anim)
    print('EXPORTED', os.path.basename(path), [(m.name, len(m.data.polygons), len(m.data.materials)) for m in meshes])


def main():
    rig, meshes = build()
    desert = [m for m in meshes if DESERT_PART.match(m.name)]
    export(OUT, rig, [m for m in meshes if m not in desert], True)
    # El Alamein's variants in their own file (kit only, the main file's skeleton): see the header
    if desert:
        export(DESERT_OUT, rig, desert, False)


if __name__ == '__main__':
    main()
