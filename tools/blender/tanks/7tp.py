"""7TP jw (single-turret, 1937-39): Polish light tank.

Hull of riveted plates on a Vickers 6-ton layout: driver front right behind a visor box, front transmission with a
rounded nose and the drive sprockets at the front, fighting compartment in the middle under a Bofors turret
(37 mm wz. 37 gun, coaxial 7.92 mm ckm wz. 30, Gundlach wz. 34 periscope, rear bustle), and the Saurer VBLDd diesel
under the raised rear deck with its louvred intakes; silencer on the left track guard. Running gear per side: two
Vickers suspension units, each with two twin-wheel bogies under a quarter-elliptic leaf-spring pack (4 double
bogies, 8 axles), four return rollers, rear idler, 267 mm manganese-steel track with a centre guide horn.
Most 7TPs had no radio and carried no national insignia in 1939; only the registration number is painted.

Run: blender -b --factory-startup --python tools/blender/tanks/7tp.py [-- --preview <dir>]
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from mathutils import Vector as V  # noqa: E402

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402

import tank_lib as T  # noqa: E402
import wlib as W  # noqa: E402
from tank_lib import (arc_strip, box, cyl, edge_frame, edge_plate, lathe, leaf_spring, loft_rings, plate,  # noqa: E402
                      prism, rect, rod, side_frame, Frame)

SPEC = dict(length=4.6, width=2.4, height=2.27, turret=(1.5, 1.7, 0.75), turretForward=-0.1, barrelLength=1.7)

BELLY = 0.36   # hull bottom
FLOOR = 0.80   # superstructure floor over the tracks / track-guard level
ROOF = 1.46    # hull roof
HX = 0.80      # half width of the lower hull between the tracks
SX = 0.90      # half width of the superstructure
TX = 1.05      # track centre line
FX = 1.20      # outer edge of the track guards
TUR = V((0, SPEC['turretForward'], ROOF))  # turret ring centre
WHEEL_SEGS = 16  # road-wheel sides (tyre silhouette)

LOW = [(-2.20, BELLY), (2.02, BELLY), (2.17, 0.40), (2.27, 0.49), (2.31, 0.60), (2.28, 0.70), (1.82, 0.94), (1.78, FLOOR),
       (-2.24, FLOOR), (-2.22, 0.55)]
EH = 0.14     # the engine compartment stands this much above the fighting compartment roof
# superstructure side profile: sloped driver's plate, fighting-compartment roof, the step up behind the turret
# (outside the turret's swept radius), the raised engine deck, the steep rear slope and the rear plate
SUP = [(1.86, FLOOR), (1.68, ROOF), (-0.98, ROOF), (-1.10, ROOF + EH), (-1.84, ROOF + EH), (-2.22, 1.06), (-2.25, FLOOR)]


# ------------------------------------------------------------------------------------------------
# Budget helpers (this tank only). The contract's LOD0 budget is 30k triangles as drawn, which includes the
# 2 x 103 instanced track links, so the rivet heads and the link template are built leaner than the kit default.
# ------------------------------------------------------------------------------------------------
class LeanRivets(T.Rivets):
    """Snap-head rivets as smooth-shaded five-sided domes of 5 triangles (the kit's default has 15). Shaded smooth
    they read as round heads at any game distance; there are about 640 of them on the 7TP."""

    def __init__(self, r=0.0105, h=0.0065):
        super().__init__(r=r, h=h, segs=5, kind='dome')

    def build(self, name):
        if not self.items:
            return None
        bm = bmesh.new()
        s = self.segs
        for p, n, r in self.items:
            m = Matrix.Translation(p) @ n.to_track_quat('Z', 'Y').to_matrix().to_4x4()
            ring = [bm.verts.new(m @ V((r * 1.02 * math.cos(math.tau * i / s), r * 1.02 * math.sin(math.tau * i / s), -0.002)))
                    for i in range(s)]
            top = bm.verts.new(m @ V((0, 0, self.h)))
            for i in range(s):
                bm.faces.new((ring[i], ring[(i + 1) % s], top))
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = W.new_obj(name, me)
        for poly in me.polygons:
            poly.use_smooth = True
        T.mark_round(ob)
        return ob


def lean_link(k, pitch, width, thick, horn, grouser):
    """Replace the kit's track-link template (38 triangles) with a 26-triangle one of the same envelope: a
    hexagonal shoe section (chamfered hinge ends on the inner face, the outer face rising to a flat transverse
    grouser pad) and a wedge-shaped centre guide horn."""
    p, t, hw = pitch, thick / 2, width / 2
    prof = [(-0.46 * p, t), (0.46 * p, t), (0.5 * p, -t), (0.2 * p, -t - grouser), (-0.2 * p, -t - grouser),
            (-0.5 * p, -t)]
    bm = bmesh.new()
    r0 = [bm.verts.new((-hw, y, z)) for y, z in prof]
    r1 = [bm.verts.new((hw, y, z)) for y, z in prof]
    n = len(prof)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)
    hwid, hh = horn
    hp = [(-0.3 * p, t - 0.002), (0.3 * p, t - 0.002), (0.0, t + hh)]
    a = [bm.verts.new((-hwid / 2, y, z)) for y, z in hp]
    b = [bm.verts.new((hwid / 2, y, z)) for y, z in hp]
    bm.faces.new(list(reversed(a)))
    bm.faces.new(b)
    for i in (1, 2):
        j = (i + 1) % 3
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.normal_update()
    # every face must point away from its own part's centre (the kit's orientation check runs on export)
    faces = list(bm.faces)
    for i, f in enumerate(faces):
        ref = V((0, 0, -grouser / 3)) if i < n + 2 else V((0, 0, t + hh / 3))
        if f.normal.dot(f.calc_center_median() - ref) < 0:
            f.normal_flip()
    tl = k.track_link
    old = tl.data
    me = bpy.data.meshes.new('track_link')
    bm.to_mesh(me)
    bm.free()
    tl.data = me
    bpy.data.meshes.remove(old)
    W.assign(tl, k.mats['steel'])


def lod1_wheels(k, wheels, tx, w, r_hub):
    """LOD1 road wheels matching LOD0's colours: painted disc faces with a black rubber rim ring and tread band
    (the kit's stand-ins are solid rubber cylinders, so the wheel row went black at the LOD switch)."""
    for ob in [o for o in k.lod_parts['hull'] if o.name.split('.')[0] == 'lw']:
        k.lod_parts['hull'].remove(ob)
        bpy.data.objects.remove(ob)
    paint, rubber = k.mats['paint'], k.mats['rubber']
    for s in (-1, 1):
        for (y, z, r) in wheels:
            a, b = -w / 2, w / 2
            ob = T.lathe('lwp', [(a, 0), (a, r_hub), (a, r), (b, r), (b, r_hub), (b, 0)], axis='X', segs=10, loc=(s * tx, y, z))
            me = ob.data
            me.materials.clear()
            me.materials.append(paint)
            me.materials.append(rubber)
            for poly in me.polygons:
                rad = min(math.hypot(me.vertices[i].co.y, me.vertices[i].co.z) for i in poly.vertices)
                poly.material_index = 1 if rad > r_hub - 1e-4 else 0
            k.lod_parts['hull'].append(ob)


def driver_eye(path):
    """Add the 'driver_eye' empty (the driver's eye at his visor slit, front right) to the exported glb: the game's
    driver camera should sit here instead of a point derived from the hull size. It lies just outside the slit
    plate, inside the visor box's outline, so from here every part of the own hull faces away from the camera."""
    ff, _ = T.edge_frame(SUP[0], SUP[1], 0.008)
    e = W.empty('driver_eye', ff.p(-0.42, 0.43, 0.075))
    e.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
                              export_image_format='JPEG', export_jpeg_quality=90, export_yup=True, export_vertex_color='ACTIVE')
    print(f'driver_eye at {tuple(round(c, 3) for c in e.location)} (Blender frame), re-exported {path}')
    return path


# ------------------------------------------------------------------------------------------------
def hull(k):
    R = k.rivets
    k.add(prism('lower_hull', LOW, -HX, HX, 'X', bev=0.012), 'paint')
    k.add(prism('superstructure', SUP, -SX, SX, 'X', bev=0.01), 'paint')
    k.add(prism('lower_hull_l', LOW, -HX, HX, 'X'), 'paint', lod=1)
    k.add(prism('sup_l', SUP, -SX, SX, 'X'), 'paint', lod=1)
    # armour hit boxes following the authored hull: the lower hull between the tracks, and the superstructure
    # (fighting compartment, the step and the raised engine deck, the rear slope) over its full width
    k.hit_profile('hull', LOW, -HX - 0.02, HX + 0.02, boxes=3)
    k.hit_profile('hull', SUP, -SX - 0.02, SX + 0.02, boxes=2)

    # Superstructure side plates (the roof, front and rear plates overlap their edges)
    side_out = T.offset_poly(SUP, -0.014)
    for s in (-1, 1):
        f = side_frame(s, SX)
        pts = [(s * y, z) for y, z in side_out]
        k.add(f.plate('side', pts, 0.016, h=0.008, bev=0.004), 'paint')
        R.outline(f, pts, spacing=0.16, inset=0.03, h=0.008)

    # Roof: front plate, turret plate, step and engine deck, each riveted round its border
    rf = Frame((0, 0, ROOF), (1, 0, 0), (0, 1, 0))
    df = Frame((0, 0, ROOF + EH), (1, 0, 0), (0, 1, 0))
    for fr, y0, y1 in ((rf, 0.52, 1.70), (rf, -0.985, 0.52), (df, -1.86, -1.10)):
        pts = [(-SX - 0.012, y0), (SX + 0.012, y0), (SX + 0.012, y1), (-SX - 0.012, y1)]
        k.add(fr.plate('roof', pts, 0.022, h=0.012, bev=0.004), 'paint')
        R.outline(fr, pts, spacing=0.16, inset=0.032, h=0.012)
    ob, sf, sl = edge_plate('step', SUP[2], SUP[3], -SX - 0.012, SX + 0.012, t=0.02, off=0.007, ext=(0.0, 0.012))
    k.add(ob, 'paint')
    R.frame_line(sf, -SX + 0.04, sl * 0.5, SX - 0.04, sl * 0.5, 0.16)
    # Front plate (driver's plate), glacis, nose, rear plates
    ob, ff, fl_ = edge_plate('front', SUP[0], SUP[1], -SX - 0.012, SX + 0.012, t=0.022, off=0.008, ext=(0.0, 0.012))
    k.add(ob, 'paint')
    R.outline(ff, [(-SX - 0.012, 0), (SX + 0.012, 0), (SX + 0.012, fl_), (-SX - 0.012, fl_)], spacing=0.15, inset=0.032, h=0.0)
    ob, gf, gl = edge_plate('glacis', LOW[5], LOW[6], -HX - 0.01, HX + 0.01, t=0.02, off=0.007, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    R.outline(gf, [(-HX, 0), (HX, 0), (HX, gl), (-HX, gl)], spacing=0.15, inset=0.03, h=0.0)
    for i in (2, 4):  # rivets along the nose seams
        a, b = LOW[i], LOW[i + 1]
        f, L = edge_frame(a, b, 0.0)
        R.frame_line(f, -HX + 0.05, L * 0.5, HX - 0.05, L * 0.5, 0.15)
    ob, rsf, rsl = edge_plate('rear_slope', SUP[4], SUP[5], -SX - 0.012, SX + 0.012, t=0.02, off=0.007, ext=(0.012, 0.0))
    k.add(ob, 'paint')
    R.outline(rsf, [(-SX, 0), (SX, 0), (SX, rsl), (-SX, rsl)], spacing=0.15, inset=0.03, h=0.0)
    ob, rpf, rpl = edge_plate('rear', SUP[5], SUP[6], -SX - 0.012, SX + 0.012, t=0.02, off=0.007, ext=(0.01, 0.0))
    k.add(ob, 'paint')
    R.frame_line(rpf, -SX + 0.03, 0.03, SX - 0.03, 0.03, 0.15)
    ob, lrf, lrl = edge_plate('rear_low', LOW[8], LOW[0], -HX - 0.008, HX + 0.008, t=0.018, off=0.006)
    k.add(ob, 'paint')
    R.outline(lrf, [(-HX, 0), (HX, 0), (HX, lrl), (-HX, lrl)], spacing=0.15, inset=0.03, h=0.0)

    # Driver's visor box on the front plate (right): armoured hood with a hinged visor flap and a slit
    vf = ff
    vu = -0.42  # frame u = -X, so the right side is negative u
    k.add(vf.plate('visor_box', T.rect(0.46, 0.24, vu, 0.42, chamfer=0.03), 0.09, h=0.07, bev=0.01), 'paint')
    k.add(vf.plate('visor_slit', T.rect(0.24, 0.028, vu, 0.43), 0.01, h=0.0705), 'dark')
    k.add(vf.plate('visor_flap', T.rect(0.36, 0.09, vu, 0.52, chamfer=0.01), 0.014, h=0.082, bev=0.003), 'paint')
    k.add(rod('visor_hinge', vf.p(vu - 0.17, 0.57, 0.075), vf.p(vu + 0.17, 0.57, 0.075), 0.013), 'paint')
    R.outline(vf, T.rect(0.46, 0.24, vu, 0.42), spacing=0.1, inset=0.022, h=0.07)
    # Left: a small vision port for the commander when buttoned (drawings of the jw show a plug here)
    k.add(vf.plate('port_l', T.rect(0.12, 0.1, 0.45, 0.47, chamfer=0.02), 0.03, h=0.02, bev=0.004), 'paint')
    k.add(vf.plate('port_l_slit', T.rect(0.07, 0.012, 0.45, 0.47), 0.005, h=0.0205), 'dark')

    # Glacis: two transmission / brake inspection hatches with hinges and handles; lifting eyes
    for a in (-0.38, 0.38):
        k.add(gf.plate('insp', T.rect(0.44, 0.27, a, 0.24, chamfer=0.02), 0.03, h=0.014, bev=0.004), 'paint')
        R.outline(gf, T.rect(0.44, 0.27, a, 0.24), spacing=0.1, inset=0.022, h=0.014)
        for da in (-0.14, 0.14):
            k.add(rod('insp_hinge', gf.p(a + da - 0.04, 0.39, 0.02), gf.p(a + da + 0.04, 0.39, 0.02), 0.014), 'paint')
        k.add(rod('insp_handle', gf.p(a - 0.06, 0.16, 0.025), gf.p(a + 0.06, 0.16, 0.025), 0.007), 'steel')
    for x in (-0.7, 0.7):
        T.lifting_eye(k, gf.p(x, 0.06, 0.01), gf.n)

    # Driver's roof hatch, ventilator, lifting eyes on the roof corners
    T.hatch(k, rf, 0.44, 1.38, 0.5, 0.42, hinge_side='bottom', lift=0.012, chamfer=0.04)
    vent = lathe('vent', [(0, 0.11), (0.03, 0.11), (0.05, 0.09), (0.07, 0.05), (0.075, 0)], axis='Z', segs=14, loc=(-0.42, 1.25, ROOF + 0.012))
    k.add(vent, 'paint')
    for x, y, z in ((-0.8, 1.6, ROOF), (0.8, 1.6, ROOF), (-0.8, -1.76, ROOF + EH), (0.8, -1.76, ROOF + EH)):
        T.lifting_eye(k, (x, y, z + 0.012))

    # Turret ring guard
    k.add(cyl('ring_guard', 0.56, 0.05, TUR + V((0, 0, 0.035)), axis='Z', segs=20), 'paint')

    # Raised engine deck over the Saurer diesel (the 7TP's rear stands above the Vickers' because the diesel is
    # taller): louvred air intakes either side of the engine access hatch
    yd = -1.47
    for x in (-0.47, 0.47):
        T.louvre_grille(k, (x, yd, ROOF + EH + 0.012), (0.42, 0.52), 7, normal=(0, 0, 1), along=(0, 1, 0), tilt=38)
    T.hatch(k, df, 0, yd, 0.34, 0.58, hinge_side='left', lift=0.012, rivet=False, chamfer=0.02)
    # Radiator outlet louvres in the rear slope
    c = rsf.p(0, rsl * 0.5, 0.0)
    T.louvre_grille(k, c, (1.36, 0.3), 5, normal=rsf.n, along=rsf.v, tilt=-30)
    # Rear plate: registration number, tail lamp, tow hooks, towing pintle
    rdf = Frame(rpf.p(0, rpl * 0.5), (1, 0, 0), -rpf.v)
    k.decal('reg', rdf, -0.42, 0.0, 0.34, 0.13, '1322', lift=0.004)
    k.add(cyl('tail_lamp', 0.04, 0.05, (0.62, -2.255, 0.94), axis='Y', segs=12), 'paint')
    k.add(cyl('tail_lens', 0.032, 0.01, (0.62, -2.282, 0.94), axis='Y', segs=12), 'glass')
    for x in (-0.55, 0.55):
        T.tow_hook(k, (x, -2.24, 0.52), facing=(0, -1, 0))
        T.tow_hook(k, (x, 2.30, 0.52), facing=(0, 1, 0))
    k.add(box('pintle', (0.16, 0.1, 0.12), (0, -2.24, 0.45), bev=0.01), 'paint')
    # front registration plate on the driver's plate left of the driver, clear of the glacis top edge (z 0.94)
    k.decal('reg', ff, 0.5, 0.29, 0.3, 0.115, '1322', lift=0.004)

    # Final drive housings (sprocket hubs) and idler brackets with track adjusters
    for s in (-1, 1):
        k.add(cyl('final_drive', 0.13, TX - 0.07 - HX + 0.02, (s * (HX + (TX - 0.07 - HX) / 2), 1.98, 0.42), axis='X', segs=14), 'paint')
        for q in range(8):
            a = math.tau * q / 8
            R.add((s * (HX + 0.02), 1.98 + 0.11 * math.cos(a), 0.42 + 0.11 * math.sin(a)), (s, 0, 0))
        k.add(cyl('idler_axle', 0.05, TX - 0.09 - HX + 0.03, (s * (HX + (TX - 0.09 - HX) / 2), -1.95, 0.36), axis='X', segs=12), 'paint')
        k.add(box('idler_bracket', (0.05, 0.42, 0.16), (s * (HX + 0.025), -1.88, 0.42), bev=0.01), 'paint')
        k.add(rod('adjuster', (s * (HX + 0.06), -2.18, 0.47), (s * (HX + 0.06), -1.97, 0.38), 0.022), 'steel')
        k.add(lathe('final_drive_l', [(0, 0.13), (0.2, 0.13)], axis='X', segs=8, loc=(s * HX if s > 0 else -HX - 0.2, 1.98, 0.42), closed=True), 'paint', lod=1)


# ------------------------------------------------------------------------------------------------
def suspension(k, wheels, rollers):
    """Vickers suspension units (bracket, leaf-spring pack, two bogies each) and return-roller brackets."""
    for s in (-1, 1):
        xt = s * TX
        for yu in (0.78, -0.78):
            T.vickers_unit(k, xt, yu, HX, wheels[0][1])
        for (y, z, r) in rollers:
            x_in = TX - 0.035 - 0.045
            k.add(box('roller_arm', (x_in - HX, 0.06, 0.07), (s * (HX + (x_in - HX) / 2), y, z)), 'paint')
            k.add(cyl('roller_axle', 0.022, 0.16, (xt, y, z), axis='X', segs=6), 'steel')


# ------------------------------------------------------------------------------------------------
def guards(k):
    """Track guards with turned-down lips, front and rear slopes; tools, stowage box, silencer, lights."""
    top = [(-2.24, 0.70), (-2.0, FLOOR + 0.006), (1.95, FLOOR + 0.006), (2.28, 0.58)]
    for s in (-1, 1):
        prof = top + [(y + 0.0, z - 0.008) for y, z in reversed(top)]
        x0, x1 = (SX - 0.01, FX) if s > 0 else (-FX, -SX + 0.01)
        k.add(prism('guard', prof, x0, x1, 'X', bev=0.002), 'paint')
        k.add(prism('guard_l', prof, x0, x1, 'X'), 'paint', lod=1)
        lip = top + [(y, z - 0.045) for y, z in reversed(top)]
        lx0, lx1 = (FX, FX + 0.007) if s > 0 else (-FX - 0.007, -FX)
        k.add(prism('guard_lip', lip, lx0, lx1, 'X', bev=0.0015), 'paint')
        # brackets under the guards
        for y in (-1.6, -0.4, 0.8):
            k.add(box('guard_bracket', (0.025, 0.025, 0.08), (s * 1.19, y, FLOOR - 0.045)), 'paint')
        # rivets along the guard's inner edge
        k.rivets.line((s * (SX + 0.025), -1.95, FLOOR + 0.006), (s * (SX + 0.025), 1.9, FLOOR + 0.006), (0, 0, 1), 0.25)
        # headlight on the front of the guard
        T.headlight(k, (s * 1.06, 1.9, 0.95), r=0.075, depth=0.12)
    gz = FLOOR + 0.006
    # Left guard: shovel and crowbar ahead, silencer behind
    T.tool_shovel(k, (-1.095, 0.40, gz + 0.03), along=(0, 1, 0))
    T.tool_crowbar(k, (-1.16, -0.75, gz + 0.02), along=(0, 1, 0), length=1.15)
    # Silencer with perforated heat shield, fed from the engine compartment side, tailpipe out to the rear
    mx, mz = -1.09, gz + 0.115
    T.muffler(k, (mx, -1.47, mz), 0.88, 0.095, axis=(0, 1, 0), slots=5,
              pipes=[[(-SX - 0.005, -0.95, 1.05), (mx + 0.02, -1.0, mz + 0.03), (mx, -1.05, mz)],
                     [(mx, -1.9, mz - 0.02), (mx - 0.02, -2.08, mz - 0.07)]])
    # Right guard: axe and sledge forward, stowage box and the jack behind
    T.tool_axe(k, (1.165, 0.85, gz + 0.02), along=(0, 1, 0), flip=True)
    T.tool_sledge(k, (1.08, -0.35, gz + 0.02), along=(0, 1, 0))
    T.stowage_box(k, (1.093, -1.5, gz + 0.13), (0.2, 0.72, 0.25))
    k.add(box('box_l', (0.2, 0.72, 0.25), (1.093, -1.5, gz + 0.13)), 'paint', lod=1)
    T.tool_jack(k, (1.1, -0.47, gz), along=(0, -1, 0))
    # Horn on the left front guard
    k.add(lathe('horn', [(0, 0), (0, 0.03), (0.06, 0.03), (0.11, 0.055), (0.12, 0.06), (0.12, 0.053), (0.08, 0.02), (0.08, 0)], axis='Y', segs=12, loc=(-1.12, 1.53, gz + 0.09)), 'paint')
    k.add(rod('horn_stem', (-1.12, 1.56, gz), (-1.12, 1.56, gz + 0.06), 0.012, segs=6), 'paint')


# ------------------------------------------------------------------------------------------------
def turret_rings():
    """Horizontal sections of the Bofors turret (local to the ring centre): sloped walls, front chamfers and the
    overhanging rear bustle."""
    def ring(z, fy, fw, cw, cy, sw, sy, rw, ry):
        pts = [(fw, fy), (-fw, fy), (-cw, cy), (-sw, 0.05), (-sw, sy), (-rw, ry), (rw, ry), (sw, sy), (sw, 0.05), (cw, cy)]
        return [(x, y, z) for x, y in pts]
    return [
        ring(0.02, 0.60, 0.50, 0.68, 0.43, 0.74, -0.45, 0.58, -0.60),
        ring(0.30, 0.585, 0.49, 0.655, 0.415, 0.71, -0.46, 0.56, -0.64),
        ring(0.40, 0.58, 0.485, 0.645, 0.41, 0.70, -0.60, 0.50, -0.88),
        ring(0.68, 0.555, 0.47, 0.61, 0.39, 0.665, -0.62, 0.48, -0.90),
        ring(0.72, 0.54, 0.45, 0.59, 0.38, 0.645, -0.62, 0.46, -0.88),
    ]


def turret(k):
    RT = k.rivets_turret
    rings = turret_rings()
    world = [[TUR + V(p) for p in r] for r in rings]
    # turret hit boxes: the main body over the ring and the overhanging bustle
    k.hit_box('turret', TUR + V((-0.745, -0.64, 0.0)), TUR + V((0.745, 0.61, 0.75)))
    k.hit_box('turret', TUR + V((-0.70, -0.91, 0.38)), TUR + V((0.70, -0.64, 0.75)))
    k.add(loft_rings('turret_shell', world, bev=0.012), 'paint', group='turret')
    k.add(loft_rings('turret_shell_l', world), 'paint', group='turret', lod=1)
    top = [(x, y) for x, y, _ in rings[-1]]
    roof = T.offset_poly(top, 0.006)
    rf = Frame(TUR + V((0, 0, 0.72)), (1, 0, 0), (0, 1, 0))
    k.add(rf.plate('turret_roof', roof, 0.022, h=0.014, bev=0.004), 'paint', group='turret')
    RT.outline(rf, roof, spacing=0.14, inset=0.035, h=0.014)
    # rivet rows below the roof edge and along the front chamfer joints on the walls
    n = len(top)
    for i in range(n):
        a, b = V(rings[3][i]), V(rings[3][(i + 1) % n])
        a2, b2 = V(rings[2][i]), V(rings[2][(i + 1) % n])
        ctr = (a + b) / 2
        nrm = (b - a).cross(a2 - a).normalized()
        if nrm.dot(ctr - V((0, 0, ctr.z))) < 0:
            nrm = -nrm
        L = (b - a).length
        cnt = max(2, int(L / 0.14))
        for q in range(1, cnt):
            p = a.lerp(b, q / cnt) + V((0, 0, -0.03))
            RT.add(TUR + p + nrm * 0.002, nrm)
        mid = (a2 + b2) / 2
        if i in (2, 7):  # rivet rows where the bustle joins the side walls
            for q in range(1, cnt):
                p = a2.lerp(b2, q / cnt) + V((0, 0, -0.05))
                RT.add(TUR + p + nrm * 0.002, nrm)
        _ = mid
    # wall frames for vision ports: on both front chamfers and both sides
    for i, j, along in ((1, 2, 0.5), (9, 0, 0.5), (3, 4, 0.42), (7, 8, 0.58)):
        a, b = V(rings[2][i]), V(rings[2][j])
        up = V(rings[3][i]) - V(rings[2][i])
        u = (b - a).normalized()
        f = Frame(TUR + a.lerp(b, along), u, up)
        if f.n.dot(V((f.o.x, f.o.y - TUR.y, 0))) < 0:
            f = Frame(TUR + a.lerp(b, along), -u, up)
        T.vision_slit(k, f.p(0, 0.08), f.u, f.v, 0.13, 0.022, frame=0.028, group='turret')
    # roof: two-leaf hatch, Gundlach periscope (commander, left), fixed periscope (loader, right), lifting eyes
    hz = 0.014 + 0.016
    for sx in (-1, 1):
        cx = sx * 0.165
        k.add(rf.plate('hatch', T.rect(0.31, 0.5, cx, -0.32, chamfer=0.03), 0.03, h=hz, bev=0.005), 'paint', group='turret')
        RT.outline(rf, T.rect(0.31, 0.5, cx, -0.32), spacing=0.1, inset=0.022, h=hz)
        for dy in (-0.15, 0.15):
            k.add(rod('hatch_hinge', rf.p(sx * 0.33, -0.32 + dy - 0.05, hz), rf.p(sx * 0.33, -0.32 + dy + 0.05, hz), 0.016), 'paint', group='turret')
        k.add(rod('hatch_handle', rf.p(cx - sx * 0.05, -0.22, hz + 0.012), rf.p(cx - sx * 0.05, -0.42, hz + 0.012), 0.007), 'steel', group='turret')
    T.periscope_gundlach(k, rf.p(-0.3, 0.2, 0.014), group='turret')
    T.periscope_simple(k, rf.p(0.3, 0.24, 0.014), h=0.11, w=0.1, group='turret')
    for x, y in ((-0.42, 0.34), (0.42, 0.34), (-0.38, -0.72), (0.38, -0.72)):
        T.lifting_eye(k, rf.p(x, y, 0.014), group='turret')
    # pistol port in the bustle rear, signal port plug on the roof
    k.add(cyl('pistol_port', 0.05, 0.035, TUR + V((0, -0.905, 0.55)), axis='Y', segs=14, bev=0.006), 'paint', group='turret')
    k.add(cyl('signal_port', 0.055, 0.03, rf.p(0.05, 0.05, 0.03), axis='Z', segs=14, bev=0.006), 'paint', group='turret')
    # Gun mantlet frame on the turret front
    G = k.gun_origin
    fr = Frame(TUR + V((0, 0.585, 0.06)), (-1, 0, 0), (0, -0.03, 0.66))
    k.add(fr.plate('mantlet_frame', T.rect(0.78, 0.46, 0, (G.z - TUR.z - 0.06) / 0.999, chamfer=0.06), 0.05, h=0.02, bev=0.008), 'paint', group='turret')
    RT.outline(fr, T.rect(0.78, 0.46, 0, (G.z - TUR.z - 0.06)), spacing=0.09, inset=0.025, h=0.02)


def gun(k):
    """Cylindrical-segment mantlet with the 37 mm wz. 37 (L/45) and the coaxial ckm wz. 30 on its right."""
    G = k.gun_origin
    k.add(T.segment_prism('mantlet_drum', G, 0.215, math.radians(-78), math.radians(78), 0.64, segs=12), 'paint', group='mantlet')
    for x in (-0.33, 0.33):
        k.add(cyl('trunnion', 0.055, 0.04, G + V((x, 0, 0)), axis='X', segs=12), 'paint', group='mantlet')
    for a in range(-60, 61, 30):
        ar = math.radians(a)
        for x in (-0.29, 0.29):
            k.rivets_gun.add(G + V((x, 0.218 * math.cos(ar), 0.218 * math.sin(ar))), (0, math.cos(ar), math.sin(ar)))
    # main gun: recoil housing, tube, slight muzzle swell, bore
    L = SPEC['barrelLength']
    prof = T.barrel_profile(L, 0.044, 0.031, sleeve=(0.27, 0.068), start=0.10, bore=0.0185)
    k.add(lathe('barrel', prof, axis='Y', segs=24, loc=G), 'paint', group='barrel')
    k.add(cyl('bore', 0.019, 0.004, G + V((0, L - 0.085, 0)), axis='Y', segs=12), 'dark', group='barrel')
    k.add(lathe('barrel_l', [(0.1, 0.06), (0.4, 0.06), (0.41, 0.036), (L, 0.034)], axis='Y', segs=6, loc=G, closed=True), 'paint', group='barrel', lod=1)
    k.add(box('mantlet_l', (0.64, 0.12, 0.36), G + V((0, 0.16, 0))), 'paint', group='barrel', lod=1)
    # coaxial MG: armoured sleeve, barrel with the muzzle booster
    m = G + V((0.18, 0, -0.03))
    k.add(lathe('mg_sleeve', [(0.12, 0), (0.12, 0.042), (0.31, 0.042), (0.33, 0.032), (0.36, 0.03), (0.36, 0)], axis='Y', segs=12, loc=m), 'paint', group='mantlet')
    k.add(lathe('mg_barrel', [(0.35, 0.011), (0.43, 0.011), (0.435, 0.016), (0.47, 0.016), (0.47, 0.006), (0.46, 0.006), (0.46, 0)], axis='Y', segs=10, loc=m), 'dark', group='mantlet')
    k.mg_muzzle = m + V((0, 0.47, 0))
    k.muzzle = G + V((0, L, 0))


# ------------------------------------------------------------------------------------------------
def build():
    k = T.Kit('7tp', SPEC, paint=0x55593a)
    k.rivets, k.rivets_turret, k.rivets_gun = LeanRivets(), LeanRivets(), LeanRivets()
    k.turret_origin = TUR.copy()
    k.gun_origin = TUR + V((0, 0.53, 0.34))
    t = 0.016
    z_w = 0.012 + t + 0.15  # grouser + shoe + wheel radius
    wheels = []
    for yu in (0.78, -0.78):
        for yb in (yu + 0.36, yu - 0.36):
            for d in (0.16, -0.16):
                wheels.append((yb + d, z_w, 0.15))
    # return rollers sit just above the straight line between the sprocket and idler tops
    sp = (1.98, 0.42, 0.09 / (2 * math.sin(math.pi / 16)), 16)
    idl = (-1.95, 0.37, 0.2)
    ztop_s, ztop_i = sp[1] + sp[2], idl[1] + idl[2] + t / 2
    rollers = []
    for y in (1.08, 0.36, -0.36, -1.08):
        zl = ztop_i + (ztop_s - ztop_i) * (y - idl[0]) / (sp[0] - idl[0])
        rollers.append((y, zl + 0.006 - 0.065 - t / 2, 0.065))
    hull(k)
    suspension(k, wheels, rollers)
    guards(k)
    turret(k)
    gun(k)
    k.running_gear(dict(track_x=TX, track_w=0.267, pitch=0.09, thick=t, horn=(0.034, 0.055), grouser=0.012,
                        wheels=wheels, wheel_w=0.085, wheel_gap=0.07, wheel_tyre=0.032, wheel_segs=WHEEL_SEGS,
                        sprocket=sp, sprocket_w=0.032, sprocket_gap=0.07, idler=idl, idler_w=0.05, idler_gap=0.07,
                        rollers=rollers, roller_w=0.045, roller_gap=0.07, roller_tyre=0.018, sag=0.012))
    lean_link(k, k.tracks['L']['pitch'], 0.267, t, (0.034, 0.055), 0.012)
    lod1_wheels(k, wheels, TX, 0.085 * 2 + 0.07, 0.15 - 0.032)
    return driver_eye(k.finish(lod1_ratio=1.0))


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    path = build()
    if '--preview' in argv:
        out = argv[argv.index('--preview') + 1]
        views = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
        T.render_previews(path, out, views=views)
