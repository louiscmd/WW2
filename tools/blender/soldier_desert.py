"""El Alamein, October 1942: the British Eighth Army soldier ('uk') and the Afrikakorps headgear ('dak'), built by
tools/blender/soldier.py with its helpers (this module reads them from the running script, `S` below).

British infantryman, the night of 23 October 1942 (Operation Lightfoot):
- Battledress blouse, 1937 pattern (closed collar with its hook, concealed fly, two box-pleated breast pockets with
  buttoned straight flaps, shoulder straps, the waistband buckled on the right hip; no skirt pockets) and battledress
  trousers with the big map pocket on the left thigh and the field-dressing pocket at the right hip; 37 pattern web
  anklets over ammunition boots (soldier_clothes.py).
- 37 pattern web equipment scrubbed pale: the wide web belt with its brass buckle plate, the two basic pouches high
  on the chest (Bren magazines or rifle chargers and grenades), the braces from the pouch tops over the shoulders and
  straight down the back to the belt, the water bottle in its carrier on the right hip, the SMLE's bayonet in its
  frog on the left hip, the entrenching tool carrier at the back of the belt; the small pack (haversack) on the
  back on its L-straps ('pack_uk', shown or hidden per soldier).
- Helmet, Steel, Mk II (the Brodie): a shallow pressed bowl with a wide flat brim and a rolled rim, the web chin
  strap under the chin; an optional net ('helmet_brodie_net').

Afrikakorps:
- 'helmet_dak': the M35 painted sand, only the eagle decal left on the side.
- 'helmet_dak_net': a net over it.
- 'helmet_tropen': the tropical sun helmet (Tropenhelm), cork under olive cloth, with the wide brim longer at the
  back, the ventilation button on top, the national shield and the eagle on the sides and the brown leather strap.
  (The tropical tunic, its open collar and the lace-up tropical boots are in soldier.py / soldier_clothes.py.)
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

import wlib as W


def S():
    """The running soldier.py (its helpers and the joints J)."""
    return sys.modules['__main__']


# ------------------------------------------------------------------------------------------------
# Battledress details
# ------------------------------------------------------------------------------------------------
def uniform_details_uk(g, mats):
    s = S()
    J = s.J
    pre = 'uk_'
    parts = []
    tunic, skirt, trousers = g['tunic'], g['skirt'], g['trousers']
    bv = s.bvh_of([tunic, skirt])
    cz = J['chest'].z
    btn = mats['metal_paint']
    # closed collar, standing a little higher than the German one
    col, _ = s.collar_from(tunic, 0.046, 0.12, pre + 'collar')
    W.assign(col, mats['uniform'])
    parts.append((col, 'skin'))
    # the fly: a plain placket, the buttons hidden under it
    neck_z = J['neck'].z - 0.03
    top_z, bot_z = neck_z - 0.015, J['waist'].z - 0.04
    plk = s.patch(pre + 'placket', bv, 0.004, (top_z + bot_z) / 2, 0.040, top_z - bot_z + 0.02, 0.0012, nx=2, nz=12, thick=0.003)
    W.assign(plk, mats['uniform'])
    parts.append((plk, 'skin'))
    # box-pleated breast pockets with straight buttoned flaps
    for x in (-1, 1):
        bp = s.patch(pre + f'pocket_b{x}', bv, x * 0.085, cz + 0.07, 0.112, 0.125, 0.0012, nx=5, nz=6, thick=0.006)
        pl = s.patch(pre + f'pleat_b{x}', bv, x * 0.085, cz + 0.065, 0.028, 0.115, 0.0072, nx=2, nz=6, thick=0.0015)
        fl = s.patch(pre + f'flap_b{x}', bv, x * 0.085, cz + 0.128, 0.122, 0.045, 0.0085, nx=6, nz=2, thick=0.004)
        for o in (bp, pl, fl):
            W.assign(o, mats['uniform'])
            parts.append((o, 'skin'))
        b = s.surface_button(pre + f'pbutton{x}', bv, x * 0.085, cz + 0.118, 0.0135, btn, r=0.0075)
        if b:
            parts.append((b, 'skin'))
    # waistband (the skirt of the blouse is just the band) with its buckle tab on the right hip
    sk = s.bvh_of([skirt])
    tab = s.patch(pre + 'waist_tab', sk, -0.105, J['waist'].z - 0.035, 0.07, 0.03, 0.002, nx=4, nz=2, thick=0.003)
    W.assign(tab, mats['uniform'])
    parts.append((tab, 'skin'))
    bk = s.rounded_box(pre + 'waist_buckle', (0.022, 0.006, 0.026), (-0.135, J['waist'].y - 0.12, J['waist'].z - 0.035), bevel=0.002, subsurf=0)
    s.seat_rigid(bk, sk, 0.002)
    W.assign(bk, btn)
    parts.append((bk, 'skin'))
    # trousers: the large map pocket on the left thigh, the field-dressing pocket at the right hip
    bvt = s.bvh_of([trousers])
    kz = J['knee.L'].z
    mp = s.patch(pre + 'map_pocket', bvt, 0.105, kz + 0.17, 0.12, 0.17, 0.0012, nx=5, nz=6, thick=0.005)
    mf = s.patch(pre + 'map_flap', bvt, 0.105, kz + 0.245, 0.126, 0.04, 0.0065, nx=5, nz=2, thick=0.004)
    fd = s.patch(pre + 'fd_pocket', bvt, -0.11, J['hip.L'].z - 0.02, 0.085, 0.10, 0.0012, nx=4, nz=4, thick=0.004)
    for o in (mp, mf, fd):
        W.assign(o, mats['uniform'])
        parts.append((o, 'skin'))
    b = s.surface_button(pre + 'mbutton', bvt, 0.105, kz + 0.236, 0.0110, btn, r=0.0068)
    if b:
        parts.append((b, 'skin'))
    # shoulder straps
    bvs = s.bvh_of([tunic])
    for side, x in (('L', 1), ('R', -1)):
        sh = J[f'shoulder.{side}']
        a = bvs.ray_cast(Vector((x * 0.075, J['neck'].y + 0.005, 2.0)), Vector((0, 0, -1)))[0]
        b2 = bvs.ray_cast(Vector((x * (abs(sh.x) + 0.02), sh.y, 2.0)), Vector((0, 0, -1)))[0]
        if a is None or b2 is None:
            continue
        pts, nrms = s.surface_path(bvs, [a, a.lerp(b2, 0.5), b2], n=6)
        st = s.strap_along(pre + f'shoulderstrap{side}', pts, nrms, 0.042, 0.0035, 0.0012)
        W.assign(st, mats['uniform'])
        parts.append((st, 'skin'))
    return parts


# ------------------------------------------------------------------------------------------------
# 37 pattern web equipment
# ------------------------------------------------------------------------------------------------
def kit_uk(g, mats):
    s = S()
    J = s.J
    pre = 'uk_'
    parts = []
    tunic, skirt = g['tunic'], g['skirt']
    cy = J['pelvis'].y
    belt_z = J['waist'].z - 0.005
    bh = 0.028  # the 37 pattern belt is 2 1/4 in wide
    top = s.ring_outline([tunic, skirt], belt_z + bh, 0.003, cy, segs=48)
    bot = s.ring_outline([tunic, skirt], belt_z - bh, 0.003, cy, segs=48)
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
    belt.modifiers.new('sol', 'SOLIDIFY').thickness = 0.005
    W.apply_mods(belt)
    W.shade_smooth(belt, 50)
    W.assign(belt, mats['canvas'])
    parts.append((belt, 'skin'))
    bvbelt = s.bvh_of([belt])
    front = min(top, key=lambda p: p.y)
    # brass buckle: the two halves of the plate meeting in front
    for x in (-1, 1):
        bk = s.rounded_box(pre + f'buckle{x}', (0.026, 0.005, 0.05), (x * 0.0135, front.y - 0.01, belt_z), bevel=0.002, subsurf=0)
        s.seat_rigid(bk, bvbelt, 0.0005)
        W.assign(bk, mats['metal'])
        parts.append((bk, 'skin'))
    trunk = s.trunk_of(tunic)
    bvk = s.bvh_of([trunk])
    bvkb = s.bvh_of([trunk, belt])

    def belt_point(x, back=False):
        cands = [p for p in top if (p.y - cy) * (1 if back else -1) > 0]
        return min(cands, key=lambda p: abs(p.x - x))

    # Basic pouches: big boxes standing on the belt on the chest, their lids buckled, their brass tops
    pouch_tops = {}
    for x in (-1, 1):
        px = x * 0.1
        p0 = belt_point(px)
        h = 0.165
        body_ = s.rounded_box(pre + f'pouch{x}', (0.112, 0.058, h), (px, p0.y - 0.04, p0.z + h / 2 - 0.005), bevel=0.012)
        s.seat_rigid(body_, bvkb, 0.002)
        W.assign(body_, mats['canvas'])
        parts.append((body_, 'skin'))
        V = [v.co for v in body_.data.vertices]
        ztop = max(v.z for v in V)
        yfront = min(v.y for v in V)
        cx = sum(v.x for v in V) / len(V)
        lid = s.rounded_box(pre + f'pouchlid{x}', (0.118, 0.064, 0.05), (cx, yfront + 0.03, ztop - 0.018), bevel=0.008)
        W.assign(lid, mats['canvas'])
        parts.append((lid, 'skin'))
        fast = s.rounded_box(pre + f'pouchbuckle{x}', (0.018, 0.004, 0.012), (cx, yfront - 0.0045, ztop - 0.038), bevel=0.001, subsurf=0)
        W.assign(fast, mats['metal'])
        parts.append((fast, 'skin'))
        pouch_tops[x] = Vector((cx, sum(v.y for v in V) / len(V) + 0.012, ztop))
    # Braces: from the top of each pouch, over the shoulder, straight down the back to the belt
    for side, x in (('L', 1), ('R', -1)):
        f0 = pouch_tops[x]
        f1 = s.on_surface(bvk, x * 0.1, J['uchest'].z + 0.03, True)[0]
        sh = bvk.ray_cast(Vector((x * 0.1, J['neck'].y + 0.01, 2.0)), Vector((0, 0, -1)))[0]
        b1 = s.on_surface(bvk, x * 0.098, J['uchest'].z + 0.02, False)[0]
        b2 = s.on_surface(bvk, x * 0.094, J['chest'].z - 0.06, False)[0]
        rb = belt_point(x * 0.094, back=True)
        ctrl = [p for p in (f0, f1, sh, b1, b2, rb + Vector((0, 0, 0.02))) if p is not None]
        pts, nrms = s.surface_path(bvkb, ctrl, n=8)
        st = s.strap_along(pre + f'brace{side}', pts, nrms, 0.026, 0.003, 0.004)
        W.assign(st, mats['canvas'])
        parts.append((st, 'skin'))
        for k, p in ((0, belt_point(x * 0.094, back=True)),):
            br = s.rounded_box(pre + f'bracebuckle{side}{k}', (0.03, 0.005, 0.02), (p.x, p.y + 0.008, p.z + 0.03), bevel=0.0015, subsurf=0)
            s.seat_rigid(br, s.bvh_of([belt, trunk]), 0.002)
            W.assign(br, mats['metal'])
            parts.append((br, 'skin'))
    bv_belt = s.bvh_of([belt, skirt, trunk])

    def hang(ob, x, back=False, drop=0.0, surf=None):
        p = belt_point(x, back)
        W.select_only(ob)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        zmax = max(v.co.z for v in ob.data.vertices)
        c = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
        shift = Vector((p.x - c.x, p.y - c.y + (0.03 if back else -0.03), p.z + 0.012 - drop - zmax))
        for v in ob.data.vertices:
            v.co += shift
        s.seat_rigid(ob, surf or bv_belt, 0.001)
        return ob

    # water bottle in its web carrier on the right hip, behind
    wb = s.rounded_box(pre + 'bottle', (0.075, 0.115, 0.19), (0, 0, 0), bevel=0.03)
    hang(wb, -0.17, back=True, drop=0.03)
    W.assign(wb, mats['canvas'])
    parts.append((wb, 'skin'))
    wbt = max(wb.data.vertices, key=lambda v: v.co.z).co
    cork = W.cyl(pre + 'bottle_cork', 0.011, 0.02, (0, 0, 0), axis='Z', segs=10, bevel=0.002)
    s.place(cork, (wbt.x, wbt.y, wbt.z + 0.006))
    W.assign(cork, mats['leather'])
    parts.append((cork, 'skin'))
    # No. 1 sword bayonet in its scabbard and web frog on the left hip
    bay = s.rounded_box(pre + 'bayonet', (0.026, 0.016, 0.44), (0, 0, 0), bevel=0.005)
    hang(bay, 0.16, back=False, drop=0.0, surf=s.bvh_of([belt, g['trousers']]))
    W.assign(bay, mats['leather'])
    parts.append((bay, 'skin'))
    frog = s.rounded_box(pre + 'frog', (0.04, 0.022, 0.07), (0, 0, 0), bevel=0.004)
    hang(frog, 0.16, back=False, drop=-0.01)
    W.assign(frog, mats['canvas'])
    parts.append((frog, 'skin'))
    # entrenching tool carrier at the back of the belt, on the left
    et = s.rounded_box(pre + 'etool', (0.16, 0.05, 0.15), (0, 0, 0), bevel=0.02)
    hang(et, 0.06, back=True, drop=0.01)
    W.assign(et, mats['canvas'])
    parts.append((et, 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


def pack_uk(mats, g):
    """37 pattern small pack (haversack) high on the back, hung from the braces by its L-straps."""
    s = S()
    J = s.J
    parts = []
    trunk = s.trunk_of(g['tunic'])
    bv = s.bvh_of([trunk])
    pk = s.rounded_box('pack_uk', (0.27, 0.11, 0.27), (0, J['chest'].y + 0.2, J['chest'].z + 0.06), bevel=0.03)
    s.seat_rigid(pk, bv, 0.012)
    W.assign(pk, mats['canvas'])
    parts.append((pk, 'skin'))
    V = [v.co for v in pk.data.vertices]
    back = max(v.y for v in V)
    zt = max(v.z for v in V)
    flap = s.rounded_box('pack_uk_flap', (0.28, 0.12, 0.07), (0, sum(v.y for v in V) / len(V) + 0.004, zt - 0.025), bevel=0.012)
    W.assign(flap, mats['canvas'])
    parts.append((flap, 'skin'))
    for x in (-1, 1):
        st = s.rounded_box(f'pack_uk_strap{x}', (0.025, 0.006, 0.15), (x * 0.08, back + 0.002, zt - 0.08), bevel=0.002, subsurf=0)
        W.assign(st, mats['canvas'])
        parts.append((st, 'skin'))
        bk = s.rounded_box(f'pack_uk_buckle{x}', (0.03, 0.006, 0.02), (x * 0.08, back + 0.005, zt - 0.14), bevel=0.0015, subsurf=0)
        W.assign(bk, mats['metal'])
        parts.append((bk, 'skin'))
    bpy.data.objects.remove(trunk)
    return parts


# ------------------------------------------------------------------------------------------------
# Headgear
# ------------------------------------------------------------------------------------------------
def _brim(name, centre, rx, ry, rim_z, width, drop, segs=40, thick=0.003):
    """A brim ring round an oval bowl edge at rim_z: `width(a)` out from the bowl, its outer edge `drop(a)` lower
    (a = 0 at the front), solidified, with a rolled bead along the outer edge."""
    verts, faces = [], []
    for i in range(segs):
        a = i / segs * 2 * math.pi
        ux, uy = math.sin(a), -math.cos(a)
        inner = Vector((centre.x + rx * ux, centre.y + ry * uy, rim_z))
        r = Vector((ux * rx, uy * ry, 0)).normalized()
        mid = inner + r * width(a) * 0.5 + Vector((0, 0, -drop(a) * 0.35))
        outer = inner + r * width(a) + Vector((0, 0, -drop(a)))
        verts += [tuple(inner), tuple(mid), tuple(outer)]
    for i in range(segs):
        j = (i + 1) % segs
        faces.append((3 * i, 3 * j, 3 * j + 1, 3 * i + 1))
        faces.append((3 * i + 1, 3 * j + 1, 3 * j + 2, 3 * i + 2))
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
    sol.offset = 0
    W.apply_mods(ob)
    W.shade_smooth(ob, 60)
    # bead: a thin tube along the outer edge
    pts = [Vector(verts[3 * i + 2]) for i in range(segs)]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        t = (pts[(i + 1) % segs] - pts[i - 1]).normalized()
        o = Vector((p.x - centre.x, p.y - centre.y, 0)).normalized()
        u = t.cross(o).normalized()
        ring = []
        for k in range(6):
            ang = k / 6 * 2 * math.pi
            ring.append(bm.verts.new(p + (o * math.cos(ang) + u * math.sin(ang)) * thick * 0.9))
        rings.append(ring)
    for i in range(segs):
        r0, r1 = rings[i], rings[(i + 1) % segs]
        for k in range(6):
            kk = (k + 1) % 6
            bm.faces.new((r0[k], r0[kk], r1[kk], r1[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me2 = bpy.data.meshes.new(name + '_bead')
    bm.to_mesh(me2)
    bm.free()
    bead = bpy.data.objects.new(name + '_bead', me2)
    bpy.context.scene.collection.objects.link(bead)
    W.shade_smooth(bead, 80)
    return ob, bead


def helmets(mats, skin):
    """Brodie Mk II (UK), the sand M35 and the Tropenhelm (Afrikakorps): [(object, bone)]."""
    s = S()
    J = s.J
    hy = J['head'].y + 0.005
    parts = []
    # Mk II: the bowl's edge nearly level at 1.705 (it sits high, the brim shading the eyes), crown 9 cm above it
    cz, rz = 1.712, 0.090
    rim = lambda a: 1.704
    bowl = s.helmet_shell('helmet_brodie', Vector((0, hy + 0.004, cz)), 0.110, 0.128, rz, rim, flare=0.4, visor=0.0, segs=40, dome_rows=10, skirt_rows=1, thick=0.003)
    W.assign(bowl, mats['helmet'])
    parts.append((bowl, 'head'))
    k = 1 + 0.4 * (cz - 1.704)
    brim, bead = _brim('helmet_brodie_brim', Vector((0, hy + 0.004, 0)), 0.110 * k, 0.128 * k, 1.704,
                       lambda a: 0.040 + 0.004 * abs(math.cos(a)), lambda a: 0.010 + 0.004 * max(0.0, math.cos(a)))
    for o in (brim, bead):
        W.assign(o, mats['helmet'])
        parts.append((o, 'head'))
    st = s.chin_strap('helmet_brodie_strap', skin, (Vector((0.094, hy, 1.672)), Vector((-0.094, hy, 1.672))), width=0.016)
    W.assign(st, mats['canvas'])
    parts.append((st, 'head'))
    parts.append((s.helmet_net('helmet_brodie_net', Vector((0, hy + 0.004, cz)), 0.110, 0.128, rz, rim, 0.4, 0.0, mats['net']), 'head'))
    # Afrikakorps M35, painted sand: the 1939 shell again
    fr = (lambda a: max(0.0, math.cos(a)) ** 1.6)
    bk = (lambda a: max(0.0, -math.cos(a)) ** 1.6)
    m35_rim = lambda a: 1.625 + (1.692 - 1.625) * fr(a) + (1.603 - 1.625) * bk(a)
    m35 = s.helmet_shell('helmet_dak', Vector((0, hy, 1.70)), 0.106, 0.124, 0.084, m35_rim, flare=2.4, visor=0.012)
    W.assign(m35, mats['helmet'])
    parts.append((m35, 'head'))
    for x in (-1, 1):
        lug = W.cyl(f'helmet_dak_lug{x}', 0.0065, 0.006, (x * 0.104, hy - 0.005, 1.672), axis='X', segs=10, bevel=0.0015)
        W.assign(lug, mats['helmet'])
        parts.append((lug, 'head'))
    st = s.chin_strap('helmet_dak_strap', skin, (Vector((0.098, hy - 0.01, 1.632)), Vector((-0.098, hy - 0.01, 1.632))))
    W.assign(st, mats['leather'])
    parts.append((st, 'head'))
    parts.append((s.helmet_net('helmet_dak_net', Vector((0, hy, 1.70)), 0.106, 0.124, 0.084, m35_rim, 2.4, 0.012, mats['net']), 'head'))
    # Tropenhelm: a tall cloth-covered dome, the brim wide all round and longest at the back, sloping down
    tz = 1.708
    trop = s.helmet_shell('helmet_tropen', Vector((0, hy + 0.006, tz)), 0.108, 0.128, 0.104, lambda a: 1.692, flare=0.5, visor=0.0, segs=40, dome_rows=10, skirt_rows=1, thick=0.004)
    W.assign(trop, mats['uniform'])
    parts.append((trop, 'head'))
    kk = 1 + 0.5 * (tz - 1.692)
    tb, tbead = _brim('helmet_tropen_brim', Vector((0, hy + 0.006, 0)), 0.108 * kk, 0.128 * kk, 1.692,
                      lambda a: 0.040 + 0.012 * max(0.0, -math.cos(a)) + 0.010 * max(0.0, math.cos(a)) - 0.008 * abs(math.sin(a)),
                      lambda a: 0.022 + 0.010 * max(0.0, -math.cos(a)), thick=0.004)
    for o in (tb, tbead):
        W.assign(o, mats['uniform'])
        parts.append((o, 'head'))
    band = s.helmet_shell('helmet_tropen_band', Vector((0, hy + 0.006, tz)), 0.1095, 0.1295, 0.104, lambda a: 1.692, flare=0.5, visor=0.0, segs=40, dome_rows=10, skirt_rows=1, thick=0.0)
    bm = bmesh.new()
    bm.from_mesh(band.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > 1.725], context='FACES')
    bm.to_mesh(band.data)
    bm.free()
    sol = band.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.003
    W.apply_mods(band)
    W.assign(band, mats['leather'])
    parts.append((band, 'head'))
    vent = W.cyl('helmet_tropen_vent', 0.014, 0.012, (0, hy + 0.006, tz + 0.104), axis='Z', segs=16, bevel=0.003)
    W.assign(vent, mats['uniform'])
    parts.append((vent, 'head'))
    st = s.chin_strap('helmet_tropen_strap', skin, (Vector((0.1, hy, 1.69)), Vector((-0.1, hy, 1.69))))
    W.assign(st, mats['leather'])
    parts.append((st, 'head'))
    return parts


def helmet_decals(hel, hy):
    """The eagle decal left on the sand M35; the shield and the eagle badges on the Tropenhelm."""
    import soldier_insignia as INS
    m35 = next(o for o, _ in hel if o.name == 'helmet_dak')
    trop = next(o for o, _ in hel if o.name == 'helmet_tropen')
    z, y = 1.716, hy - 0.012
    out = [(INS.decal('helmet_dak_eagle', [m35], Vector((0.35, y, z)), Vector((-1, 0, 0)), 0.066, 0.033, INS.R_EAGLE), 'head')]
    out.append((INS.decal('helmet_tropen_shield', [trop], Vector((-0.35, y, 1.745)), Vector((1, 0, 0)), 0.036, 0.038, INS.R_SHIELD), 'head'))
    out.append((INS.decal('helmet_tropen_eagle', [trop], Vector((0.35, y, 1.745)), Vector((-1, 0, 0)), 0.06, 0.03, INS.R_EAGLE), 'head'))
    return out


def helmet_groups(hel):
    """Mesh groups of the 1942 headgear: name -> objects."""
    solo = ('helmet_brodie_net', 'helmet_dak_net')
    out = {n: [o for o, _ in hel if o.name == n] for n in solo}
    for base in ('helmet_brodie', 'helmet_dak', 'helmet_tropen'):
        out[base] = [o for o, _ in hel if o.name.startswith(base) and o.name not in solo]
    return out
