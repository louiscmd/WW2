"""Builds the Red Army soldier of autumn 1942 (Stalingrad) and exports public/models/soldier_su.glb.

Run: blender -b --factory-startup --python tools/blender/soldier_su.py

The same body, skeleton and joints as tools/blender/soldier.py (it imports that script and runs the same
steps to the same rest pose), so the game (src/world/models.ts) binds these meshes to the skeleton of
public/models/soldier.glb by bone name: a variant in its own file, built without rebuilding the other nations.

- Gymnastyorka (M1935 pattern, as worn in 1942: no shoulder boards until January 1943): a pullover field shirt
  worn outside the breeches and belted, the low stand collar with the raspberry infantry collar tabs (petlitsy)
  edged in black, a short buttoned placket (three buttons), two breast pockets with buttoned flaps, no hip
  pockets. Sharovary breeches cut full over the thighs, tucked into black kirza boots.
- Kit (su_kit): brown leather belt with the open frame buckle, two leather M1937 cartridge pouches for the
  Mosin's chargers either side of the buckle, the canvas grenade pouch on the left hip, the canteen in its
  canvas cover on the right behind, the MPL-50 entrenching spade in its cover on the left behind.
- pack_su: the veshchmeshok ("sidor") duffel on the back with its shoulder rope, and the skatka, the greatcoat
  rolled into a horseshoe over the left shoulder to the right hip.
- helmet_ssh40: the SSh-40 steel helmet, a round dome with a short, slightly flared skirt and no visor, the
  canvas chin strap; cap_su: the pilotka side cap with the red enamel star.
- lod1_su, lod2_su: the body and su_kit merged and decimated, baked into one atlas each with the standard colours.
Material names are the ones the game tints (uniform, legwear, boots, helmet, leather, canvas, metal_paint, skin);
patch_su, star and greatcoat keep their colours.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import soldier as S  # noqa: E402
import soldier_bake as SBK  # noqa: E402
import soldier_body as SB  # noqa: E402
import soldier_clothes as SC  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.environ.get('SOLDIER_SU_OUT') or os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'soldier_su.glb')
J = S.J
NAT = 'su'

# The distant versions' standard colours (kept in step with VARIANT_COLOURS.su in src/entities/riggedSoldier.ts and
# the first uniform of src/sim/uniforms.ts).
SBK.LOD_TINT[NAT] = {'uniform': 0x7a7350, 'skin': 0xd9a585, 'legwear': 0x1a1612, 'boots': 0x1a1612, 'helmet': 0x4b5236,
                     'leather': 0x4a301c, 'canvas': 0x6f6a4c, 'metal_paint': 0x4b5236}

# The Soviet breeches and boots are cut like the German trousers and marching boots (soldier_clothes.py builds
# the 'de' set: trousers tucked into tall boots); the breeches' fullness is added below.
_stop = SC.trouser_stop
SC.trouser_stop = lambda J_, nation: _stop(J_, 'de' if nation == NAT else nation)
_bake = SBK.bake_nation


def _bake_su(lows, kinds, occluders, J_, nation, size=2048, dsize=1024):
    # the fold field's boot top follows the German set; a half-size normal map as the 1944 variants
    if nation == NAT:
        return _bake(lows, kinds, occluders, J_, 'de', size=1024, dsize=dsize)
    return _bake(lows, kinds, occluders, J_, nation, size=size, dsize=dsize)


SBK.bake_nation = _bake_su


def materials():
    m = S.materials()
    pm = W.plain_material
    m['patch_su'] = pm('patch_su', (0.36, 0.03, 0.09), rough=0.9)       # raspberry (malinovy) infantry tabs
    m['patch_edge'] = pm('patch_edge', (0.012, 0.012, 0.012), rough=0.9)  # their black piping
    m['star'] = pm('star', (0.55, 0.02, 0.02), rough=0.3, metal=0.2)       # red enamel star
    m['greatcoat'] = pm('greatcoat', (0.16, 0.13, 0.09), rough=1.0)        # grey-brown shinel wool
    m['rope'] = pm('rope', (0.30, 0.26, 0.18), rough=1.0)
    return m


def breeches(trousers):
    """Sharovary: full over the thighs (the cloth stands off the thigh by up to 4 cm at mid-thigh, on the
    outside most), close at the knee where they go into the boots."""
    for v in trousers.data.vertices:
        p = v.co
        part, t, sd = SC.classify(p, J)
        if part != 'thigh':
            continue
        s = 'L' if p.x > 0 else 'R'
        hip, knee = J[f'hip.{s}'], J[f'knee.{s}']
        ax = (knee - hip).normalized()
        u = max(0.0, min(1.0, (p - hip).dot(ax) / (knee - hip).length))
        rad = (p - hip) - ax * (p - hip).dot(ax)
        if rad.length < 1e-4:
            continue
        rn = rad.normalized()
        outside = 0.55 + 0.45 * max(0.0, rn.x * (1 if s == 'L' else -1))
        bulge = 0.040 * math.sin(math.pi * min(1.0, u / 0.85)) ** 1.3 * outside
        v.co = p + rn * bulge


def uniform_details(g, mats):
    pre = 'su_'
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    bv = S.bvh_of([tunic, skirt])
    cz = J['chest'].z
    btn = mats['metal_paint']
    col, _top = S.collar_from(tunic, 0.038, 0.12, pre + 'collar')  # the low stand collar
    W.assign(col, mats['uniform'])
    parts.append((col, 'skin'))
    neck_z = J['neck'].z - 0.03
    # collar tabs: raspberry rhombus-ended patches edged in black, on the collar fronts
    bvc = S.bvh_of([col])
    for x in (-1, 1):
        edge = S.rounded_box(pre + f'petlitsa_edge{x}', (0.034, 0.0022, 0.026), (x * 0.040, J['neck'].y - 0.08, neck_z + 0.020), bevel=0.001, subsurf=0)
        S.seat_rigid(edge, bvc, 0.0004)
        W.assign(edge, mats['patch_edge'])
        parts.append((edge, 'skin'))
        tab = S.rounded_box(pre + f'petlitsa{x}', (0.030, 0.0022, 0.022), (x * 0.040, J['neck'].y - 0.08, neck_z + 0.020), bevel=0.001, subsurf=0)
        S.seat_rigid(tab, bvc, 0.0012)
        W.assign(tab, mats['patch_su'])
        parts.append((tab, 'skin'))
    # the short placket down from the collar to mid-chest, three buttons
    top_z, bot_z = neck_z - 0.012, cz + 0.06
    plk = S.patch(pre + 'placket', bv, 0.0, (top_z + bot_z) / 2, 0.034, top_z - bot_z + 0.02, 0.0012, nx=2, nz=8, thick=0.0022)
    W.assign(plk, mats['uniform'])
    parts.append((plk, 'skin'))
    for i in range(3):
        z = top_z - 0.012 - (top_z - 0.012 - bot_z - 0.01) * i / 2
        b = S.surface_button(pre + f'button{i}', bv, 0.0, z, 0.004, btn, r=0.0070)
        if b:
            parts.append((b, 'skin'))
    # breast pockets with buttoned flaps (no pleat), no hip pockets
    for x in (-1, 1):
        bp = S.patch(pre + f'pocket_b{x}', bv, x * 0.088, cz + 0.06, 0.110, 0.120, 0.0012, nx=5, nz=6, thick=0.003)
        fl = S.patch(pre + f'flap_b{x}', bv, x * 0.088, cz + 0.116, 0.118, 0.044, 0.005, nx=6, nz=2, point=0.006, thick=0.004)
        for o in (bp, fl):
            W.assign(o, mats['uniform'])
            parts.append((o, 'skin'))
        b = S.surface_button(pre + f'pbutton{x}', bv, x * 0.088, cz + 0.104, 0.009, btn, r=0.0065)
        if b:
            parts.append((b, 'skin'))
    return parts


def kit(g, mats):
    """Belt and everything on it, against the gymnastyorka (as soldier.kit: nothing floats)."""
    pre = 'su_'
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    cy = J['pelvis'].y
    belt_z = J['waist'].z - 0.005
    bvb = S.bvh_of([tunic, skirt])
    bh = 0.021
    top = S.ring_outline([tunic, skirt], belt_z + bh, 0.003, cy, segs=48)
    bot = S.ring_outline([tunic, skirt], belt_z - bh, 0.003, cy, segs=48)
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
    W.assign(belt, mats['leather'])
    parts.append((belt, 'skin'))
    trunk = S.trunk_of(tunic)
    bv_belt = S.bvh_of([belt, skirt, trunk])
    front = min(top, key=lambda p: p.y)
    # the open frame buckle with its prong
    for k, (w_, h_) in enumerate(((0.048, 0.006), (0.006, 0.046))):
        for s in (-1, 1):
            off = (0, s * 0.020) if k == 0 else (s * 0.021, 0)
            bar = S.rounded_box(pre + f'buckle{k}{s}', (w_, 0.005, h_), (off[0], front.y - 0.008, belt_z + off[1]), bevel=0.0015, subsurf=0)
            S.seat_rigid(bar, S.bvh_of([belt]), 0.0006)
            W.assign(bar, mats['metal_paint'])
            parts.append((bar, 'skin'))

    def belt_point(x, back=False):
        cands = [p for p in top if (p.y - cy) * (1 if back else -1) > 0]
        return min(cands, key=lambda p: abs(p.x - x))

    def hang(ob, x, back=False, drop=0.0, surf=None):
        p = belt_point(x, back)
        W.select_only(ob)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        zmax = max(v.co.z for v in ob.data.vertices)
        c = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
        shift = Vector((p.x - c.x, p.y - c.y + (0.03 if back else -0.03), p.z + 0.012 - drop - zmax))
        for v in ob.data.vertices:
            v.co += shift
        S.seat_rigid(ob, surf or bv_belt, 0.001)
        return ob

    def loop_over_belt(name, x, width, back=False, mat='leather'):
        p = belt_point(x, back)
        nn = bvb.find_nearest(p)[1]
        ctrl = [p + Vector((0, 0, -0.035)) + nn * 0.012, p + Vector((0, 0, 0.026)) + nn * 0.008, p + Vector((0, 0, 0.03)) - nn * 0.002]
        pts, nrms = S.surface_path(S.bvh_of([belt]), ctrl, n=4, iters=2)
        st = S.strap_along(name, pts, nrms, width, 0.003, 0.0015)
        W.assign(st, mats[mat])
        return st

    # M1937 cartridge pouches: two leather boxes with lids either side of the buckle (two chargers each side)
    for x in (-1, 1):
        body_ = S.rounded_box(pre + f'pouchb{x}', (0.078, 0.034, 0.070), (0, 0, 0), bevel=0.008)
        lid = S.rounded_box(pre + f'pouchl{x}', (0.082, 0.038, 0.020), (0, -0.002, 0.030), bevel=0.005)
        strap = S.rounded_box(pre + f'pouchs{x}', (0.014, 0.040, 0.040), (0, -0.004, 0.012), bevel=0.003, subsurf=0)
        pouch = W.join(pre + f'pouch{x}', [body_, lid, strap])
        hang(pouch, x * 0.098)
        W.assign(pouch, mats['leather'])
        parts.append((pouch, 'skin'))
        parts.append((loop_over_belt(pre + f'ploop{x}', x * 0.098, 0.022), 'skin'))
    # canvas grenade pouch on the left hip (two grenades)
    gp = S.rounded_box(pre + 'grenadepouch', (0.050, 0.090, 0.120), (0, 0, 0), bevel=0.014)
    hang(gp, 0.185, drop=0.01)
    W.assign(gp, mats['canvas'])
    parts.append((gp, 'skin'))
    parts.append((loop_over_belt(pre + 'gloop', 0.185, 0.024, mat='canvas'), 'skin'))
    # canteen in its canvas cover on the right behind
    can = W.sphere(pre + 'canteen', 0.07, (0, 0, 0), segs=16)
    can.scale = (0.45, 0.85, 1.15)
    hang(can, -0.15, back=True, drop=0.02)
    W.assign(can, mats['canvas'])
    parts.append((can, 'skin'))
    parts.append((loop_over_belt(pre + 'cloop', -0.15, 0.022, back=True, mat='canvas'), 'skin'))
    # MPL-50 spade in its cover on the left behind
    sp = S.rounded_box(pre + 'spade', (0.030, 0.150, 0.200), (0, 0, 0), bevel=0.012)
    hang(sp, 0.14, back=True, drop=0.02)
    W.assign(sp, mats['canvas'])
    parts.append((sp, 'skin'))
    parts.append((loop_over_belt(pre + 'sploop', 0.14, 0.022, back=True, mat='canvas'), 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


def tube_along(name, pts, radius, closed=False):
    """A round tube through points (a bevelled curve made into a mesh)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (q.x, q.y, q.z, 1.0)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    W.select_only(ob)
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.view_layer.objects.active
    W.shade_smooth(ob, 60)
    return ob


def pack(g, mats):
    """Veshchmeshok on the back with its rope, and the skatka greatcoat roll over the left shoulder."""
    parts = []
    tunic = g['tunic']
    trunk = S.trunk_of(tunic)
    bvt = S.bvh_of([trunk])
    # the sack: a soft rounded bag, wider at the bottom, tied at the neck
    sack = S.rounded_box('pack_su_sack', (0.30, 0.14, 0.30), (0, J['chest'].y + 0.21, J['chest'].z - 0.02), bevel=0.06, subsurf=2)
    for v in sack.data.vertices:
        k = (J['chest'].z + 0.13 - v.co.z) / 0.30
        v.co.x *= 0.8 + 0.3 * max(0.0, min(1.0, k))
    S.seat_rigid(sack, bvt, 0.002)
    W.assign(sack, mats['canvas'])
    parts.append(sack)
    topz = max(v.co.z for v in sack.data.vertices)
    neck = W.cyl('pack_su_neck', 0.030, 0.05, (0, J['chest'].y + 0.17, topz + 0.01), axis='Z', segs=12)
    W.assign(neck, mats['canvas'])
    parts.append(neck)
    # the rope from the neck over each shoulder to the bottom corners
    bv = S.bvh_of([tunic, sack])
    for s, x in (('L', 1), ('R', -1)):
        sh = bv.ray_cast(Vector((x * 0.10, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
        f1 = S.on_surface(bv, x * 0.11, J['chest'].z + 0.03, True)[0]
        f2 = S.on_surface(bv, x * 0.16, J['chest'].z - 0.10, True)[0]
        if sh is None or f1 is None or f2 is None:
            continue
        pts = [Vector((0, J['chest'].y + 0.17, topz)), sh + Vector((0, 0, 0.008)), f1 + Vector((0, -0.008, 0)), f2 + Vector((0, -0.008, 0))]
        parts.append(tube_along(f'pack_su_rope{s}', [p for p in S.catmull(pts, 6)], 0.007))
        W.assign(parts[-1], mats['rope'])
    # skatka: the rolled greatcoat, a horseshoe from the left shoulder across the chest and back to the right hip
    bvr = S.bvh_of([tunic, g['skirt']])
    ctrl = []
    for x, z, front in ((0.12, J['uchest'].z + 0.09, True), (0.05, J['chest'].z + 0.02, True), (-0.08, J['waist'].z + 0.06, True), (-0.19, J['waist'].z - 0.02, True)):
        hit = S.on_surface(bvr, x, z, front)[0]
        if hit is not None:
            ctrl.append(hit)
    back = []
    for x, z in ((-0.19, J['waist'].z - 0.02), (-0.08, J['waist'].z + 0.07), (0.05, J['chest'].z + 0.04), (0.12, J['uchest'].z + 0.09)):
        hit = S.on_surface(bvr, x, z, False)[0]
        if hit is not None:
            back.append(hit)
    top_sh = bvr.ray_cast(Vector((0.12, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
    side = S.on_surface(bvr, -0.21, J['waist'].z - 0.03, True)[0]
    loop = ctrl + back[1:]
    if top_sh is not None:
        loop = [top_sh] + loop + [top_sh]
    r = 0.038
    cpts = []
    pts = S.catmull(loop, 6)
    cen = Vector((0, J['chest'].y, 0))
    for p in pts:
        nrm = bvr.find_nearest(p)[1]
        cpts.append(p + nrm * (r + 0.004))
    roll = tube_along('pack_su_skatka', cpts, r, closed=False)
    W.assign(roll, mats['greatcoat'])
    parts.append(roll)
    if side is not None:  # the ends tied together on the right hip
        tie = S.rounded_box('pack_su_tie', (0.03, 0.07, 0.05), tuple(side + Vector((-0.03, 0, 0))), bevel=0.01)
        W.assign(tie, mats['rope'])
        parts.append(tie)
    bpy.data.objects.remove(trunk)
    _ = cen
    return parts


def ssh40(mats, skin):
    """SSh-40: a deep round dome, the skirt short and flared a little all round, no visor (rim 1.684 at the
    front, 1.652 over the ears, 1.640 behind), the canvas chin strap."""
    parts = []
    hy = J['head'].y + 0.005
    fr = (lambda a: max(0.0, math.cos(a)) ** 1.6)
    bk = (lambda a: max(0.0, -math.cos(a)) ** 1.6)
    rim = lambda a: 1.652 + (1.684 - 1.652) * fr(a) + (1.640 - 1.652) * bk(a)
    shell = S.helmet_shell('helmet_ssh40', Vector((0, hy + 0.002, 1.702)), 0.110, 0.128, 0.094, rim, flare=1.8, visor=0.0, thick=0.0032)
    W.assign(shell, mats['helmet'])
    parts.append((shell, 'head'))
    # the rolled-out edge: a thin band round the rim
    lip = S.helmet_shell('helmet_ssh40_lip', Vector((0, hy + 0.002, 1.702)), 0.110, 0.128, 0.094, lambda a: rim(a) - 0.002, flare=1.8, visor=0.0,
                         segs=36, dome_rows=11, skirt_rows=5, thick=0.0)
    bm = bmesh.new()
    bm.from_mesh(lip.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if min(v.co.z for v in f.verts) > rim(math.atan2(f.calc_center_median().x, -(f.calc_center_median().y - hy))) + 0.003], context='FACES')
    bm.to_mesh(lip.data)
    bm.free()
    sol = lip.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.004
    sol.offset = 0
    W.apply_mods(lip)
    W.assign(lip, mats['helmet'])
    parts.append((lip, 'head'))
    for x in (-1, 1):  # the three rivets of the liner (two at the sides shown)
        rv = W.cyl(f'helmet_ssh40_rivet{x}', 0.005, 0.004, (x * 0.112, hy, 1.690), axis='X', segs=10, bevel=0.0012)
        W.assign(rv, mats['helmet'])
        parts.append((rv, 'head'))
    st = S.chin_strap('helmet_ssh40_strap', skin, (Vector((0.100, hy - 0.01, 1.654)), Vector((-0.100, hy - 0.01, 1.654))), width=0.016)
    W.assign(st, mats['canvas'])
    parts.append((st, 'head'))
    return parts


def star(name, centre, normal, r=0.011, depth=0.0025):
    """A five-pointed star (enamel badge) facing along `normal`."""
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * 0.40
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    bm = bmesh.new()
    f = [bm.verts.new((x, y, 0)) for x, y in pts]
    b = [bm.verts.new((x, y, depth)) for x, y in pts]
    bm.faces.new(f)
    bm.faces.new(list(reversed(b)))
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((f[i], f[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.matrix_world = Matrix.Translation(centre) @ normal.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def pilotka(mats):
    """Pilotka (M1935 side cap): a low boat-shaped cap, the flap turned up all round and dipping at the front and
    back, the red star on the front of the crown."""
    parts = []
    hy = J['head'].y + 0.005
    band_z = 1.668
    cap = S.helmet_shell('cap_su', Vector((0, hy, band_z + 0.030)), 0.090, 0.116, 0.110,
                         lambda a: band_z - 0.006 * abs(math.cos(a)), flare=0.0, segs=32, dome_rows=10, skirt_rows=3, thick=0.003)
    top = J['crown'].z + 0.004
    for v in cap.data.vertices:
        if v.co.z > top:
            k = min(1.0, (v.co.z - top) / (band_z + 0.14 - top))
            v.co.x *= 1.0 - 0.85 * k
    for v in cap.data.vertices:
        v.co.z = min(v.co.z, J['crown'].z + 0.035)
    flap = S.helmet_shell('cap_su_flap', Vector((0, hy, band_z + 0.004)), 0.0935, 0.1195, 0.001,
                          lambda a: band_z - 0.006, flare=0.0, segs=32, dome_rows=1, skirt_rows=2, thick=0.003)
    bm = bmesh.new()
    bm.from_mesh(flap.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > band_z + 0.0035], context='FACES')
    for v in bm.verts:
        a = math.atan2(v.co.x, -(v.co.y - hy))
        # the pilotka's flap is lowest at the front and back (the cap's "boat" ends), highest at the sides
        v.co.z += (0.030 - 0.020 * abs(math.cos(a)) ** 2) * (1 if v.co.z > band_z - 0.003 else 0.5)
    bm.to_mesh(flap.data)
    bm.free()
    for o in (cap, flap):
        W.assign(o, mats['uniform'])
        parts.append((o, 'head'))
    # the star on the front of the crown, above the flap
    bv = S.bvh_of([cap])
    o = Vector((0, hy - 0.3, band_z + 0.038))
    hit, nn, _, _ = bv.ray_cast(o, Vector((0, 1, 0)))
    if hit is not None:
        st = star('cap_su_star', hit + nn * 0.0015, nn)
        W.assign(st, mats['star'])
        parts.append((st, 'head'))
    return parts


def build():
    W.reset()
    mats = materials()
    body, hi, eye_objs = SB.load_base(hi_level=1)
    J.update(SB.mirror(SB.find_joints(body)))
    SB.compute_hand_frames(body, J)
    S.HANDLE.update(SB.grip([body, hi], J))
    bpy.data.objects.remove(hi)
    rig = S.skeleton()
    full = body.copy()
    full.data = body.data.copy()
    full.name = 'weights_src'
    bpy.context.scene.collection.objects.link(full)
    S.bind(full, rig)
    # --- uniform ---
    g = SC.garments(full, J, 'de')
    g = {k: v for k, v in g.items()}
    for k, ob in g.items():
        ob.name = ob.data.name = ob.name.replace('de_', 'su_', 1)
    breeches(g['trousers'])
    items = []
    mat_of = {'tunic': 'uniform', 'skirt': 'uniform', 'trousers': 'uniform', 'boots': 'boots'}
    for name, ob in g.items():
        ob.data.materials.clear()
        ob.data.materials.append(mats[mat_of[name]])
        S.skin_like(ob, full, rig, arms='sleeves' if name == 'tunic' else 'none', skirt=name == 'skirt')
        items.append(ob)
    parts = uniform_details(g, mats) + kit(g, mats)
    S.texture_uniform(NAT, g, parts, mats, full)
    for ob, bone in parts:
        S.skin_like(ob, full, rig) if bone == 'skin' else S.attach(ob, bone)
        items.append(ob)
    pk = pack(g, mats)
    for ob in pk:
        S.skin_like(ob, full, rig)
    hel = ssh40(mats, full)
    for ob, bone in hel:
        S.attach(ob, bone)
    cp = pilotka(mats)
    for ob, bone in cp:
        S.attach(ob, bone)
    # --- the visible skin, hair and eyes, for the distant versions only (the game shows soldier.glb's body) ---
    SC.trim_body(body, J)
    body.data.materials.clear()
    body.data.materials.append(mats['skin'])
    for p in body.data.polygons:
        p.use_smooth = True
    hr = S.hair(full, mats)
    ey = S.eyes(eye_objs, mats)
    S.skin_like(body, full, rig, arms='all')
    S.skin_like(hr, full, rig)
    for e in ey:
        S.attach(e, 'head')
    meshes = []
    kitm = S.join_group('su_kit', items, rig)
    meshes.append(kitm)
    meshes.append(S.join_group('pack_su', pk, rig))
    meshes.append(S.join_group('helmet_ssh40', [o for o, _ in hel], rig))
    meshes.append(S.join_group('cap_su', [o for o, _ in cp], rig))
    bodym = S.join_group('body_su_tmp', [body, hr] + ey, rig)
    bpy.data.objects.remove(full)
    for level, ratio in ((1, 0.2), (2, 0.06)):
        cps = []
        for src in (bodym, kitm):
            c = src.copy()
            c.data = src.data.copy()
            bpy.context.scene.collection.objects.link(c)
            if c.data.shape_keys:
                c.shape_key_clear()
            cps.append(c)
        lod = S.join_group(f'lod{level}_su', cps, rig)
        dec = lod.modifiers.new('dec', 'DECIMATE')
        dec.ratio = ratio
        W.select_only(lod)
        bpy.ops.object.modifier_move_to_index(modifier='dec', index=0)
        bpy.ops.object.modifier_apply(modifier='dec')
        if not os.environ.get('SOLDIER_NO_BAKE'):
            SBK.bake_lod_atlas(lod, NAT, size=512 if level == 1 else 256)
        meshes.append(lod)
    bpy.data.objects.remove(bodym)
    return rig, meshes


def main():
    rig, meshes = build()
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in [rig] + meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False,
                              export_yup=True, export_apply=False, export_skins=True,
                              export_image_format='JPEG', export_jpeg_quality=88)
    print('EXPORTED soldier_su', [(m.name, len(m.data.polygons), len(m.data.materials)) for m in meshes])


if __name__ == '__main__':
    main()
