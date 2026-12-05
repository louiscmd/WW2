"""Builds the weapon models and exports them as glTF (.glb) into public/models/weapons/.

Run:  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/weapons.py -- [ids...]

Every model has: `wood`/`grip` and `metal` meshes (baked PBR textures), a separate `bolt` (or `slide`), a
low-detail copy of each (`*_lod1`), and empties marking the right-hand grip, the support hand, the muzzle,
the rear and front sights and the ejection port. Dimensions are the real ones in metres; the bore runs
along +X with the muzzle at the far end, Z up.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'weapons')


def finish(name, wood_parts, metal_parts, moving, points, wood_mat, metal_mat, size=1024, extra=None, baker=None, moving_mat=None):
    """Join, unwrap, bake and export one weapon. `baker` replaces W.bake_material (pbr.bake for the PBR
    finishes); `moving_mat` gives the moving part its own baked material instead of the body's steel."""
    baker = baker or W.bake_material
    objs = []
    lods = []
    for label, parts, mat in (('wood', wood_parts, wood_mat), ('metal', metal_parts, metal_mat), *(extra or [])):
        if not parts:
            continue
        ob = W.join(label, parts)
        if label == 'sights':
            # Sight blades are concave outlines (notches): triangulate them here so the baked normal
            # map and the exported triangles agree (otherwise the flat faces show diagonal shading).
            tri = ob.modifiers.new('tri', 'TRIANGULATE')
            tri.quad_method = 'BEAUTY'
            tri.ngon_method = 'BEAUTY'
            W.apply_mods(ob)
            # Parts with a weighted-normal modifier leave custom split normals on the joined mesh, and
            # custom normals override the smoothing by angle: the flat rear face of a notch blade then
            # took normals averaged with its sides (a diagonal light/dark split across the leaf in the
            # aimed view). Clear them so every sight face is shaded flat and every edge stays sharp.
            W.select_only(ob)
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
            # 35 degrees: round parts (12+ segments) stay smooth, the 45-degree edge chamfers stay sharp.
            W.shade_smooth(ob, 35)
            # Then weighted normals over the whole sight mesh: the big flat faces of the rounded-edge
            # blocks (bases, sliders) stay flat, their small rounded bevels carry the shading.
            wn = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
            wn.keep_sharp = True
            W.apply_mods(ob)
        else:
            W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        baker(ob, size=size, name=f'{name}_{label}')
        objs.append(ob)
        lod = ob.copy()
        lod.data = ob.data.copy()
        lod.name = f'{label}_lod1'
        bpy.context.scene.collection.objects.link(lod)
        W.decimate(lod, 0.22)
        lods.append(lod)
    if moving:
        mob, mparts, _ = moving
        mv = W.join(mob, mparts)
        W.shade_smooth(mv, 40)
        W.unwrap(mv)
        if moving_mat is not None:
            W.assign(mv, moving_mat)
            baker(mv, size=512, name=f'{name}_{mob}')
        else:
            # Moving parts reuse the baked steel textures of the body.
            metal_obj = next(o for o in objs if o.name == 'metal')
            W.assign(mv, metal_obj.active_material)
        objs.append(mv)
    empties = [W.empty(k, v) for k, v in points.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, f'{name}.glb'), objs + lods + empties)
    print('EXPORTED', name, sum(len(o.data.polygons) for o in objs), 'faces')


# ------------------------------------------------------------------------------------------------
# Mauser rifles: Karabiner 98k and Polish Karabinek wz. 29
# ------------------------------------------------------------------------------------------------
def stretch(objs, x0, k):
    """Lengthens everything forward of x0 by factor k: long parts are stretched vertex by vertex,
    small fittings (bands, sights, nose cap) are moved without being deformed."""
    X = lambda x: x if x <= x0 else x0 + (x - x0) * k
    for ob in objs:
        mw = ob.matrix_world.copy()
        xs = [(mw @ v.co).x for v in ob.data.vertices]
        lo, hi = min(xs), max(xs)
        if lo >= x0 + 0.01 and hi - lo < 0.12:
            c = (lo + hi) / 2
            ob.location.x += X(c) - c
            continue
        inv = mw.inverted()
        for v in ob.data.vertices:
            w = mw @ v.co
            if w.x > x0:
                v.co = inv @ Vector((X(w.x), w.y, w.z))


# ------------------------------------------------------------------------------------------------
# Sights. Every sight is built from real profiles (notched leaves, barleycorn blades, hoods, ears,
# apertures), not blocks, at the real sizes, and the `sight_rear` / `sight_front` points sit exactly on
# the aiming references: the top edge (shoulders) of the rear notch or the centre of the aperture, and
# the tip of the front blade. The German "gestrichen Korn" picture: the tip of the front sight level
# with the shoulders of the notch, in its middle. Both points are at the same height above the bore.
# ------------------------------------------------------------------------------------------------
def sight_steel():
    """Steel of the sight parts: the same blued steel, a shade lighter and with the edges worn bright
    (the notch, the shoulders and the tip of the blade are rubbed by holsters, slings and cleaning), so
    that from the eye the leaf, its notch and the front blade read as shaped steel with lit edges rather
    than as flat black cut-outs."""
    return W.steel_material('sight_steel', color=(0.085, 0.088, 0.094), rough=0.32, wear=0.6)


def prism(name, pts, a0, a1, axis='X', bevel=0.0):
    """A flat 2D outline extruded from a0 to a1 along `axis`. The outline is in (y, z) for axis X, in
    (x, z) for axis Y and in (x, y) for axis Z. Concave outlines (notches) are fine."""
    import bmesh
    bm = bmesh.new()

    def co(p, a):
        return (a, p[0], p[1]) if axis == 'X' else (p[0], a, p[1]) if axis == 'Y' else (p[0], p[1], a)
    v0 = [bm.verts.new(co(p, a0)) for p in pts]
    v1 = [bm.verts.new(co(p, a1)) for p in pts]
    bm.faces.new(v0)
    bm.faces.new(list(reversed(v1)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v1[i], v1[j], v0[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = W.new_obj(name, me)
    if bevel:
        W.add_mods(ob, bevel=bevel, segments=1, weighted=False)
    return ob


def arc(cx, cz, r, a0, a1, n):
    """Points on a circular arc (degrees), for outlines."""
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def notch_plate(name, x, thick, width, z0, zs, kind='V', half=0.0026, depth=0.0020, flat=0.00022, bevel=0.00012, corner=0.0009):
    """Rear sight blade seen from behind: width across, from z0 up to the shoulders zs, with a V, U or
    square notch cut from the top and the outer top corners broken (`corner`). Thickness `thick` along
    the bore, rear face at x."""
    w = width / 2
    c = min(corner, (w - half) * 0.5, (zs - z0) * 0.4)
    if kind == 'V':
        cut = [(half, zs), (flat, zs - depth), (-flat, zs - depth), (-half, zs)]
    elif kind == 'U':
        r = half
        cut = [(half, zs)] + [(p[0], p[1]) for p in arc(0, zs - depth + r, r, 0, -180, 10)][1:-1] + [(-half, zs)]
    else:  # square (Patridge)
        cut = [(half, zs), (half, zs - depth), (-half, zs - depth), (-half, zs)]
    pts = [(-w, z0), (w, z0), (w, zs - c), (w - c, zs)] + cut + [(-w + c, zs), (-w, zs - c)]
    return prism(name, pts, x, x + thick, 'X', bevel=bevel)


def barleycorn(name, x, thick, base_w, z0, zt, tip=0.00025, shoulder=None):
    """Front sight blade seen from behind. Barleycorn (Dachkorn): an inverted V up to a fine tip; with
    `shoulder` (height) the sides run parallel up to there first (post with a pointed top)."""
    b = base_w / 2
    if shoulder is None:
        pts = [(-b, z0), (b, z0), (tip, zt), (-tip, zt)]
    else:
        pts = [(-b, z0), (b, z0), (b, shoulder), (tip, zt), (-tip, zt), (-b, shoulder)]
    ob = prism(name, pts, x - thick / 2, x + thick / 2, 'X', bevel=0.0001)
    return ob


def post(name, x, thick, width, z0, zt):
    """Flat-topped front post (blade) seen from behind."""
    w = width / 2
    return prism(name, [(-w, z0), (w, z0), (w, zt), (-w, zt)], x - thick / 2, x + thick / 2, 'X', bevel=0.0001)


def hood(name, x, length, zc, r_in, t, zb, segs=16):
    """Sheet-steel sight hood: an inverted U over the front sight, legs down to zb, open at both ends."""
    ro = r_in + t
    outer = arc(0, zc, ro, 0, 180, segs)
    inner = arc(0, zc, r_in, 180, 0, segs)
    pts = [(ro, zb)] + outer + [(-ro, zb), (-r_in, zb)] + inner + [(r_in, zb)]
    return prism(name, pts, x - length / 2, x + length / 2, 'X', bevel=0.0002)


def ears(name, x, length, gap, t, z0, zt):
    """Two protective ears (wings) either side of a front blade: side plates with rounded tops."""
    out = []
    r = length / 2
    prof = [(x - r, z0), (x + r, z0)] + arc(x, zt - r, r, 0, 180, 10)
    for side in (-1, 1):
        y0 = side * gap / 2
        out.append(prism(f'{name}{side}', prof, min(y0, y0 + side * t), max(y0, y0 + side * t), 'Y', bevel=0.0002))
    return out


def tangent_rear(x, zs, barrel_r, polish=False):
    """Mauser tangent rear sight (Kar98k Schiebevisier, wz. 29 / wz. 98a celownik krzywiznowy): a base
    clamped on the barrel with curved cam cheeks, a leaf hinged at its front end, a spring-loaded slider
    with its two catch buttons, and the V-notch blade at the rear end of the leaf (rear face at x)."""
    p = []
    L = 0.068
    xf = x + L
    zb = barrel_r - 0.002
    p.append(W.cyl('rs_collar', barrel_r + 0.0022, 0.030, (x + 0.020, 0, 0), segs=28, bevel=0.0006))
    # Base bed on the barrel and the two cam cheeks (higher at the rear: the slider lifts the leaf)
    p.append(W.box('rs_bed', (L, 0.0175, 0.0060), (x + L / 2, 0, zb + 0.003), bevel=0.0010))
    cheek = [(x + 0.004, zb), (xf - 0.002, zb), (xf - 0.002, zs - 0.0080)] + \
            [(xf - 0.016 - (xf - 0.020 - x - 0.004) * i / 8, zs - 0.0075 + 0.0029 * math.sin(math.pi / 2 * i / 8)) for i in range(9)]
    for side in (-1, 1):
        y0 = side * 0.0076
        p.append(prism(f'rs_cheek{side}', cheek, min(y0, y0 + side * 0.0020), max(y0, y0 + side * 0.0020), 'Y', bevel=0.0003))
    # Hinge pin at the front, leaf, slider with catches
    p.append(W.cyl('rs_pin', 0.0016, 0.0200, (xf - 0.005, 0, zs - 0.0068), axis='Y', segs=12))
    lz = zs - 0.0045
    leaf = prism('rs_leaf', [(x + 0.0010, lz - 0.0011), (xf - 0.004, zs - 0.0080), (xf - 0.004, zs - 0.0056), (x + 0.0010, lz + 0.0011)], -0.0068, 0.0068, 'Y', bevel=0.0002)
    p.append(leaf)
    sx = x + 0.016
    p.append(prism('rs_slider', [(-0.0103, lz - 0.0030), (0.0103, lz - 0.0030), (0.0103, lz + 0.0019), (-0.0103, lz + 0.0019)], sx - 0.0050, sx + 0.0050, 'X', bevel=0.0005))
    for side in (-1, 1):
        p.append(W.cyl(f'rs_catch{side}', 0.0019, 0.0022, (sx, side * 0.0112, lz - 0.0006), axis='Y', segs=12))
    # Notch blade standing on the rear end of the leaf
    p.append(notch_plate('rs_notch', x, 0.0026, 0.0168, lz - 0.0010, zs, 'V', half=0.0027, depth=0.0021))
    return p


def lange_rear(x, zs, barrel_r):
    """Gewehr 98 Lange-Visier ("roller-coaster" sight): a long base on the barrel whose two cheeks have
    the humped cam profile, a long leaf hinged at the front, the slider (at its lowest, 400 m setting
    near the rear) and the V-notch blade at the rear end of the leaf (rear face at x)."""
    p = []
    L = 0.094
    xf = x + L
    zb = barrel_r - 0.002
    for k, cx in enumerate((x + 0.014, xf - 0.012)):
        p.append(W.cyl(f'rs_collar{k}', barrel_r + 0.0020, 0.020, (cx, 0, 0), segs=28, bevel=0.0006))
    p.append(W.box('rs_bed', (L, 0.0170, 0.0060), (x + L / 2, 0, zb + 0.003), bevel=0.0010))
    n = 16
    top = []
    for i in range(n + 1):
        t = i / n  # 0 at the front, 1 at the rear
        hump = math.sin(math.pi * min(1.0, (1 - t) / 0.9) ** 0.85)
        top.append((xf - 0.003 - (L - 0.007) * t, zs - 0.0092 + 0.0044 * hump + 0.0012 * t))
    cheek = [(x + 0.004, zb), (xf - 0.003, zb)] + top
    for side in (-1, 1):
        y0 = side * 0.0074
        p.append(prism(f'rs_cheek{side}', cheek, min(y0, y0 + side * 0.0020), max(y0, y0 + side * 0.0020), 'Y', bevel=0.0003))
    p.append(W.cyl('rs_pin', 0.0016, 0.0196, (xf - 0.006, 0, zs - 0.0070), axis='Y', segs=12))
    lz = zs - 0.0045
    p.append(prism('rs_leaf', [(x + 0.0010, lz - 0.0011), (xf - 0.005, zs - 0.0082), (xf - 0.005, zs - 0.0058), (x + 0.0010, lz + 0.0011)], -0.0066, 0.0066, 'Y', bevel=0.0002))
    sx = x + 0.015
    p.append(prism('rs_slider', [(-0.0100, lz - 0.0036), (0.0100, lz - 0.0036), (0.0100, lz + 0.0018), (-0.0100, lz + 0.0018)], sx - 0.0055, sx + 0.0055, 'X', bevel=0.0005))
    for side in (-1, 1):
        p.append(W.cyl(f'rs_catch{side}', 0.0018, 0.0022, (sx, side * 0.0109, lz - 0.0008), axis='Y', segs=12))
    p.append(notch_plate('rs_notch', x, 0.0026, 0.0160, lz - 0.0010, zs, 'V', half=0.0026, depth=0.0020))
    return p


def mauser_front(x, zs, barrel_r, kind):
    """Front sight base clamped on the muzzle with a dovetail and the barleycorn blade; kind 'hood'
    (Kar98k: the sheet-steel Kornschutz), 'ears' (wz. 29: two protective wings) or 'open' (Gew 98, wz. 98a)."""
    p = [W.cyl('fs_collar', barrel_r + 0.0022, 0.022, (x, 0, 0), segs=28, bevel=0.0006)]
    top = zs - 0.0085
    # Under the Kar98k hood the base is as wide as the inside of the hood: its legs clip onto the sides.
    sw = 0.0080 if kind == 'hood' else 0.0058
    p.append(prism('fs_saddle', [(x - 0.011, barrel_r - 0.001), (x + 0.011, barrel_r - 0.001), (x + 0.010, top - 0.0010), (x + 0.004, top), (x - 0.006, top), (x - 0.010, top - 0.0016)], -sw, sw, 'Y', bevel=0.0004))
    p.append(prism('fs_dovetail', [(-0.0052, top - 0.0002), (0.0052, top - 0.0002), (0.0040, top + 0.0016), (-0.0040, top + 0.0016)], x - 0.0045, x + 0.0045, 'X', bevel=0.0002))
    p.append(barleycorn('fs_blade', x, 0.0040, 0.0030, top + 0.0012, zs, shoulder=zs - 0.0032))
    if kind == 'hood':
        p.append(hood('fs_hood', x - 0.0005, 0.019, zs - 0.0072, 0.0080, 0.0008, top - 0.0030))
    elif kind == 'ears':
        p.extend(ears('fs_ear', x, 0.0120, 0.0112, 0.0017, top - 0.0020, zs + 0.0018))
    return p


def scope(metal, x0, x1, z, r=0.013):
    """Telescopic sight on two mounts: ocular and objective bells, tube, turret, lens caps."""
    tube = W.lathe('scope', [(x0, 0), (x0, 0.0175), (x0 + 0.045, 0.0175), (x0 + 0.06, r), (x1 - 0.07, r), (x1 - 0.045, 0.018), (x1, 0.018), (x1, 0)], segs=28)
    tube.location.z = z
    metal.append(tube)
    turret = W.cyl('turret', 0.0095, 0.016, ((x0 + x1) / 2 - 0.01, 0, z + r + 0.006), axis='Z', segs=18)
    metal.append(turret)
    metal.append(W.cyl('turret_side', 0.008, 0.014, ((x0 + x1) / 2 - 0.01, -(r + 0.006), z), axis='Y', segs=16))
    # German claw mount (Klauenmontage, the commercial sniper mount of 1939): the rear base on the rear
    # bridge (clear of the turned-down bolt handle) with its release lever, the front base on the
    # receiver ring; each scope ring stands on a waisted stem with claws hooked into its base.
    claw_mount(metal, 'rear', 0.449, 0.0150, z, r, lever=True)
    claw_mount(metal, 'front', x1 - 0.087, 0.0172, z, r)


def claw_mount(metal, name, x, rr, z, r, lever=False):
    """One claw mount at x: saddle base on a receiver of radius rr, stem and split ring round the scope
    tube (radius r, axis at height z) with its clamping lugs and screw."""
    zt = rr + 0.0048  # top of the base
    L = 0.018
    # Base: a saddle hugging the receiver, flat on top, with chamfered sides (profile across the bore)
    base = prism(f'{name}_base', [(-0.0085, rr - 0.002), (0.0085, rr - 0.002), (0.0090, zt - 0.0012), (0.0078, zt), (-0.0078, zt), (-0.0090, zt - 0.0012)], x - L / 2, x + L / 2, 'X', bevel=0.0006)
    metal.append(base)
    # Claws: hooks at the front and rear foot of the stem, gripping the ends of the base
    zr = z - r - 0.0016  # bottom of the ring
    for s in (-1, 1):
        hook = [(x + s * 0.0042, zt), (x + s * L / 2, zt), (x + s * L / 2, zt - 0.0030), (x + s * (L / 2 + 0.0016), zt - 0.0030),
                (x + s * (L / 2 + 0.0016), zt + 0.0018), (x + s * 0.0042, zt + 0.0030)]
        if s < 0:
            hook = hook[::-1]
        metal.append(prism(f'{name}_claw{s}', hook, -0.0052, 0.0052, 'Y', bevel=0.0003))
    # Stem: waisted post from the foot up into the ring
    stem = [(-0.0060, zt), (0.0060, zt), (0.0060, zt + 0.0040), (0.0040, zt + 0.0090), (0.0040, zr - 0.004), (0.0058, zr + 0.002), (-0.0058, zr + 0.002), (-0.0040, zr - 0.004), (-0.0040, zt + 0.0090), (-0.0060, zt + 0.0040)]
    metal.append(prism(f'{name}_stem', stem, x - 0.0055, x + 0.0055, 'X', bevel=0.0005))
    # Split ring round the tube, with the clamping lugs on the right and their screw
    ring = W.lathe(f'{name}_ring', [(x - 0.006, r - 0.0002), (x - 0.006, r + 0.0018), (x - 0.005, r + 0.0026), (x + 0.005, r + 0.0026), (x + 0.006, r + 0.0018), (x + 0.006, r - 0.0002), (x - 0.006, r - 0.0002)], segs=32, closed=False)
    ring.location.z = z
    metal.append(ring)
    for s in (-1, 1):
        metal.append(W.box(f'{name}_lug{s}', (0.010, 0.0060, 0.0030), (x, -(r + 0.0045), z + s * 0.0022), bevel=0.0006))
    metal.append(W.cyl(f'{name}_screw', 0.0017, 0.0110, (x, -(r + 0.0045), z), axis='Z', segs=12))
    if lever:
        # Release lever on the left of the rear base: pivot, arm forward and the chequered thumb button
        metal.append(W.cyl(f'{name}_pivot', 0.0022, 0.0030, (x - 0.004, 0.0092, zt - 0.0030), axis='Y', segs=12))
        metal.append(W.box(f'{name}_lever', (0.022, 0.0020, 0.0034), (x + 0.006, 0.0095, zt - 0.0030), bevel=0.0006))
        metal.append(W.cyl(f'{name}_button', 0.0034, 0.0030, (x + 0.016, 0.0104, zt - 0.0030), axis='Y', segs=14, bevel=0.0004))


def mauser(name='kar98k', polish=False, long=False, scoped=False):
    W.reset()
    wood = []
    metal = []
    # Stock: lofted cross-sections (x, top, bottom, width), pistol grip, wrist, forend.
    stock = [
        (0.000, -0.020, -0.150, 0.040), (0.010, -0.018, -0.150, 0.043), (0.060, -0.016, -0.140, 0.045),
        (0.150, -0.018, -0.116, 0.043), (0.240, -0.021, -0.093, 0.039), (0.300, -0.022, -0.080, 0.033),
        (0.335, -0.020, -0.082, 0.030), (0.370, -0.016, -0.090, 0.031), (0.395, -0.012, -0.086, 0.034),
        (0.415, -0.008, -0.064, 0.036), (0.440, -0.006, -0.060, 0.037), (0.560, -0.006, -0.059, 0.038),
        (0.590, -0.006, -0.047, 0.036), (0.640, -0.004, -0.040, 0.034), (0.720, -0.003, -0.035, 0.032),
        (0.820, -0.002, -0.031, 0.030), (0.920, -0.002, -0.029, 0.029), (0.945, -0.002, -0.028, 0.028),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    hg = W.loft('handguard', [(0.668, 0.0145, 0.004, 0.026), (0.690, 0.0150, 0.004, 0.028), (0.900, 0.0135, 0.004, 0.027), (0.925, 0.0130, 0.004, 0.026)], ring=20, power=2.2)
    W.add_mods(hg, subsurf=1)
    wood.append(hg)
    # Barrel (stepped profile) and receiver
    metal.append(W.lathe('barrel', [(0.595, 0), (0.595, 0.0150), (0.625, 0.0150), (0.632, 0.0133), (0.700, 0.0126), (0.820, 0.0116),
                                    (0.960, 0.0106), (1.060, 0.0099), (1.106, 0.0095), (1.110, 0.0088), (1.110, 0)], segs=40))
    metal.append(W.cyl('bore', 0.0040, 0.004, (1.1105, 0, 0), segs=16))
    metal.append(W.lathe('receiver', [(0.418, 0), (0.418, 0.0152), (0.448, 0.0158), (0.452, 0.0148), (0.552, 0.0148),
                                      (0.556, 0.0176), (0.596, 0.0176), (0.598, 0)], segs=44))
    # Charger (stripper-clip) guide on the rear bridge: two cheeks with the clip slot between them,
    # the slot open to the rear, as seen past the cocking piece in the aimed view.
    metal.append(prism('clip_guide', [(-0.0110, 0.0120), (0.0110, 0.0120), (0.0110, 0.0172), (0.0098, 0.0190), (0.0052, 0.0190), (0.0048, 0.0150),
                                      (-0.0048, 0.0150), (-0.0052, 0.0190), (-0.0098, 0.0190), (-0.0110, 0.0172)], 0.427, 0.439, 'X', bevel=0.0005))
    # Barrel bands, nose cap with bayonet lug, cleaning rod
    band = [(0.790, 0.017, -0.034, 0.034), (0.796, 0.0175, -0.0345, 0.0345), (0.812, 0.0175, -0.0345, 0.0345), (0.818, 0.017, -0.034, 0.034)]
    metal.append(W.loft('band_lower', band, ring=24, power=2.4))
    cap = [(0.925, 0.016, -0.031, 0.031), (0.930, 0.0165, -0.0318, 0.0318), (0.968, 0.0145, -0.030, 0.029), (0.972, 0.0130, -0.028, 0.026)]
    metal.append(W.loft('nose_cap', cap, ring=24, power=2.4))
    metal.append(W.box('bayonet_lug', (0.045, 0.010, 0.010), (0.955, 0, -0.024), bevel=0.0015))
    metal.append(W.cyl('cleaning_rod', 0.0030, 0.22, (1.005, 0, -0.019), segs=10))
    metal.append(W.sphere('rod_tip', 0.0042, (1.116, 0, -0.019), segs=10))
    # Trigger guard, floor plate, trigger, guard screws
    metal.append(W.torus_arc('trigger_guard', 0.028, 0.0028, math.radians(185), math.radians(355), (0.448, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('floorplate', (0.086, 0.023, 0.004), (0.515, 0, -0.0585), bevel=0.0012))
    metal.append(W.box('trigger', (0.005, 0.004, 0.024), (0.445, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-18), 0)))

    # Butt plate and the disassembly disc in the butt
    bp = W.loft('buttplate', [(-0.004, -0.019, -0.151, 0.041), (0.003, -0.019, -0.151, 0.0435)], ring=28, power=2.7)
    metal.append(bp)
    metal.append(W.cyl('butt_disc', 0.0125, 0.004, (0.135, -0.0225, -0.080), axis='Y', segs=20))
    # Sling: slot through the butt (dark insert) and the side sling bar on the lower band
    for side in (-1, 1):
        metal.append(W.box(f'sling_eyelet{side}', (0.034, 0.0016, 0.011), (0.170, side * 0.0218, -0.100), bevel=0.0006))
    metal.append(W.torus_arc('sling_bar', 0.010, 0.0018, math.radians(180), math.radians(360), (0.805, 0.018, -0.022), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    # Bolt: body, cocking piece with safety, turned-down handle with the knurled ball
    bolt = [
        W.cyl('bolt_body', 0.0092, 0.115, (0.470, 0, 0.0035), segs=20),
        W.lathe('shroud', [(0.360, 0), (0.360, 0.0080), (0.372, 0.0112), (0.418, 0.0112), (0.420, 0)], segs=36),
        # Wing safety on the cocking piece, in the fire position: the flag turned flat to the left
        # (turned up it would block the sight line, which is how the "safe" position is recognised).
        W.cyl('safety_hub', 0.0042, 0.010, (0.385, 0, 0.0100), segs=14),
        # Flag: a flat lever with a rounded, dished thumb piece (profile in x-y, 3 mm thick)
        prism('safety', [(0.3805, 0.0030), (0.3895, 0.0030), (0.3895, 0.0150)] + [(0.385 + 0.0045 * math.cos(math.radians(a)), 0.0150 + 0.0045 * math.sin(math.radians(a))) for a in range(15, 180, 15)] + [(0.3805, 0.0150)],
              0.0092, 0.0120, 'Z', bevel=0.0006),
    ]
    # The Kar98k handle leaves the bolt to the right and is bent down along the stock.
    bolt.append(W.rod('bolt_root', (0.430, -0.004, 0.006), (0.430, -0.030, 0.002), 0.0052))
    if long:
        # Gewehr 98 / wz. 98a: the straight bolt handle sticks out to the right
        bolt.append(W.rod('bolt_stem', (0.430, -0.030, 0.002), (0.431, -0.060, 0.004), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0105, (0.431, -0.067, 0.004), segs=18))
    else:
        bolt.append(W.rod('bolt_stem', (0.430, -0.030, 0.002), (0.426, -0.046, -0.024), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0105, (0.425, -0.048, -0.031), segs=18))
    if scoped:
        scope(metal, 0.36, 0.665, 0.064)
    # Linear colours: oiled walnut (Kar98k) or beech (wz. 29).
    wood_mat = W.wood_material('wood', base=(0.150, 0.065, 0.024) if polish else (0.105, 0.042, 0.015), dark=(0.055, 0.022, 0.008) if polish else (0.034, 0.013, 0.005))
    steel = W.steel_material('steel')
    points = {
        'grip': (0.405, 0, -0.050), 'support': (0.760, 0, -0.018), 'muzzle': (1.112, 0, 0),
        'ejection': (0.50, -0.016, 0.012),
    }
    X = lambda x: x
    if long:
        # 740 mm barrel instead of 600 mm: everything forward of the receiver is longer (overall 1.25 m)
        k = (1.250 - 0.60) / (1.112 - 0.60)
        stretch(wood + metal, 0.60, k)
        X = lambda x: 0.60 + (x - 0.60) * k
        points.update({'support': (X(0.760) + 0.02, 0, -0.018), 'muzzle': (X(1.112), 0, 0)})
    # Sights (built after the stretch, at their final places). Sight line 24.5 mm above the bore.
    ZS = 0.0245
    if long and not polish:
        xr = 0.618
        sights = lange_rear(xr, ZS, 0.0148)
    else:
        xr = X(0.634)
        sights = tangent_rear(xr, ZS, 0.0131)
    xfs = X(1.094)
    # Kar98k: hooded barleycorn; wz. 29: barleycorn between two ears; Gew 98 and wz. 98a: open barleycorn.
    sights += mauser_front(xfs, ZS, 0.0097, ('ears' if not long else 'open') if polish else ('open' if long else 'hood'))
    points.update({'sight_rear': (xr + 0.0013, 0, ZS), 'sight_front': (xfs, 0, ZS)})
    if scoped:
        # Through the telescope: the ocular and the objective on the scope axis.
        points.update({'sight_rear': (0.37, 0, 0.064), 'sight_front': (0.66, 0, 0.064)})
    finish(name, wood, metal, ('bolt', bolt, steel), points, wood_mat, steel, extra=[('sights', sights, sight_steel())])


def perforate(ob, holes, r=0.0055, stretch_x=1.7):
    """Cuts radial oval holes (x, angle in degrees) through a tube with an exact boolean."""
    cutters = []
    for i, (x, a) in enumerate(holes):
        c = W.cyl(f'cut{i}', r, 0.08, (x, 0, 0), axis='Z', segs=14)
        c.scale.x = stretch_x
        c.rotation_euler.x = math.radians(a)
        cutters.append(c)
    cut = W.join('cutters', cutters)
    import bmesh
    for o in (ob, cut):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
    before = len(ob.data.polygons)
    m = ob.modifiers.new('holes', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cut
    m.solver = 'EXACT'
    W.apply_mods(ob)
    print('PERFORATE', ob.name, before, '->', len(ob.data.polygons), 'faces')
    bpy.data.objects.remove(cut, do_unlink=True)


# ------------------------------------------------------------------------------------------------
# MG 34 general-purpose machine gun (bipod folded, 50-round belt drum fitted)
# ------------------------------------------------------------------------------------------------
def mg34():
    W.reset()
    stock = []
    metal = []
    stock.append(W.loft('stock', [(0.000, 0.012, -0.112, 0.038), (0.008, 0.013, -0.114, 0.042), (0.060, 0.012, -0.102, 0.044), (0.150, 0.008, -0.076, 0.040),
                                  (0.215, 0.004, -0.052, 0.036), (0.250, 0.004, -0.034, 0.040), (0.268, 0.004, -0.031, 0.044)], ring=24, power=2.6))
    metal.append(W.loft('buttplate', [(-0.004, 0.012, -0.112, 0.038), (0.003, 0.0125, -0.113, 0.041)], ring=24, power=2.6))
    # Receiver, feed cover and feed tray (the belt runs left to right across the top)
    metal.append(W.lathe('receiver', [(0.262, 0), (0.262, 0.020), (0.270, 0.0235), (0.555, 0.0235), (0.562, 0.021), (0.562, 0)], segs=28))
    # Feed cover: pressed steel with a crowned top and rolled edges (seen from behind it frames the
    # bottom of the sight picture), a raised stiffening rib along the middle.
    crown = [(-0.0260, 0.0150), (0.0260, 0.0150), (0.0260, 0.0295)] + [(0.0260 * math.cos(math.radians(a)) * (1.0 if a < 90 else 1.0), 0.0295 + 0.0072 * math.sin(math.radians(a))) for a in range(15, 180, 15)] + [(-0.0260, 0.0295)]
    metal.append(prism('feed_cover', crown, 0.415, 0.555, 'X', bevel=0.0012))
    metal.append(prism('cover_rib', [(-0.0045, 0.0350), (0.0045, 0.0350), (0.0035, 0.0378), (-0.0035, 0.0378)], 0.422, 0.548, 'X', bevel=0.0005))
    metal.append(W.box('cover_hinge', (0.016, 0.040, 0.012), (0.412, 0, 0.026), bevel=0.003))
    metal.append(W.box('feed_tray', (0.085, 0.112, 0.012), (0.492, 0, 0.010), bevel=0.002))
    metal.append(W.box('cover_latch', (0.010, 0.030, 0.012), (0.553, 0, 0.034), bevel=0.002))
    # Cocking handle on the right
    metal.append(W.rod('cocking', (0.400, -0.022, -0.004), (0.400, -0.042, -0.006), 0.005))
    metal.append(W.sphere('cocking_knob', 0.008, (0.400, -0.046, -0.006), segs=14))
    # Perforated barrel jacket with the barrel inside, muzzle booster and flash hider
    jacket = W.lathe('jacket', [(0.562, 0.0175), (0.562, 0.0235), (0.580, 0.0215), (1.000, 0.0215), (1.020, 0.0195), (1.020, 0.0175), (0.562, 0.0175)], segs=32, closed=False)
    holes = [(0.610 + i * 0.052, a) for i in range(8) for a in (0, 45, 90, 135, 180, 225, 270, 315)]
    perforate(jacket, holes)
    metal.append(jacket)
    metal.append(W.lathe('barrel', [(0.560, 0), (0.560, 0.0115), (1.020, 0.0100), (1.020, 0)], segs=20))
    metal.append(W.lathe('muzzle', [(1.018, 0), (1.018, 0.0200), (1.090, 0.0175), (1.150, 0.0165), (1.160, 0.0190), (1.200, 0.0215), (1.214, 0.0215), (1.214, 0.006), (1.205, 0.0055), (1.205, 0)], segs=28))
    # Bipod folded back under the jacket
    metal.append(W.cyl('bipod_clamp', 0.025, 0.020, (0.985, 0, 0), segs=24))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (0.980, side * 0.012, -0.024), (0.640, side * 0.020, -0.036), 0.0055, segs=10))
        metal.append(W.box(f'foot{side}', (0.030, 0.010, 0.008), (0.636, side * 0.021, -0.040), bevel=0.0015))
    # Pistol grip with the double-crescent trigger, trigger guard
    stock.append(W.loft_path('pistol_grip', [(0.320, -0.020, 0.034, 0.028), (0.312, -0.050, 0.038, 0.031), (0.300, -0.090, 0.040, 0.032), (0.290, -0.122, 0.038, 0.030), (0.287, -0.132, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.box('trigger_housing', (0.090, 0.030, 0.026), (0.345, 0, -0.016), bevel=0.003))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0026, math.radians(185), math.radians(355), (0.355, 0, -0.030), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.026), (0.352, 0, -0.044), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # 50-round belt drum (Gurttrommel) on the left of the feed tray, with its carrying handle
    drum = W.lathe('drum', [(0.445, 0), (0.445, 0.050), (0.450, 0.054), (0.520, 0.054), (0.525, 0.050), (0.525, 0)], segs=32)
    drum.rotation_euler.x = 0
    drum.location = (0.0, 0.085, -0.032)
    metal.append(drum)
    metal.append(W.torus_arc('drum_handle', 0.022, 0.0028, 0, math.pi, (0.485, 0.085, 0.022), rot=(0, 0, 0), segs=14, tube=6))
    metal.append(W.box('belt_entry', (0.040, 0.040, 0.020), (0.485, 0.050, 0.008), bevel=0.002))
    bake = W.plain_material('bakelite', (0.020, 0.010, 0.006), rough=0.38)
    steel = W.steel_material('steel', color=(0.032, 0.034, 0.036), rough=0.45, wear=0.4)
    # Sights (line 52 mm above the bore). Rear: the folding tangent leaf on the front of the receiver,
    # raised, with its V notch, slider and catches, on a base with curved cam sides. Front: the folding
    # barleycorn post on its hinge block at the front of the jacket.
    ZS = 0.052
    sights = []
    sights.append(prism('rs_base', [(0.556, 0.0195), (0.604, 0.0195), (0.604, 0.0250), (0.592, 0.0285), (0.562, 0.0285), (0.556, 0.0262)], -0.0115, 0.0115, 'Y', bevel=0.0008))
    for side in (-1, 1):
        y0 = side * 0.0105
        sights.append(prism(f'rs_cam{side}', [(0.574, 0.026), (0.603, 0.026), (0.603, 0.0300)] + [(0.603 - 0.029 * i / 8, 0.0300 + 0.0060 * math.sin(math.pi / 2 * i / 8)) for i in range(1, 9)], min(y0, y0 + side * 0.0018), max(y0, y0 + side * 0.0018), 'Y', bevel=0.0003))
    sights.append(W.cyl('rs_hinge', 0.0024, 0.0200, (0.5725, 0, 0.0290), axis='Y', segs=14))
    sights.append(notch_plate('rs_leaf', 0.5710, 0.0030, 0.0150, 0.0270, ZS, 'V', half=0.0026, depth=0.0024))
    sights.append(prism('rs_slider', [(-0.0088, 0.0330), (0.0088, 0.0330), (0.0088, 0.0385), (-0.0088, 0.0385)], 0.5695, 0.5755, 'X', bevel=0.0005))
    for side in (-1, 1):
        sights.append(W.cyl(f'rs_catch{side}', 0.0018, 0.0022, (0.5725, side * 0.0097, 0.0357), axis='Y', segs=12))
    sights.append(prism('fs_block', [(0.992, 0.0190), (1.016, 0.0190), (1.015, 0.0262), (0.994, 0.0262)], -0.0080, 0.0080, 'Y', bevel=0.0008))
    sights.append(W.cyl('fs_hinge', 0.0024, 0.0175, (1.004, 0, 0.0270), axis='Y', segs=14))
    sights.append(barleycorn('fs_post', 1.004, 0.0035, 0.0042, 0.0262, ZS, shoulder=ZS - 0.0040))
    points = {
        'grip': (0.302, 0, -0.075), 'support': (0.700, 0, -0.030), 'muzzle': (1.214, 0, 0),
        'sight_rear': (0.5725, 0, ZS), 'sight_front': (1.004, 0, ZS), 'ejection': (0.47, 0, -0.03),
    }
    finish('mg34', stock, metal, None, points, bake, steel, size=1024, extra=[('sights', sights, sight_steel())])


# ------------------------------------------------------------------------------------------------
# Browning wz. 28: the Polish light machine gun (licence BAR with pistol grip and bipod)
# ------------------------------------------------------------------------------------------------
def bar28():
    W.reset()
    wood = []
    metal = []
    wood.append(W.loft('butt', [(0.000, 0.004, -0.118, 0.040), (0.010, 0.005, -0.120, 0.043), (0.080, 0.004, -0.100, 0.044), (0.200, 0.000, -0.064, 0.038),
                                (0.270, -0.004, -0.046, 0.034), (0.300, -0.004, -0.044, 0.036)], ring=24, power=2.6))
    metal.append(W.loft('buttplate', [(-0.005, 0.004, -0.118, 0.040), (0.002, 0.0045, -0.119, 0.042)], ring=24, power=2.6))
    wood.append(W.loft_path('pistol_grip', [(0.335, -0.040, 0.034, 0.028), (0.327, -0.066, 0.038, 0.031), (0.315, -0.100, 0.040, 0.032), (0.305, -0.128, 0.037, 0.030), (0.302, -0.137, 0.031, 0.027)], ring=20, power=2.6))
    # Receiver (milled box), trigger group, magazine well and the 20-round magazine
    metal.append(W.box('receiver', (0.265, 0.034, 0.060), (0.430, 0, -0.008), bevel=0.003))
    metal.append(W.box('trigger_group', (0.090, 0.030, 0.026), (0.350, 0, -0.050), bevel=0.003))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.362, 0, -0.060), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.024), (0.360, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    metal.append(W.box('magazine', (0.074, 0.030, 0.105), (0.465, 0, -0.090), bevel=0.002))
    metal.append(W.box('mag_base', (0.078, 0.032, 0.008), (0.465, 0, -0.144), bevel=0.0015))
    metal.append(W.box('ejection_cover', (0.060, 0.004, 0.022), (0.445, -0.018, 0.004), bevel=0.0008))
    metal.append(W.rod('cocking', (0.500, 0.017, -0.010), (0.500, 0.036, -0.010), 0.0045))
    metal.append(W.box('cocking_tip', (0.012, 0.012, 0.010), (0.500, 0.040, -0.010), bevel=0.002))
    # Barrel above a wooden fore-end that covers the gas cylinder; gas block, bipod, flash hider
    metal.append(W.lathe('barrel', [(0.560, 0), (0.560, 0.0150), (0.600, 0.0140), (0.900, 0.0120), (1.060, 0.0108), (1.060, 0)], segs=24))
    wood.append(W.loft('forend', [(0.565, -0.016, -0.052, 0.036), (0.580, -0.012, -0.055, 0.040), (0.800, -0.012, -0.050, 0.038), (0.815, -0.016, -0.046, 0.034)], ring=20, power=2.6))
    metal.append(W.cyl('gas_tube', 0.0085, 0.130, (0.880, 0, -0.030), segs=16))
    metal.append(W.box('gas_block', (0.030, 0.030, 0.056), (0.950, 0, -0.012), bevel=0.003))
    metal.append(W.lathe('flash_hider', [(1.055, 0), (1.055, 0.0135), (1.110, 0.0165), (1.112, 0.0060), (1.100, 0.0055), (1.100, 0)], segs=24))
    metal.append(W.cyl('bipod_clamp', 0.016, 0.020, (1.030, 0, 0), segs=20))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.025, side * 0.012, -0.012), (0.780, side * 0.022, -0.062), 0.005, segs=10))
        metal.append(W.cyl(f'spike{side}', 0.006, 0.026, (0.770, side * 0.022, -0.066), segs=10))
    wood_mat = W.wood_material('wood', base=(0.110, 0.045, 0.017), dark=(0.040, 0.016, 0.006))
    steel = W.steel_material('steel', color=(0.034, 0.036, 0.040), rough=0.42, wear=0.38)
    # Sights (line 50 mm above the bore). Rear: the folding leaf at the back of the receiver, raised: two
    # side bars with a top bar, and the slide with the peep aperture (3.4 mm hole). Front: a flat-topped
    # blade on a tall base on the muzzle, between two protective ears.
    ZS = 0.050
    sights = []
    sights.append(prism('rs_base', [(0.302, 0.0185), (0.342, 0.0185), (0.342, 0.0255), (0.337, 0.0275), (0.307, 0.0275), (0.302, 0.0250)], -0.0125, 0.0125, 'Y', bevel=0.0008))
    sights.append(W.cyl('rs_hinge', 0.0024, 0.0190, (0.3225, 0, 0.0285), axis='Y', segs=14))
    for side in (-1, 1):
        sights.append(W.box(f'rs_bar{side}', (0.0030, 0.0026, 0.0350), (0.3225, side * 0.0058, 0.0445), bevel=0.0003))
    sights.append(W.box('rs_top', (0.0030, 0.0142, 0.0028), (0.3225, 0, 0.0620), bevel=0.0003))
    ring = W.lathe('rs_aperture', [(-0.0016, 0.0017), (-0.0016, 0.0062), (0.0016, 0.0062), (0.0016, 0.0017), (-0.0016, 0.0017)], segs=28, closed=False)
    ring.location = (0.3225, 0, ZS)
    sights.append(ring)
    for side in (-1, 1):
        sights.append(W.box(f'rs_slide{side}', (0.0050, 0.0030, 0.0110), (0.3225, side * 0.0062, ZS), bevel=0.0004))
    sights.append(W.cyl('fs_collar', 0.0132, 0.012, (1.048, 0, 0), segs=24, bevel=0.0005))
    sights.append(prism('fs_tower', [(1.0410, 0.0090), (1.0550, 0.0090), (1.0545, 0.0370), (1.0455, 0.0375), (1.0420, 0.0340)], -0.0046, 0.0046, 'Y', bevel=0.0005))
    sights.append(post('fs_blade', 1.0490, 0.0030, 0.0024, 0.0360, ZS))
    sights.extend(ears('fs_ear', 1.0490, 0.0120, 0.0088, 0.0018, 0.0290, ZS + 0.0025))
    points = {
        'grip': (0.318, 0, -0.085), 'support': (0.700, 0, -0.050), 'muzzle': (1.112, 0, 0),
        'sight_rear': (0.3225, 0, ZS), 'sight_front': (1.049, 0, ZS), 'ejection': (0.445, -0.018, 0.004),
    }
    finish('rkm_wz28', wood, metal, None, points, wood_mat, steel, size=1024, extra=[('sights', sights, sight_steel())])


# ------------------------------------------------------------------------------------------------
# Pistole 08 (Luger): toggle-locked, raked grip with walnut panels
# ------------------------------------------------------------------------------------------------
def p08():
    W.reset()
    metal = []
    grips = []
    # Barrel (round, 102 mm) with the barrel extension (receiver) and front sight
    metal.append(W.lathe('barrel', [(0.075, 0), (0.075, 0.0105), (0.090, 0.0090), (0.205, 0.0078), (0.208, 0.0072), (0.208, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.2085, 0, 0), segs=14))
    metal.append(W.box('receiver', (0.100, 0.0165, 0.020), (0.030, 0, 0.003), bevel=0.0035))
    metal.append(W.box('frame_ears', (0.020, 0.021, 0.022), (-0.052, 0, 0.004), bevel=0.003))
    # Toggle: two links and the knurled finger grips either side
    metal.append(W.box('toggle_front', (0.036, 0.014, 0.011), (0.000, 0, 0.0140), bevel=0.0015))
    metal.append(W.box('toggle_rear', (0.030, 0.014, 0.011), (-0.034, 0, 0.0140), bevel=0.0015))
    metal.append(W.cyl('toggle_pin', 0.0042, 0.019, (-0.019, 0, 0.0140), axis='Y', segs=16))
    for side in (-1, 1):
        metal.append(W.cyl(f'toggle_knob{side}', 0.0085, 0.0085, (-0.028, side * 0.0132, 0.0150), axis='Y', segs=20, bevel=0.0008))
    # Frame, raked grip, trigger guard, trigger, magazine base (wooden knob)
    metal.append(W.box('frame', (0.112, 0.019, 0.016), (0.012, 0, -0.015), bevel=0.003))
    path = [(-0.020, -0.016), (-0.034, -0.045), (-0.050, -0.080), (-0.064, -0.110), (-0.068, -0.120)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.024) for (x, z), d in zip(path, (0.040, 0.042, 0.040, 0.038, 0.034))], ring=20, power=3.2))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.031) for (x, z), d in zip(path[1:-1], (0.036, 0.035, 0.033))], ring=20, power=2.8))
    metal.append(W.torus_arc('trigger_guard', 0.021, 0.0025, math.radians(190), math.radians(350), (0.030, 0, -0.026), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.014), (0.026, 0, -0.032), bevel=0.0012))
    metal.append(W.box('safety', (0.012, 0.004, 0.008), (-0.030, 0.011, -0.010), bevel=0.0008))
    grips.append(W.box('mag_knob', (0.032, 0.022, 0.009), (-0.067, 0, -0.123), bevel=0.002, rot=(0, math.radians(-30), 0)))
    steel = W.steel_material('steel', color=(0.030, 0.032, 0.040), rough=0.28, wear=0.4)
    walnut = W.wood_material('walnut', base=(0.090, 0.036, 0.013), dark=(0.030, 0.011, 0.004))
    # Sights (line 21.5 mm above the bore): the V notch on the rear toggle link, the barleycorn on a
    # dovetailed base at the muzzle.
    ZS = 0.0215
    sights = [notch_plate('rs', -0.0480, 0.0035, 0.0100, 0.0180, ZS, 'V', half=0.0019, depth=0.0017)]
    sights.append(prism('fs_base', [(0.1925, 0.0060), (0.2030, 0.0060), (0.2025, 0.0102), (0.1935, 0.0106)], -0.0034, 0.0034, 'Y', bevel=0.0004))
    sights.append(prism('fs', [(0.1935, 0.0100), (0.2005, 0.0100), (0.1995, ZS - 0.0040), (0.1950, ZS - 0.0040)], -0.0012, 0.0012, 'Y', bevel=0.0001))
    sights.append(barleycorn('fs_tip', 0.1972, 0.0030, 0.0024, ZS - 0.0042, ZS, shoulder=ZS - 0.0022))
    points = {
        'grip': (-0.042, 0, -0.058), 'support': (-0.045, 0.012, -0.068), 'muzzle': (0.208, 0, 0),
        'sight_rear': (-0.0462, 0, ZS), 'sight_front': (0.1972, 0, ZS), 'ejection': (0.020, 0, 0.014),
    }
    finish('p08', grips, metal, None, points, walnut, steel, size=1024, extra=[('sights', sights, sight_steel())])


# ------------------------------------------------------------------------------------------------
# MP 38 submachine gun
# ------------------------------------------------------------------------------------------------
def mp38():
    W.reset()
    metal = []
    grip = []
    # Receiver tube with the MP 38's longitudinal grooves, barrel with the resting bar under the muzzle
    metal.append(W.lathe('receiver', [(0.000, 0), (0.000, 0.0150), (0.010, 0.0185), (0.255, 0.0185), (0.262, 0.0165), (0.300, 0.0160), (0.302, 0)], segs=32))
    for k in range(-2, 3):
        a = math.radians(70 + k * 9)
        metal.append(W.box(f'groove{k}', (0.200, 0.003, 0.0015), (0.135, 0.0186 * math.cos(a), 0.0186 * math.sin(a)), bevel=0.0003, rot=(a - math.pi / 2, 0, 0)))
    metal.append(W.lathe('barrel', [(0.300, 0), (0.300, 0.0105), (0.330, 0.0100), (0.335, 0.0090), (0.515, 0.0090), (0.518, 0.0082), (0.518, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.5185, 0, 0), segs=14))
    metal.append(W.box('rest_bar', (0.090, 0.016, 0.012), (0.470, 0, -0.016), bevel=0.0015))
    # Magazine housing and the long 32-round box magazine
    metal.append(W.box('mag_well', (0.036, 0.028, 0.065), (0.230, 0, -0.045), bevel=0.0015))
    metal.append(W.cyl('well_hole', 0.006, 0.030, (0.230, 0, -0.045), axis='Y', segs=14))
    mag = W.box('magazine', (0.030, 0.024, 0.245), (0.230, 0, -0.180), bevel=0.0018)
    metal.append(mag)
    metal.append(W.box('mag_rib', (0.006, 0.025, 0.200), (0.230, 0, -0.180), bevel=0.0006))
    # Lower frame (Bakelite in the MP 38: phenolic resin), pistol grip, trigger guard
    grip.append(W.loft('frame', [(0.020, -0.012, -0.030, 0.026), (0.040, -0.012, -0.033, 0.028), (0.190, -0.012, -0.033, 0.028), (0.205, -0.012, -0.028, 0.024)], ring=20, power=3.0))
    g = W.loft_path('pistol_grip', [(0.066, -0.026, 0.034, 0.026), (0.060, -0.050, 0.038, 0.030), (0.051, -0.085, 0.040, 0.031), (0.043, -0.118, 0.038, 0.030), (0.040, -0.130, 0.032, 0.026)], ring=20, power=2.8)
    grip.append(g)
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0024, math.radians(190), math.radians(350), (0.105, 0, -0.033), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.020), (0.100, 0, -0.045), bevel=0.001, rot=(0, math.radians(-15), 0)))
    # Folding stock (extended): two steel struts and the butt plate
    for side in (-1, 1):
        metal.append(W.rod(f'strut{side}', (0.010, side * 0.013, -0.028), (-0.290, side * 0.013, -0.036), 0.0045, segs=10))
    metal.append(W.box('butt', (0.012, 0.042, 0.100), (-0.296, 0, -0.068), bevel=0.003))
    metal.append(W.box('stock_hinge', (0.030, 0.034, 0.020), (0.005, 0, -0.030), bevel=0.002))
    # Cocking handle (left side) and the receiver end cap
    metal.append(W.cyl('cocking_stem', 0.0035, 0.024, (0.180, 0.026, 0.002), axis='Y', segs=10))
    metal.append(W.sphere('cocking_knob', 0.0065, (0.180, 0.039, 0.002), segs=12))
    steel = W.steel_material('steel', color=(0.04, 0.042, 0.045), rough=0.42)
    bake = W.plain_material('bakelite', (0.014, 0.006, 0.004), rough=0.34)
    # Sights (line 30 mm above the bore). Rear: the fixed 100 m V-notch leaf on a base on the receiver,
    # with the 200 m flip leaf folded flat in front of it. Front: the barleycorn post on a tall base
    # clamped to the muzzle, under its sheet-steel hood.
    ZS = 0.030
    sights = []
    sights.append(prism('rs_base', [(0.186, 0.0160), (0.216, 0.0160), (0.216, 0.0215), (0.211, 0.0232), (0.190, 0.0232), (0.186, 0.0212)], -0.0085, 0.0085, 'Y', bevel=0.0007))
    sights.append(notch_plate('rs_leaf100', 0.1975, 0.0025, 0.0140, 0.0220, ZS, 'V', half=0.0023, depth=0.0019))
    sights.append(W.cyl('rs_hinge', 0.0016, 0.0150, (0.2015, 0, 0.0242), axis='Y', segs=12))
    sights.append(prism('rs_leaf200', [(0.2015, 0.0232), (0.2140, 0.0232), (0.2140, 0.0252), (0.2015, 0.0255)], -0.0062, 0.0062, 'Y', bevel=0.0003))
    sights.append(W.cyl('fs_collar', 0.0112, 0.016, (0.505, 0, 0), segs=24, bevel=0.0005))
    sights.append(prism('fs_base', [(0.4985, 0.0080), (0.5125, 0.0080), (0.5120, 0.0200), (0.4995, 0.0200)], -0.0068, 0.0068, 'Y', bevel=0.0005))
    sights.append(barleycorn('fs_post', 0.5060, 0.0030, 0.0028, 0.0195, ZS, shoulder=ZS - 0.0028))
    sights.append(hood('fs_hood', 0.5058, 0.0130, 0.0240, 0.0068, 0.0009, 0.0125))
    points = {
        'grip': (0.055, 0, -0.060), 'support': (0.230, 0, -0.090), 'muzzle': (0.520, 0, 0),
        'sight_rear': (0.19875, 0, ZS), 'sight_front': (0.506, 0, ZS), 'ejection': (0.235, -0.019, 0.004),
    }
    bolt = [W.cyl('bolt', 0.010, 0.020, (0.235, 0, 0.0), segs=12)]
    finish('mp38', grip, metal, ('bolt', bolt, steel), points, bake, steel, size=1024, extra=[('sights', sights, sight_steel())])


# ------------------------------------------------------------------------------------------------
# Pistolet maszynowy Mors wz. 39: the Polish 9 x 19 mm submachine gun of Piotr Wilniewczyc and Jan Skrzypinski,
# made at the Panstwowa Fabryka Karabinow (Warsaw). A pilot batch of 36 (some sources about 50) was finished in
# 1939; they went to the 39th Infantry Division's HQ company, the 3rd Rifle Battalion (Rembertow, defence of
# Warsaw) and the parachute school in Bydgoszcz, and were used in September 1939.
# Layout (real sizes): wooden rifle-type stock with a semi-pistol grip and steel butt plate, receiver tube with the
# cocking handle and ejection port on the right, a perforated cooling jacket round the quick-change 300 mm barrel,
# a wooden forward pistol grip under the jacket in which the telescoping support (podporka) is stowed, the box
# magazine inserted from below ahead of the trigger guard, two triggers (front: automatic, rear: single shots) and
# a Mauser-type tangent rear sight (celownik ramieniowo-krzywiznowy). Overall 970 mm (-0.360 .. 0.610).
# Assumptions, where the sources disagree or are silent:
#  - magazine: 24 rounds (most English sources; Polish ones give 25), a straight double-column box with a slight
#    forward curve, inserted from below;
#  - the support is shown stowed (only its foot cap shows under the front grip); some sources call it a folding
#    bipod, the Polish description has a telescoping leg in the front grip;
#  - front sight: barleycorn between protective ears as on the Polish Mausers (no clear photo of a hood);
#  - finish: rust-blued steel and oiled beech, as on the other PFK weapons of the time.
# ------------------------------------------------------------------------------------------------
def mors():
    W.reset()
    wood = []
    metal = []
    # Stock (x, top, bottom, width): the Mauser carbine profile with a shorter butt, the semi-pistol grip behind
    # the triggers, and the fore-end under the receiver tube as far as the magazine housing.
    stock = [
        (-0.360, -0.022, -0.148, 0.040), (-0.352, -0.020, -0.148, 0.043), (-0.310, -0.018, -0.139, 0.045),
        (-0.230, -0.020, -0.116, 0.043), (-0.155, -0.022, -0.094, 0.039), (-0.105, -0.022, -0.081, 0.033),
        (-0.070, -0.020, -0.083, 0.031), (-0.035, -0.016, -0.090, 0.032), (-0.010, -0.012, -0.086, 0.034),
        (0.010, -0.008, -0.064, 0.037), (0.035, -0.006, -0.060, 0.039), (0.150, -0.006, -0.058, 0.040),
        (0.180, -0.006, -0.046, 0.038), (0.192, -0.006, -0.040, 0.036),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    metal.append(W.loft('buttplate', [(-0.365, -0.021, -0.149, 0.041), (-0.358, -0.021, -0.149, 0.0435)], ring=28, power=2.7))
    metal.append(W.torus_arc('swivel_rear', 0.0110, 0.0018, math.radians(180), math.radians(360), (-0.200, 0, -0.121), segs=14, tube=6))
    # Receiver tube (bolt and recoil spring inside), knurled rear cap, the right-hand cocking slot and the
    # ejection port
    metal.append(W.lathe('receiver', [(-0.030, 0), (-0.030, 0.0165), (-0.024, 0.0180), (0.296, 0.0180), (0.300, 0.0170), (0.302, 0)], segs=36))
    metal.append(W.lathe('rear_cap', [(-0.046, 0), (-0.046, 0.0150), (-0.042, 0.0172), (-0.030, 0.0172), (-0.030, 0)], segs=36))
    for k in range(12):
        a = math.radians(k * 30)
        metal.append(W.box(f'knurl{k}', (0.012, 0.0018, 0.0012), (-0.037, 0.0176 * math.cos(a), 0.0176 * math.sin(a)), bevel=0.0002, rot=(a - math.pi / 2, 0, 0)))
    metal.append(W.box('cocking_slot', (0.150, 0.0030, 0.0055), (0.125, -0.0172, 0.003), bevel=0.0004))
    metal.append(W.box('ejection_port', (0.034, 0.0030, 0.0120), (0.272, -0.0172, 0.004), bevel=0.0006))
    # Barrel inside the perforated cooling jacket, the jacket's front cap, the muzzle with its thread collar
    metal.append(W.lathe('barrel', [(0.300, 0), (0.300, 0.0120), (0.330, 0.0110), (0.600, 0.0100), (0.610, 0.0095), (0.610, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.6105, 0, 0), segs=14))
    jacket = W.lathe('jacket', [(0.300, 0.0172), (0.300, 0.0200), (0.306, 0.0205), (0.582, 0.0205), (0.588, 0.0195), (0.588, 0.0172), (0.300, 0.0172)], segs=32, closed=False)
    holes = [(0.372 + i * 0.024, a + (22.5 if i % 2 else 0)) for i in range(8) for a in (0, 45, 90, 135, 180, 225, 270, 315)]
    perforate(jacket, holes, r=0.0042, stretch_x=1.5)
    metal.append(jacket)
    metal.append(W.lathe('jacket_cap', [(0.584, 0.0100), (0.584, 0.0198), (0.592, 0.0190), (0.596, 0.0120), (0.596, 0.0100)], segs=28, closed=False))
    metal.append(W.cyl('jacket_pin', 0.0030, 0.046, (0.312, 0, -0.006), axis='Y', segs=12))  # quick-change barrel pin
    # Forward pistol grip on a clamp under the rear of the jacket; the foot cap of the telescoping support at its base
    metal.append(W.cyl('grip_clamp', 0.0228, 0.032, (0.338, 0, 0), segs=28, bevel=0.0008))
    metal.append(W.box('grip_lug', (0.034, 0.024, 0.016), (0.338, 0, -0.026), bevel=0.0025))
    wood.append(W.loft_path('front_grip', [(0.340, -0.030, 0.034, 0.028), (0.338, -0.050, 0.037, 0.031), (0.334, -0.085, 0.037, 0.031), (0.331, -0.112, 0.035, 0.029), (0.330, -0.120, 0.032, 0.027)], ring=20, power=2.7))
    metal.append(W.cyl('support_cap', 0.0140, 0.010, (0.330, 0, -0.124), axis='Z', segs=20, bevel=0.0012))
    metal.append(W.torus_arc('swivel_front', 0.0100, 0.0018, math.radians(180), math.radians(360), (0.338, 0.024, -0.012), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    # Trigger guard and the two triggers (front: automatic fire, rear: single shots)
    metal.append(W.torus_arc('trigger_guard', 0.028, 0.0028, math.radians(185), math.radians(355), (0.040, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('guard_plate', (0.066, 0.018, 0.004), (0.040, 0, -0.058), bevel=0.0010))
    metal.append(W.box('trigger_auto', (0.005, 0.004, 0.022), (0.048, 0, -0.071), bevel=0.0012, rot=(0, math.radians(-15), 0)))
    metal.append(W.box('trigger_semi', (0.005, 0.004, 0.020), (0.030, 0, -0.070), bevel=0.0012, rot=(0, math.radians(-18), 0)))
    # Magazine housing ahead of the stock, magazine catch
    metal.append(W.box('mag_well', (0.042, 0.032, 0.046), (0.215, 0, -0.028), bevel=0.0020))
    metal.append(W.box('mag_catch', (0.010, 0.012, 0.012), (0.190, 0, -0.050), bevel=0.0012))
    # The magazine (its own node, `magazine`): 24-round double-column box, a slight forward curve, floor plate
    mag = [W.loft_path('mag_body', [(0.215, -0.044, 0.034, 0.024), (0.216, -0.100, 0.034, 0.024), (0.220, -0.160, 0.034, 0.024), (0.226, -0.212, 0.034, 0.024)], ring=20, power=6.0)]
    mag.append(W.box('mag_floor', (0.040, 0.028, 0.006), (0.226, 0, -0.214), bevel=0.0015, rot=(0, math.radians(-6), 0)))
    for k in range(2):
        mag.append(W.box(f'mag_rib{k}', (0.004, 0.0250, 0.120), (0.204 + k * 0.024, 0, -0.130), bevel=0.0005, rot=(0, math.radians(-3), 0)))
    # Cocking handle (the moving `bolt` node): stem and knob out of the slot on the right, bolt forward
    bolt = [W.rod('cocking_stem', (0.180, -0.012, 0.003), (0.180, -0.030, 0.003), 0.0035, segs=10),
            W.cyl('cocking_knob', 0.0075, 0.010, (0.180, -0.035, 0.003), axis='Y', segs=24, bevel=0.0018)]
    # Finishes (PBR): rust-blued steel, oiled beech stock and grip, a separate blued magazine
    wood_mat = P.gun_wood('wood', light=(0.32, 0.155, 0.060), dark=(0.095, 0.040, 0.014), finish=0.64)
    steel = P.blued_steel('steel', blue=(0.046, 0.050, 0.062), wear=1.0)
    mag_steel = P.blued_steel('mag_steel', blue=(0.044, 0.047, 0.056), wear=1.2, rough=0.6)
    # Sights, line 40 mm above the bore (22 mm over the receiver tube, so that from the cheek the tube stays under
    # the notch instead of filling the view; the exact height is not documented). Rear: the tangent leaf
    # (graduated to 500 m, assumed; the Polish description calls it the carbine pattern with its own scale) on
    # the front of the receiver, ahead of the magazine. Front: barleycorn between ears on a saddle at the front
    # of the jacket.
    ZS = 0.0400
    xr = 0.232
    sights = tangent_rear(xr, ZS, 0.0180)
    # The tall sight line puts the leaf high over the tube: a solid base block fills the space between the cheeks.
    sights.append(prism('rs_base', [(-0.0076, 0.0150), (0.0076, 0.0150), (0.0076, ZS - 0.0090), (-0.0076, ZS - 0.0090)], xr + 0.004, xr + 0.066, 'X', bevel=0.0006))
    xfs = 0.574
    sights += mauser_front(xfs, ZS, 0.0205, 'ears')
    points = {
        'grip': (-0.002, 0, -0.050), 'support': (0.336, 0, -0.068), 'muzzle': (0.611, 0, 0),
        'sight_rear': (xr + 0.0013, 0, ZS), 'sight_front': (xfs, 0, ZS), 'ejection': (0.272, -0.019, 0.004),
        'mag': (0.218, 0, -0.130),
    }
    finish('mors_wz39', wood, metal, ('bolt', bolt, steel), points, wood_mat, steel, baker=P.bake,
           extra=[('sights', sights, P.blued_steel('sight_steel', blue=(0.060, 0.063, 0.072), wear=1.4, rough=0.5)), ('magazine', mag, mag_steel)])


# ------------------------------------------------------------------------------------------------
# Vis wz. 35 pistol
# ------------------------------------------------------------------------------------------------
def vis():
    W.reset()
    metal = []
    grips = []
    # Slide with rear serrations, barrel bushing, sights
    slide = W.box('slide', (0.205, 0.0215, 0.028), (0.102, 0, 0.012), bevel=0.0025)
    metal.append(slide)
    for k in range(9):
        metal.append(W.box(f'serr{k}', (0.0018, 0.0222, 0.020), (0.012 + k * 0.0042, 0, 0.012), bevel=0.0003))
    metal.append(W.cyl('bushing', 0.0098, 0.012, (0.203, 0, 0.006), segs=20))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.2095, 0, 0.006), segs=14))
    # Frame, dust cover, trigger guard, trigger, hammer, decocking lever, magazine base
    metal.append(W.box('frame', (0.150, 0.020, 0.014), (0.085, 0, -0.008), bevel=0.0015))
    path = [(0.030, -0.010), (0.022, -0.040), (0.012, -0.075), (0.002, -0.108), (-0.001, -0.118)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.024) for (x, z), d in zip(path, (0.040, 0.040, 0.038, 0.036, 0.034))], ring=20, power=3.4))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.031) for (x, z), d in zip(path[1:-1], (0.034, 0.033, 0.031))], ring=20, power=3.0))
    metal.append(W.torus_arc('trigger_guard', 0.021, 0.0025, math.radians(190), math.radians(350), (0.078, 0, -0.016), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.006, 0.014), (0.072, 0, -0.022), bevel=0.0012))
    hammer = W.box('hammer', (0.010, 0.008, 0.016), (-0.003, 0, 0.0160), bevel=0.0015, rot=(0, math.radians(20), 0))
    metal.append(hammer)
    metal.append(W.box('lever', (0.022, 0.003, 0.006), (0.020, 0.012, 0.010), bevel=0.0008))
    metal.append(W.box('mag_base', (0.036, 0.026, 0.006), (-0.001, 0, -0.121), bevel=0.0015, rot=(0, math.radians(16), 0)))
    steel = W.steel_material('steel', color=(0.035, 0.037, 0.042), rough=0.30, wear=0.45)
    ebonite = W.plain_material('ebonite', (0.012, 0.011, 0.010), rough=0.5)
    # Sights (line 30.5 mm above the bore): a dovetailed rear sight with a square notch on the back of
    # the slide and the half-moon front blade on the slide near the muzzle.
    ZS = 0.0305
    sights = [notch_plate('rs', 0.0060, 0.0085, 0.0125, 0.0252, ZS, 'square', half=0.0018, depth=0.0021, bevel=0.0002)]
    sights.append(prism('rs_dovetail', [(-0.0068, 0.0252), (0.0068, 0.0252), (0.0058, 0.0262), (-0.0058, 0.0262)], 0.0060, 0.0145, 'X'))
    sights.append(prism('fs', [(0.1865, 0.0255), (0.1995, 0.0255), (0.1990, 0.0285), (0.1965, ZS), (0.1905, ZS), (0.1875, 0.0272)], -0.00125, 0.00125, 'Y', bevel=0.0001))
    points = {
        'grip': (0.002, 0, -0.050), 'support': (0.000, 0.012, -0.060), 'muzzle': (0.210, 0, 0.006),
        'sight_rear': (0.0102, 0, ZS), 'sight_front': (0.1935, 0, ZS), 'ejection': (0.120, -0.011, 0.020),
    }
    finish('vis_wz35', grips, metal, None, points, ebonite, steel, size=1024, extra=[('sights', sights, sight_steel())])


def muzzle_brake(name, x0, x1, r_out, r_in, rows, angles, hole_r, stretch_x=1.0):
    """Cylindrical muzzle brake: a thick tube (solid ring section) with radial ports cut through its walls,
    rows at the given x positions, each port pair through both walls at the given angles about the bore."""
    tube = W.lathe(name, [(x0, r_in), (x0, r_out), (x1, r_out), (x1, r_in), (x0, r_in)], segs=28, closed=False)
    # one pass per angle: cutters at different angles cross on the axis, and a self-intersecting cutter mesh
    # makes the exact boolean keep the cutters instead of the tube
    for a in angles:
        perforate(tube, [(x, a) for x in rows], r=hole_r, stretch_x=stretch_x)
    return tube


# ------------------------------------------------------------------------------------------------
# Karabin przeciwpancerny wz. 35 ("Ur"): the Polish anti-tank rifle, 7.92 x 107 mm DS. A lengthened Mauser
# action with a straight bolt handle and a big knob, a four-round box magazine under the receiver, a one-piece
# beech stock with a semi-pistol grip and a short forend, the long thin 1200 mm barrel with the big cylindrical
# muzzle brake, a folding bipod clamped on the barrel ahead of the forend (folded back along it) and fixed sights
# set for 300 m: a V notch on a block clamped to the barrel ahead of the receiver and a barleycorn between two
# protective ears behind the brake. Overall length 1.76 m.
# ------------------------------------------------------------------------------------------------
def ur():
    W.reset()
    wood = []
    metal = []
    # Stock (x, top, bottom, width): butt, semi-pistol grip and wrist, the action bed and the short forend
    stock = [
        (0.000, -0.018, -0.152, 0.042), (0.010, -0.016, -0.153, 0.045), (0.070, -0.014, -0.140, 0.047),
        (0.160, -0.016, -0.114, 0.045), (0.250, -0.020, -0.090, 0.040), (0.310, -0.021, -0.080, 0.034),
        (0.345, -0.019, -0.084, 0.031), (0.380, -0.015, -0.094, 0.032), (0.405, -0.011, -0.088, 0.036),
        (0.425, -0.008, -0.068, 0.039), (0.450, -0.007, -0.066, 0.040), (0.640, -0.007, -0.064, 0.041),
        (0.670, -0.006, -0.050, 0.038), (0.740, -0.005, -0.042, 0.036), (0.880, -0.004, -0.036, 0.034),
        (0.975, -0.004, -0.032, 0.032), (0.990, -0.005, -0.028, 0.029),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    hg = W.loft('handguard', [(0.700, 0.0150, 0.004, 0.027), (0.720, 0.0158, 0.004, 0.029), (0.930, 0.0145, 0.004, 0.028), (0.950, 0.0138, 0.004, 0.026)], ring=20, power=2.2)
    W.add_mods(hg, subsurf=1)
    wood.append(hg)
    # Long thin barrel (1200 mm from the chamber at 0.52) and the lengthened Mauser receiver
    metal.append(W.lathe('barrel', [(0.640, 0), (0.640, 0.0165), (0.672, 0.0165), (0.680, 0.0148), (0.800, 0.0136), (1.000, 0.0124),
                                    (1.300, 0.0114), (1.560, 0.0106), (1.672, 0.0102), (1.672, 0)], segs=40))
    metal.append(W.lathe('receiver', [(0.420, 0), (0.420, 0.0160), (0.452, 0.0168), (0.456, 0.0158), (0.588, 0.0158),
                                      (0.592, 0.0186), (0.642, 0.0186), (0.644, 0)], segs=44))
    metal.append(prism('clip_guide', [(-0.0118, 0.0128), (0.0118, 0.0128), (0.0118, 0.0180), (0.0104, 0.0198), (0.0056, 0.0198), (0.0052, 0.0158),
                                      (-0.0052, 0.0158), (-0.0056, 0.0198), (-0.0104, 0.0198), (-0.0118, 0.0180)], 0.429, 0.441, 'X', bevel=0.0005))
    # Muzzle brake: a cylinder 95 mm long with three rows of four ports
    metal.append(muzzle_brake('brake', 1.665, 1.760, 0.0185, 0.0060, (1.690, 1.712, 1.734), (60, 120), 0.0050, stretch_x=1.4))
    # Barrel band at the forend tip with the front sling swivel, nose of the forend
    metal.append(W.loft('band', [(0.955, 0.0168, -0.034, 0.033), (0.960, 0.0172, -0.0345, 0.0340), (0.982, 0.0172, -0.0345, 0.0340), (0.987, 0.0168, -0.034, 0.033)], ring=24, power=2.4))
    metal.append(W.torus_arc('swivel_front', 0.0100, 0.0018, math.radians(180), math.radians(360), (0.971, 0, -0.036), rot=(0, 0, 0), segs=14, tube=6))
    # Four-round box magazine under the receiver, ahead of the trigger guard; magazine catch
    metal.append(W.box('magazine', (0.112, 0.030, 0.058), (0.560, 0, -0.082), bevel=0.0020))
    metal.append(W.box('mag_floor', (0.116, 0.032, 0.006), (0.560, 0, -0.112), bevel=0.0015))
    metal.append(W.box('mag_catch', (0.010, 0.014, 0.012), (0.500, 0, -0.066), bevel=0.0012))
    # Trigger guard, trigger, guard screws
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.452, 0, -0.064), segs=22, tube=8))
    metal.append(W.box('guard_plate', (0.060, 0.018, 0.004), (0.452, 0, -0.064), bevel=0.0010))
    metal.append(W.box('trigger', (0.005, 0.004, 0.024), (0.449, 0, -0.077), bevel=0.0012, rot=(0, math.radians(-18), 0)))
    # Butt plate and rear swivel
    metal.append(W.loft('buttplate', [(-0.005, -0.017, -0.153, 0.043), (0.003, -0.017, -0.153, 0.0455)], ring=28, power=2.7))
    metal.append(W.torus_arc('swivel_rear', 0.0110, 0.0018, math.radians(180), math.radians(360), (0.180, 0, -0.112), segs=14, tube=6))
    # Folding bipod: clamp on the barrel ahead of the forend, yoke, two tubular legs folded back under the forend
    # with their spiked feet, and the spring catch that holds them
    metal.append(W.cyl('bipod_clamp', 0.0180, 0.026, (1.020, 0, 0), segs=24, bevel=0.0008))
    metal.append(W.box('bipod_yoke', (0.026, 0.040, 0.016), (1.020, 0, -0.022), bevel=0.0025))
    for side in (-1, 1):
        metal.append(W.rod(f'bipod_pivot{side}', (1.020, side * 0.019, -0.024), (1.020, side * 0.027, -0.024), 0.0050, segs=12))  # (W.cyl about Y faces inward)
        metal.append(W.rod(f'bipod_leg{side}', (1.016, side * 0.024, -0.028), (0.690, side * 0.024, -0.046), 0.0060, segs=12))
        metal.append(W.rod(f'bipod_foot{side}', (0.690, side * 0.024, -0.046), (0.668, side * 0.024, -0.048), 0.0030, segs=8))
        metal.append(W.box(f'bipod_pad{side}', (0.016, 0.012, 0.004), (0.700, side * 0.024, -0.052), bevel=0.0012))
    metal.append(W.box('bipod_catch', (0.018, 0.050, 0.004), (0.720, 0, -0.044), bevel=0.0010))
    # Bolt: body, shroud and cocking piece with the flag safety (turned to fire), straight handle with a big knob
    bolt = [
        W.cyl('bolt_body', 0.0100, 0.140, (0.486, 0, 0.0035), segs=20),
        W.lathe('shroud', [(0.360, 0), (0.360, 0.0086), (0.372, 0.0118), (0.420, 0.0118), (0.422, 0)], segs=36),
        W.cyl('safety_hub', 0.0044, 0.010, (0.386, 0, 0.0106), segs=14),
        prism('safety', [(0.3815, 0.0030), (0.3905, 0.0030), (0.3905, 0.0155)] + [(0.386 + 0.0045 * math.cos(math.radians(a)), 0.0155 + 0.0045 * math.sin(math.radians(a))) for a in range(15, 180, 15)] + [(0.3815, 0.0155)],
              0.0098, 0.0126, 'Z', bevel=0.0006),
        W.rod('bolt_root', (0.432, -0.004, 0.006), (0.432, -0.032, 0.004), 0.0056),
        W.rod('bolt_stem', (0.432, -0.032, 0.004), (0.430, -0.066, 0.000), 0.0048),
        W.sphere('bolt_knob', 0.0125, (0.430, -0.075, -0.001), segs=18),
    ]
    # Finishes (PBR, pbr.py): the stock is oiled walnut-toned beech (Polish arsenal stocks were beech or walnut,
    # oiled), the metal rust-blued, the bolt left bright as on all Polish Mausers.
    wood_mat = P.gun_wood('wood', light=(0.30, 0.140, 0.055), dark=(0.085, 0.036, 0.013), finish=0.64)
    steel = P.blued_steel('steel', blue=(0.046, 0.050, 0.062), wear=1.0)
    bolt_steel = P.bright_steel('bolt_steel')
    # Sights, line 25 mm above the bore. Rear: fixed (300 m) V notch blade on a block clamped on the barrel just
    # ahead of the receiver ring. Front: barleycorn on a dovetailed saddle between two ears, behind the brake.
    ZS = 0.0250
    xr = 0.686
    sights = [W.cyl('rs_collar', 0.0168, 0.026, (xr + 0.012, 0, 0), segs=28, bevel=0.0006)]
    sights.append(prism('rs_block', [(xr - 0.001, 0.0138), (xr + 0.026, 0.0138), (xr + 0.026, ZS - 0.0072), (xr + 0.018, ZS - 0.0058), (xr - 0.001, ZS - 0.0058)], -0.0085, 0.0085, 'Y', bevel=0.0006))
    sights.append(notch_plate('rs_notch', xr, 0.0030, 0.0170, ZS - 0.0062, ZS, 'V', half=0.0027, depth=0.0021))
    xfs = 1.648
    sights += mauser_front(xfs, ZS, 0.0104, 'ears')
    points = {
        'grip': (0.392, 0, -0.052), 'support': (0.800, 0, -0.022), 'muzzle': (1.760, 0, 0),
        'sight_rear': (xr + 0.0015, 0, ZS), 'sight_front': (xfs, 0, ZS), 'ejection': (0.540, -0.018, 0.014),
    }
    finish('kb_ppanc_wz35', wood, metal, ('bolt', bolt, steel), points, wood_mat, steel, baker=P.bake, moving_mat=bolt_steel,
           extra=[('sights', sights, P.blued_steel('sight_steel', blue=(0.060, 0.063, 0.072), wear=1.4, rough=0.5))])


# ------------------------------------------------------------------------------------------------
# Panzerbuechse 38: the German single-shot anti-tank rifle, 7.92 x 94 mm Patrone 318. A square receiver with the
# vertically sliding breech block (opened by the recoil of the barrel, which slides back in its sleeve), the
# pistol grip with the trigger under it, a tubular stock folding to the right with the rubber-padded shoulder
# piece, the barrel sleeve with the carrying handle on top and the bipod at its front (legs folded forward under
# the barrel), the 1085 mm barrel with its muzzle brake, a cartridge box (Patronenkasten) clipped to each side of
# the receiver, and fixed sights: a V notch on the sleeve, a hooded blade behind the brake. Length 1.615 m.
# ------------------------------------------------------------------------------------------------
def pzb38():
    W.reset()
    grip = []
    metal = []
    rubber = []
    # Receiver: square box with a chamfered top, the breech housing below it and the rear cap with the stock hinge
    metal.append(prism('receiver', [(-0.026, -0.044), (0.026, -0.044), (0.027, 0.014), (0.019, 0.026), (-0.019, 0.026), (-0.027, 0.014)], 0.330, 0.620, 'X', bevel=0.0020))
    metal.append(W.box('breech_housing', (0.120, 0.050, 0.040), (0.500, 0, -0.058), bevel=0.0030))
    metal.append(W.box('rear_cap', (0.020, 0.060, 0.074), (0.330, 0, -0.008), bevel=0.0035))
    metal.append(W.cyl('stock_hinge', 0.0090, 0.080, (0.322, -0.022, -0.008), axis='Z', segs=16))
    # Breech operating (cocking) handle on the right of the receiver, ahead of the cartridge box
    metal.append(W.rod('breech_lever', (0.590, -0.027, 0.004), (0.600, -0.040, 0.002), 0.0045, segs=10))
    metal.append(W.sphere('breech_knob', 0.0080, (0.602, -0.044, 0.002), segs=14))
    # Pistol grip under the receiver (Bakelite), trigger guard and trigger
    grip.append(W.loft_path('pistol_grip', [(0.420, -0.072, 0.036, 0.030), (0.410, -0.098, 0.040, 0.032), (0.398, -0.135, 0.041, 0.033), (0.389, -0.165, 0.038, 0.031), (0.386, -0.175, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.box('grip_frame', (0.070, 0.030, 0.016), (0.430, 0, -0.068), bevel=0.0025))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.455, 0, -0.076), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.024), (0.452, 0, -0.089), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # Folding tubular stock (unfolded): upper and lower tubes from the rear cap to the shoulder piece, a cross
    # brace, and the curved steel shoulder piece with its rubber pad
    metal.append(W.rod('stock_upper', (0.322, 0, 0.012), (0.040, 0, 0.002), 0.0090, segs=14))
    metal.append(W.rod('stock_lower', (0.322, 0, -0.030), (0.040, 0, -0.096), 0.0085, segs=14))
    metal.append(W.rod('stock_brace', (0.170, 0, 0.007), (0.190, 0, -0.064), 0.0055, segs=10))
    metal.append(W.loft('shoulder_piece', [(0.026, 0.024, -0.128, 0.050), (0.042, 0.020, -0.122, 0.046)], ring=24, power=3.0))
    rubber.append(W.loft('butt_pad', [(-0.004, 0.026, -0.132, 0.054), (0.002, 0.028, -0.134, 0.058), (0.026, 0.026, -0.130, 0.054)], ring=24, power=3.0))
    # Barrel sleeve ahead of the receiver (the barrel recoils in it), carrying handle on top at the balance
    metal.append(W.lathe('sleeve', [(0.618, 0), (0.618, 0.0270), (0.630, 0.0285), (0.900, 0.0285), (0.912, 0.0265), (0.912, 0)], segs=36))
    # (the handle folds down flat against the left of the sleeve, clear of the sight line)
    metal.append(W.box('handle_base', (0.050, 0.012, 0.016), (0.735, 0.026, 0.016), bevel=0.0020))
    metal.append(W.torus_arc('carry_handle', 0.038, 0.0050, math.radians(0), math.radians(180), (0.735, 0.022, 0.016), rot=(math.radians(-90), 0, 0), segs=16, tube=10))
    # Barrel (1085 mm from the chamber at 0.48) and the muzzle brake
    metal.append(W.lathe('barrel', [(0.905, 0), (0.905, 0.0150), (0.940, 0.0142), (1.200, 0.0128), (1.450, 0.0118), (1.540, 0.0114), (1.540, 0)], segs=36))
    metal.append(muzzle_brake('brake', 1.530, 1.615, 0.0200, 0.0062, (1.556, 1.586), (90,), 0.0068, stretch_x=1.6))
    # Bipod at the front of the sleeve: clamp, yoke and the two legs folded forward under the barrel
    metal.append(W.cyl('bipod_clamp', 0.0310, 0.030, (0.895, 0, 0), segs=28, bevel=0.0008))
    metal.append(W.box('bipod_yoke', (0.030, 0.050, 0.018), (0.900, 0, -0.035), bevel=0.0030))
    for side in (-1, 1):
        metal.append(W.rod(f'bipod_pivot{side}', (0.905, side * 0.024, -0.038), (0.905, side * 0.034, -0.038), 0.0060, segs=12))
        metal.append(W.rod(f'bipod_leg{side}', (0.910, side * 0.028, -0.042), (1.260, side * 0.020, -0.028), 0.0065, segs=12))
        metal.append(W.box(f'bipod_foot{side}', (0.034, 0.014, 0.010), (1.272, side * 0.020, -0.028), bevel=0.0020))
    metal.append(W.box('leg_clip', (0.012, 0.054, 0.010), (1.240, 0, -0.026), bevel=0.0015))
    # Cartridge boxes either side of the receiver on their brackets
    for side in (-1, 1):
        y = side * 0.052
        # hung low on the receiver sides: from the eye they stay below the receiver top, out of the sight picture
        metal.append(W.box(f'ammo_box{side}', (0.140, 0.040, 0.070), (0.505, y, -0.046), bevel=0.0030))
        metal.append(W.box(f'ammo_lid{side}', (0.144, 0.043, 0.008), (0.505, y, -0.009), bevel=0.0020))
        metal.append(W.box(f'ammo_bracket{side}', (0.100, 0.012, 0.030), (0.505, side * 0.029, -0.030), bevel=0.0015))
        metal.append(W.box(f'ammo_catch{side}', (0.016, 0.006, 0.020), (0.505, side * 0.0735, -0.022), bevel=0.0010))
    # Sling swivels
    metal.append(W.torus_arc('swivel_front', 0.0110, 0.0020, math.radians(180), math.radians(360), (0.860, 0, -0.030), segs=14, tube=6))
    metal.append(W.torus_arc('swivel_rear', 0.0110, 0.0020, math.radians(180), math.radians(360), (0.200, 0, -0.064), segs=14, tube=6))
    # Finishes (PBR, pbr.py): blued steel with a matter, sand-blasted look on the pressed receiver and sleeve,
    # a brown phenolic (Bakelite) pistol grip, the black rubber butt pad.
    steel = P.blued_steel('steel', blue=(0.048, 0.050, 0.056), wear=0.8, rough=0.58, matte=True)
    bake = P.bakelite('bakelite', (0.032, 0.015, 0.008))
    rub = P.rubber('rubber')
    # Sights, line 45 mm above the bore. Rear: fixed V-notch blade on a block on the front of the sleeve. Front: a
    # blade on a tall tower clamped on the barrel behind the brake, under a sheet-steel hood.
    ZS = 0.0450
    xr = 0.640
    sights = [prism('rs_block', [(xr - 0.002, 0.0260), (xr + 0.034, 0.0260), (xr + 0.034, ZS - 0.0110), (xr + 0.024, ZS - 0.0085), (xr - 0.002, ZS - 0.0085)], -0.0100, 0.0100, 'Y', bevel=0.0007)]
    sights.append(notch_plate('rs_notch', xr, 0.0032, 0.0180, ZS - 0.0090, ZS, 'V', half=0.0028, depth=0.0022))
    xfs = 1.505
    sights.append(W.cyl('fs_collar', 0.0140, 0.020, (xfs, 0, 0), segs=24, bevel=0.0005))
    sights.append(prism('fs_tower', [(xfs - 0.010, 0.0100), (xfs + 0.010, 0.0100), (xfs + 0.008, ZS - 0.0080), (xfs + 0.003, ZS - 0.0062), (xfs - 0.006, ZS - 0.0062), (xfs - 0.009, ZS - 0.0085)], -0.0050, 0.0050, 'Y', bevel=0.0005))
    sights.append(post('fs_blade', xfs, 0.0030, 0.0022, ZS - 0.0068, ZS))
    sights.append(hood('fs_hood', xfs, 0.0160, ZS - 0.0030, 0.0072, 0.0009, ZS - 0.0110))
    points = {
        'grip': (0.402, 0, -0.112), 'support': (0.760, 0, -0.034), 'muzzle': (1.615, 0, 0),
        'sight_rear': (xr + 0.0016, 0, ZS), 'sight_front': (xfs, 0, ZS), 'ejection': (0.500, -0.028, -0.080),
    }
    finish('pzb38', grip, metal, None, points, bake, steel, size=1024, baker=P.bake,
           extra=[('sights', sights, P.blued_steel('sight_steel', blue=(0.060, 0.063, 0.072), wear=1.4, rough=0.5)), ('rubber', rubber, rub)])


# ------------------------------------------------------------------------------------------------
# Anti-tank grenade bundles (1939): the German geballte Ladung and the Polish wiazka granatow.
# Built along +X like the weapons (handle towards -X, heads towards +X), real sizes in metres.
# ------------------------------------------------------------------------------------------------
def wire_band(name, centers, r, x, tube=0.0016, arc_steps=6, segs=8):
    """A tight wire loop around a ring of round bodies (circles of radius r at the (y, z) centres,
    counter-clockwise), at station x: arcs over each body, straight runs across the gaps."""
    pts = []
    n = len(centers)
    for i in range(n):
        cy, cz = centers[i]
        py, pz = centers[i - 1]
        ny, nz = centers[(i + 1) % n]
        # outward normals of the incoming and outgoing straight runs
        a0 = math.atan2(cz - pz, cy - py) - math.pi / 2
        a1 = math.atan2(nz - cz, ny - cy) - math.pi / 2
        while a1 < a0:
            a1 += 2 * math.pi
        for k in range(arc_steps + 1):
            a = a0 + (a1 - a0) * k / arc_steps
            pts.append(Vector((x, cy + (r + tube) * math.cos(a), cz + (r + tube) * math.sin(a))))
    import bmesh
    bm = bmesh.new()
    rings = []
    m = len(pts)
    for i, p in enumerate(pts):
        t = (pts[(i + 1) % m] - pts[i - 1]).normalized()
        u = Vector((1, 0, 0))
        v = t.cross(u).normalized()
        ring = [bm.verts.new(p + (u * math.cos(2 * math.pi * k / segs) + v * math.sin(2 * math.pi * k / segs)) * tube) for k in range(segs)]
        rings.append(ring)
    for i in range(m):
        r0, r1 = rings[i], rings[(i + 1) % m]
        for k in range(segs):
            j = (k + 1) % segs
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def finish_charge(name, groups, points, size=512):
    """Join each material group, bake it and export (small thrown item: no LOD)."""
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        W.bake_material(ob, size=size, name=f'{name}_{label}')
        objs.append(ob)
    empties = [W.empty(k, v) for k, v in points.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, f'{name}.glb'), objs + empties)
    print('EXPORTED', name, sum(len(o.data.polygons) for o in objs), 'faces')


def stg24_head(name, y, z, socket=True):
    """Stielhandgranate 24 head: sheet-steel can 70 mm across and 76 mm long, filled with about 170 g of
    TNT; the threaded socket for the handle (and detonator) at its base."""
    can = W.lathe(name, [(0, 0), (0, 0.0300), (0.003, 0.0345), (0.006, 0.0350), (0.0705, 0.0350), (0.0735, 0.0340),
                         (0.0760, 0.0300), (0.0760, 0)], segs=28)
    can.location = (0, y, z)
    parts = [can]
    # rolled seam bead round the can and the filling plug on top
    parts.append(W.lathe(f'{name}_seam', [(0.0095, 0), (0.0095, 0.0357), (0.0125, 0.0357), (0.0125, 0)], segs=28))
    parts[-1].location = (0, y, z)
    parts.append(W.cyl(f'{name}_plug', 0.0085, 0.0025, (0.0768, y, z), segs=16))
    steel = []
    if socket:
        steel.append(W.cyl(f'{name}_socket', 0.0130, 0.0110, (-0.0050, y, z), segs=18))
    return parts, steel


def geballte_ladung():
    """Geballte Ladung: six Stg 24 heads (handles unscrewed) wired round a complete stick grenade.
    About 3 kg with some 1.2 kg of TNT; thrown short onto the engine deck or under a track."""
    W.reset()
    paint, steel, wood = [], [], []
    p, s = stg24_head('head_c', 0, 0, socket=False)
    paint += p
    steel += s
    R = 0.0710
    centers = []
    for i in range(6):
        a = math.radians(60 * i + 30)
        y, z = R * math.cos(a), R * math.sin(a)
        centers.append((y, z))
        p, s = stg24_head(f'head{i}', y, z)
        paint += p
        steel += s
    # Handle of the central grenade: beech, 32 mm across, the steel collar at the head and the screw
    # cap over the pull cord at the far end.
    wood.append(W.lathe('handle', [(-0.268, 0), (-0.268, 0.0148), (-0.010, 0.0152), (-0.010, 0)], segs=20))
    steel.append(W.lathe('collar', [(-0.020, 0), (-0.020, 0.0165), (-0.004, 0.0172), (0.000, 0.0150), (0.000, 0)], segs=20))
    steel.append(W.lathe('cap', [(-0.291, 0), (-0.291, 0.0150), (-0.288, 0.0168), (-0.268, 0.0168), (-0.266, 0.0150), (-0.266, 0)], segs=20))
    # Belt hook (Koppelhaken) on the side of one outer head
    steel.append(W.box('hook', (0.050, 0.004, 0.010), (0.038, centers[0][0] * 1.52, centers[0][1] * 1.52), bevel=0.001,
                       rot=(math.radians(30), 0, 0)))
    # Two bands of binding wire round the bundle
    steel.append(wire_band('wire_a', centers, 0.0350, 0.018))
    steel.append(wire_band('wire_b', centers, 0.0350, 0.058))
    feldgrau = W.paint_material('feldgrau', (0.040, 0.047, 0.036), rough=0.6, dirt=0.3)
    beech = W.wood_material('beech', base=(0.42, 0.29, 0.16), dark=(0.24, 0.15, 0.07), finish=0.6)
    metal = W.steel_material('steel', color=(0.06, 0.062, 0.065), rough=0.45, wear=0.4)
    points = {'grip': (-0.200, 0, 0), 'center': (0.0, 0, 0)}
    finish_charge('geballte_ladung', [('paint', paint, feldgrau), ('wood', wood, beech), ('metal', steel, metal)], points)


def wz33_body(name, x0, y, z):
    """Granat obronny wz. 33: cast-iron egg about 55 mm across and 88 mm tall."""
    prof = [(0, 0), (0.003, 0.012), (0.010, 0.021), (0.022, 0.0265), (0.040, 0.0275), (0.058, 0.0262), (0.071, 0.0215),
            (0.080, 0.0150), (0.086, 0.0105), (0.088, 0.0100), (0.088, 0)]
    ob = W.lathe(name, prof, segs=24)
    ob.location = (x0, y, z)
    seam = W.lathe(f'{name}_seam', [(0.039, 0), (0.039, 0.0281), (0.042, 0.0281), (0.042, 0)], segs=24)
    seam.location = (x0, y, z)
    return [ob, seam]


def wiazka_wz33():
    """Polish wiazka granatow: four wz. 33 bodies with their fuse wells plugged, wired round a fifth
    complete grenade whose fuse fires the bundle. About 3 kg; the pioneers' answer to a tank in 1939."""
    W.reset()
    paint, steel = [], []
    xc = 0.016  # the central grenade stands proud so its fuse is clear of the others
    paint += wz33_body('body_c', xc, 0, 0)
    R = 0.0560
    centers = []
    for i in range(4):
        a = math.radians(90 * i + 45)
        y, z = R * math.cos(a), R * math.sin(a)
        centers.append((y, z))
        paint += wz33_body(f'body{i}', 0, y, z)
        steel.append(W.cyl(f'plug{i}', 0.0090, 0.0050, (0.0905, y, z), segs=16))
    # Fuse of the central grenade: threaded neck, fuse body, striker housing, the lever (spoon) running
    # down the side and the safety pin with its ring.
    top = xc + 0.088
    steel.append(W.cyl('fuse_neck', 0.0110, 0.0060, (top + 0.003, 0, 0), segs=18))
    steel.append(W.lathe('fuse', [(top + 0.006, 0), (top + 0.006, 0.0095), (top + 0.028, 0.0090), (top + 0.031, 0.0060), (top + 0.031, 0)], segs=18))
    steel.append(W.box('lever_top', (0.006, 0.014, 0.003), (top + 0.031, 0, 0.012), bevel=0.0006))
    steel.append(W.box('lever', (0.052, 0.012, 0.0025), (top - 0.014, 0, 0.0185), bevel=0.0006, rot=(0, math.radians(14), 0)))
    steel.append(W.cyl('pin', 0.0012, 0.030, (top + 0.020, 0, 0), axis='Y', segs=8))
    steel.append(W.torus_arc('ring', 0.012, 0.0013, 0, 2 * math.pi, (top + 0.020, 0.027, 0), rot=(0, 0, 0), segs=20, tube=6))
    steel.append(wire_band('wire_a', centers, 0.0270, 0.026))
    steel.append(wire_band('wire_b', centers, 0.0270, 0.060))
    olive = W.paint_material('olive', (0.048, 0.054, 0.024), rough=0.62, dirt=0.35)
    metal = W.steel_material('steel', color=(0.07, 0.07, 0.07), rough=0.45, wear=0.4)
    points = {'grip': (0.045, 0, 0), 'center': (0.045, 0, 0)}
    finish_charge('wiazka_wz33', [('paint', paint, olive), ('metal', steel, metal)], points)


BUILD = {
    'geballte_ladung': geballte_ladung, 'wiazka_wz33': wiazka_wz33,
    'kb_ppanc_wz35': ur, 'pzb38': pzb38,
    'kar98k': lambda: mauser('kar98k'), 'kbk_wz29': lambda: mauser('kbk_wz29', polish=True), 'mp38': mp38, 'vis_wz35': vis,
    'gew98': lambda: mauser('gew98', long=True), 'kb_wz98a': lambda: mauser('kb_wz98a', polish=True, long=True),
    'kar98k_zf': lambda: mauser('kar98k_zf', scoped=True), 'kbk_wz29_scoped': lambda: mauser('kbk_wz29_scoped', polish=True, scoped=True),
    'mg34': mg34, 'rkm_wz28': bar28, 'p08': p08, 'mors_wz39': mors,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
