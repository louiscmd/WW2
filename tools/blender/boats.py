"""Landing craft for the game: the LCVP (Landing Craft, Vehicle, Personnel), the "Higgins boat" of Omaha Beach.

Run headless:
    blender -b --factory-startup --python tools/blender/boats.py -- [--preview <dir>] [--no-bake]

Real craft (Higgins Industries, 1942-45): 36 ft 3 in (11.05 m) long, 10 ft 10 in (3.30 m) beam, about 3 ft (0.9 m)
draught aft loaded, 9 knots on a Gray 225 hp diesel, 36 troops or a jeep and 12 men or 3.7 t of cargo in a well about
5.5 m by 2.3 m. Plywood hull (oak frames, mahogany planking) with a steel bow ramp and light armour plate on the sides of
the well and round the coxswain; two .30 cal Browning M1919 machine guns in the stern cockpits. The ramp is lowered by a
winch and cable and drops forward onto the sand; the men run out over it.

Modelling frame (Blender): the boat faces +Y (bow), right side +X, up +Z, origin on the keel at mid-length, keel bottom at
Z = 0. The glTF export (Y up) turns that into the game frame: bow toward -Z, right +X, up +Y (see docs/ASSET_PIPELINE.md).

Exported nodes:
  hull_*            static meshes (hull, deck, well, rails, coxswain box, engine hatch, guns, markings) per material
  RAMP_PIVOT        empty on the ramp hinge (bottom edge of the ramp, middle). Rest rotation = ramp closed (vertical).
                    rotation.x = -angle opens it forward and down (about 80-90 degrees to lie on the sand).
                    Children: ramp_* meshes, ramp_lod1, COL_steel_ramp (the closed ramp's collision box).
  hull_lod1, ramp_lod1   decimated copies for distance
  SEAT_1..SEAT_36   empties on the well floor where the men stand, rows from the ramp aft (exit order = number)
  COXSWAIN          empty where the coxswain stands (feet), in the armoured box on the stern deck
  DOOR              empty at the middle of the ramp hinge on the well floor (the way out)
  MG_L, MG_R        muzzles of the two M1919s
  PROP              propeller hub (spins about its local Y in Blender, the game's Z)
  COL_<surface>_<name>  collision boxes: display CUBE, scale = half extents (as the buildings' contract). Surfaces:
                    steel (6 mm plate: ramp, sides of the well, coxswain box) and wood (plywood: stern, deck, floor).
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'boats')

# --- dimensions (m) ---------------------------------------------------------------------------------
STERN_Y = -5.58          # transom
BOW_Y = 5.40             # end of the hull sides at the bow
HINGE_Y, HINGE_Z = 5.37, 0.44   # ramp hinge (bottom edge of the ramp)
RAMP_H = 2.10            # ramp plate, hinge to top edge
RAMP_W = 3.02
RAMP_T = 0.08
RAIL_H = 0.62            # bar rail on top of the ramp
SIDE_TOP = 1.46          # top of the hull sides (gunwale)
SIDE_RAIL = 0.62         # bar rail along the sides of the well
FLOOR_Z = 0.42           # the well floor (where the men stand)
WELL_X = 1.40            # half width of the well
WELL_AFT_Y = -0.85       # engine-room bulkhead at the after end of the well
DECK_Z = 1.25            # stern deck over the engine room
PAINT = (0.052, 0.062, 0.048)   # dark grey-green (linear): Navy ocean grey weathered toward green

objs = {}   # material group -> list of objects (static)
ramp = {}   # material group -> list of objects (ramp)


def add(group, ob, on_ramp=False):
    (ramp if on_ramp else objs).setdefault(group, []).append(ob)
    return ob


# --- hull ------------------------------------------------------------------------------------------
# stations: y, keel z, chine half-width, chine z, gunwale half-width
STATIONS = [
    (STERN_Y, 0.16, 1.40, 0.36, 1.54),
    (-4.6, 0.06, 1.47, 0.27, 1.60),
    (-3.0, 0.0, 1.52, 0.21, 1.64),
    (0.0, 0.0, 1.54, 0.19, 1.65),
    (3.0, 0.02, 1.53, 0.20, 1.65),
    (4.3, 0.10, 1.51, 0.26, 1.65),
    (4.95, 0.24, 1.49, 0.35, 1.64),
    (BOW_Y, 0.42, 1.47, 0.46, 1.63),
]


def hull_shell():
    """Hard-chine planing hull: vee bottom aft flattening forward, rising in a spoon to the ramp hinge, nearly
    vertical topsides. Open at the top and at the bow (the ramp closes it); solidified inward."""
    bm = bmesh.new()
    rings = []
    for y, kz, cw, cz, tw in STATIONS:
        pts = [(-tw, SIDE_TOP), (-cw - 0.02, cz + 0.05), (-cw, cz), (0.0, kz), (cw, cz), (cw + 0.02, cz + 0.05), (tw, SIDE_TOP)]
        rings.append([bm.verts.new((x, y, z)) for x, z in pts])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(len(r0) - 1):
            bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))
    bm.faces.new(list(reversed(rings[0])))  # transom
    bm.normal_update()
    me = bpy.data.meshes.new('hull_shell')
    bm.to_mesh(me)
    bm.free()
    ob = W.new_obj('hull_shell', me)
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.05
    sol.offset = -1
    W.apply_mods(ob)
    # make sure the normals point out
    W.select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def build_hull():
    add('paint', hull_shell())
    # rubbing strake and chine strips along the sides, a fender at the gunwale
    for sx in (-1, 1):
        add('paint', W.box('strake', (0.05, BOW_Y - STERN_Y - 0.3, 0.07), (sx * 1.645, (BOW_Y + STERN_Y) / 2, 1.05), bevel=0.01))
        add('paint', W.box('gunwale', (0.12, BOW_Y - STERN_Y - 0.1, 0.06), (sx * 1.61, (BOW_Y + STERN_Y) / 2, SIDE_TOP + 0.02), bevel=0.01))
        # armour plate over the sides of the well (bolted on: a slightly proud panel with bolt heads)
        add('paint', W.box('side_armour', (0.03, BOW_Y - WELL_AFT_Y - 0.25, 0.62), (sx * 1.665, (BOW_Y + WELL_AFT_Y) / 2 - 0.05, 1.08), bevel=0.006))
        for k in range(14):
            y = WELL_AFT_Y + 0.25 + k * (BOW_Y - WELL_AFT_Y - 0.6) / 13
            for z in (0.82, 1.34):
                add('paint', W.cyl('bolt', 0.016, 0.02, (sx * 1.684, y, z), axis='X', segs=8))
        # inner face of the well sides: frames (ribs) every 0.6 m
        for k in range(10):
            y = WELL_AFT_Y + 0.2 + k * 0.6
            if y > HINGE_Y - 0.3:
                break
            add('paint', W.box('frame', (0.06, 0.06, SIDE_TOP - FLOOR_Z - 0.05), (sx * (WELL_X + 0.03), y, (SIDE_TOP + FLOOR_Z) / 2), bevel=0.005))
        # bow posts either side of the ramp (the ramp seats against them)
        add('paint', W.box('bow_post', (0.16, 0.14, SIDE_TOP - 0.3), (sx * 1.5, BOW_Y - 0.08, (SIDE_TOP + 0.3) / 2 + 0.05), bevel=0.01))
        # towing bitts at the bow and the stern
        for y in (BOW_Y - 0.4, STERN_Y + 0.35):
            add('steel', W.cyl('bitt', 0.045, 0.22, (sx * 1.5, y, SIDE_TOP + 0.13), axis='Z', segs=10))
    # the well floor (planked), the engine-room bulkhead and the stern deck
    add('wood', W.box('well_floor', (2 * WELL_X + 0.1, HINGE_Y - WELL_AFT_Y + 0.05, 0.08), (0, (HINGE_Y + WELL_AFT_Y) / 2, FLOOR_Z - 0.04), bevel=0.004))
    for k in range(1, 9):
        x = -WELL_X + k * 2 * WELL_X / 9
        add('wood', W.box('plank_seam', (0.012, HINGE_Y - WELL_AFT_Y - 0.1, 0.012), (x, (HINGE_Y + WELL_AFT_Y) / 2, FLOOR_Z + 0.002), bevel=0))
    # floor cleats across the well (footing on a wet deck)
    for k in range(11):
        y = WELL_AFT_Y + 0.35 + k * 0.52
        add('wood', W.box('cleat', (2 * WELL_X - 0.1, 0.04, 0.025), (0, y, FLOOR_Z + 0.012), bevel=0.004))
    add('paint', W.box('bulkhead', (2 * WELL_X + 0.1, 0.06, DECK_Z - FLOOR_Z + 0.05), (0, WELL_AFT_Y, (DECK_Z + FLOOR_Z) / 2), bevel=0.006))
    add('paint', W.box('stern_deck', (3.12, WELL_AFT_Y - STERN_Y - 0.05, 0.06), (0, (WELL_AFT_Y + STERN_Y) / 2, DECK_Z), bevel=0.008))
    # side benches of the stern cockpit and the raised engine hatch with its handles
    add('paint', W.box('engine_hatch', (1.15, 1.6, 0.16), (-0.25, -2.55, DECK_Z + 0.08), bevel=0.02))
    add('paint', W.box('hatch_lip', (1.25, 1.7, 0.04), (-0.25, -2.55, DECK_Z + 0.02), bevel=0.006))
    for y in (-3.2, -1.9):
        add('steel', W.rod('hatch_handle', (-0.55, y, DECK_Z + 0.17), (0.05, y, DECK_Z + 0.17), 0.015, segs=8))
    # exhaust stacks either side of the hatch
    for sx in (-1, 1):
        add('steel', W.cyl('exhaust', 0.06, 0.5, (sx * 1.25 - 0.2 * sx, -3.6, DECK_Z + 0.25), axis='Z', segs=12))
    # gun cockpits (rings) aft, the steering wheel position, the winch for the ramp cable
    for sx in (-1, 1):
        add('paint', W.cyl('gun_tub', 0.42, 0.55, (sx * 1.05, -4.7, DECK_Z + 0.275), axis='Z', segs=24))
        add('wood', W.cyl('tub_floor', 0.40, 0.04, (sx * 1.05, -4.7, DECK_Z + 0.05), axis='Z', segs=24))
    add('steel', W.cyl('winch_drum', 0.13, 0.55, (-0.55, -1.2, DECK_Z + 0.2), axis='X', segs=16))
    add('steel', W.box('winch_frame', (0.7, 0.2, 0.3), (-0.55, -1.2, DECK_Z + 0.12), bevel=0.01))
    # the coxswain's armoured box on the starboard side of the stern deck, open at the back, vision slit forward
    cx, cy, ch = 0.92, -2.35, 1.2
    add('paint', W.box('cox_front', (0.96, 0.04, ch), (cx, cy + 0.44, DECK_Z + ch / 2), bevel=0.006))
    add('paint', W.box('cox_left', (0.04, 0.9, ch), (cx - 0.46, cy, DECK_Z + ch / 2), bevel=0.006))
    add('paint', W.box('cox_right', (0.04, 0.9, ch), (cx + 0.46, cy, DECK_Z + ch / 2), bevel=0.006))
    add('dark', W.box('cox_slit', (0.5, 0.05, 0.05), (cx, cy + 0.455, DECK_Z + ch - 0.22), bevel=0))
    add('paint', W.box('cox_hood', (0.5, 0.08, 0.03), (cx, cy + 0.49, DECK_Z + ch - 0.18), bevel=0.004))
    add('steel', W.torus_arc('wheel', 0.2, 0.015, 0, 2 * math.pi, (cx, cy + 0.2, DECK_Z + 0.95), rot=(0, 0, 0), segs=20, tube=6))
    add('steel', W.rod('wheel_shaft', (cx, cy + 0.2, DECK_Z + 0.95), (cx, cy + 0.42, DECK_Z + 0.85), 0.02, segs=8))
    # propeller in its tunnel under the stern, the rudder behind it, the skeg
    add('paint', W.box('skeg', (0.08, 3.2, 0.14), (0, -3.7, 0.08), bevel=0.01))
    add('steel', W.box('rudder', (0.03, 0.42, 0.55), (0, STERN_Y - 0.05, 0.12), bevel=0.006))
    add('steel', W.rod('rudder_stock', (0, STERN_Y - 0.05, 0.3), (0, STERN_Y - 0.05, 0.75), 0.025, segs=8))
    add('steel', W.rod('shaft', (0, -3.6, 0.2), (0, STERN_Y + 0.35, 0.22), 0.03, segs=8))
    # markings: the attack transport and boat number on both bows, as on the LCVPs of USS Thomas Jefferson (PA-30)
    for sx in (-1, 1):
        add('white', text_mesh('PA30-22', 0.26, sx, 3.6, 0.98))


def text_mesh(s, size, sx, y, z):
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = s
    cu.size = size
    cu.extrude = 0.002
    cu.align_x = 'CENTER'
    ob = W.new_obj('txt', cu)
    W.select_only(ob)
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.view_layer.objects.active
    # the text lies in XY reading along +X: stand it up on the side, reading toward the bow on both sides
    ob.rotation_euler = (math.radians(90), 0, math.radians(90 if sx > 0 else -90))
    ob.location = (sx * 1.69, y, z)
    W.select_only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def bar_rail(name, x0, y0, x1, y1, z0, h, n, on_ramp=False, top=True):
    """A rail of vertical round bars between two points with a top tube (and a foot bar)."""
    out = []
    for k in range(n):
        t = k / (n - 1)
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        out.append(add('paint', W.rod(name, (x, y, z0), (x, y, z0 + h), 0.018, segs=8), on_ramp))
    if top:
        out.append(add('paint', W.rod(name, (x0, y0, z0 + h), (x1, y1, z0 + h), 0.026, segs=10), on_ramp))
    out.append(add('paint', W.rod(name, (x0, y0, z0 + 0.03), (x1, y1, z0 + 0.03), 0.02, segs=8), on_ramp))
    return out


def build_rails():
    for sx in (-1, 1):
        bar_rail('side_rail', sx * 1.6, WELL_AFT_Y - 0.1, sx * 1.6, BOW_Y - 0.25, SIDE_TOP + 0.05, SIDE_RAIL, 17)


# --- ramp (in the ramp frame: hinge at the origin, the plate rising along +Z, its outer face toward +Y) ----------------
def build_ramp():
    hw = RAMP_W / 2
    # the plate: lower panel pressed with a shallow vee, a stiffening ledge, the upper panel
    add('paint', W.box('ramp_plate', (RAMP_W, RAMP_T, RAMP_H), (0, RAMP_T / 2, RAMP_H / 2), bevel=0.01), True)
    ledge_z = RAMP_H * 0.62
    add('paint', W.box('ramp_ledge', (RAMP_W + 0.02, 0.07, 0.09), (0, RAMP_T + 0.03, ledge_z), bevel=0.012), True)
    add('paint', W.box('ramp_edge_top', (RAMP_W + 0.02, 0.1, 0.06), (0, RAMP_T / 2 + 0.01, RAMP_H - 0.03), bevel=0.01), True)
    for sx in (-1, 1):
        add('paint', W.box('ramp_edge_side', (0.06, 0.1, RAMP_H), (sx * (hw - 0.03), RAMP_T / 2 + 0.01, RAMP_H / 2), bevel=0.01), True)
    # the pressed vee of the lower panel: two shallow wedges meeting at the middle (the facets in the photographs)
    for sx in (-1, 1):
        bm = bmesh.new()
        y0, y1 = RAMP_T, RAMP_T + 0.05
        zt, zb = ledge_z - 0.06, 0.12
        v = [bm.verts.new(p) for p in (
            (sx * 0.06, y0, zb), (sx * (hw - 0.08), y0, zb), (sx * (hw - 0.08), y0, zt), (sx * 0.06, y0, zt),
            (sx * 0.4, y1, zb + 0.18), (sx * (hw - 0.3), y1, zb + 0.18), (sx * (hw - 0.3), y1, zt - 0.12))]
        for f in ((v[0], v[1], v[5], v[4]), (v[1], v[2], v[6], v[5]), (v[2], v[3], v[6]), (v[3], v[0], v[4], v[6]), (v[4], v[5], v[6])):
            bm.faces.new(f if sx > 0 else tuple(reversed(f)))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new('ramp_vee')
        bm.to_mesh(me)
        bm.free()
        add('paint', W.new_obj('ramp_vee', me), True)
    # inside face: cleats across it (the treads when it is down) and two longitudinal stiffeners
    for k in range(9):
        z = 0.2 + k * (RAMP_H - 0.4) / 8
        add('paint', W.box('ramp_cleat', (RAMP_W - 0.3, 0.035, 0.04), (0, -0.017, z), bevel=0.006), True)
    for sx in (-1, 1):
        add('paint', W.box('ramp_stiff', (0.07, 0.06, RAMP_H - 0.1), (sx * 0.7, -0.03, RAMP_H / 2), bevel=0.008), True)
    # hinge knuckles along the bottom edge
    for k in range(7):
        add('steel', W.cyl('ramp_hinge', 0.05, 0.22, (-hw + 0.25 + k * (RAMP_W - 0.5) / 6, 0.0, 0.0), axis='X', segs=12), True)
    # bar rail along the top and the hooked lifting eyes at the upper corners (the winch cable shackles to them)
    bar_rail('ramp_rail', -hw + 0.06, RAMP_T / 2, hw - 0.06, RAMP_T / 2, RAMP_H, RAIL_H, 14, on_ramp=True)
    for sx in (-1, 1):
        # an open hook turning in over the rail corner
        hook = W.torus_arc('ramp_hook', 0.13, 0.028, math.radians(-60), math.radians(200), (0, 0, 0), segs=16, tube=8)
        hook.rotation_euler = (0, 0, math.radians(90))
        hook.location = (sx * (hw - 0.07), RAMP_T / 2, RAMP_H + RAIL_H * 0.52)
        add('steel', hook, True)
        add('steel', W.box('hook_plate', (0.05, 0.1, 0.25), (sx * (hw - 0.07), RAMP_T / 2, RAMP_H + 0.1), bevel=0.008), True)


# --- the two M1919s on pintles in the gun tubs ------------------------------------------------------
def m1919(sx):
    x, y, z = sx * 1.05, -4.7, DECK_Z + 1.05
    parts = [
        W.cyl('m19_pintle', 0.03, 1.05, (x, y, DECK_Z + 0.52), axis='Z', segs=10),
        W.box('m19_cradle', (0.08, 0.2, 0.06), (x, y + 0.05, z - 0.05), bevel=0.006),
        W.box('m19_receiver', (0.06, 0.6, 0.11), (x, y + 0.05, z + 0.03), bevel=0.006),
        W.box('m19_grip', (0.03, 0.04, 0.12), (x, y - 0.27, z - 0.04), bevel=0.004),
        W.cyl('m19_jacket', 0.024, 0.55, (x, y + 0.62, z + 0.05), axis='Y', segs=12),
        W.cyl('m19_barrel', 0.011, 0.12, (x, y + 0.94, z + 0.05), axis='Y', segs=8),
        W.box('m19_box', (0.1, 0.24, 0.16), (x - sx * 0.1, y + 0.05, z - 0.05), bevel=0.006),
    ]
    for p in parts:
        add('gun', p)
    return Vector((x, y + 1.0, z + 0.05))


# --- empties ------------------------------------------------------------------------------------------
def col(surface, name, c, h, parent=None):
    e = bpy.data.objects.new(f'COL_{surface}_{name}', None)
    e.empty_display_type = 'CUBE'
    e.empty_display_size = 1.0
    e.location = c
    e.scale = h
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    return e


def seats():
    out = []
    rows, xs = 12, (-0.62, 0.0, 0.62)
    front, back = HINGE_Y - 0.95, WELL_AFT_Y + 0.4
    n = 1
    for r in range(rows):
        y = front + (back - front) * r / (rows - 1)
        for x in xs:
            out.append(W.empty(f'SEAT_{n}', (x, y, FLOOR_Z)))
            n += 1
    return out


# --- materials, baking, export -----------------------------------------------------------------------
def mats():
    return {
        'paint': (P.army_paint('lcvp_paint', PAINT, rough=0.82, chip=1.1, dirt=0.75, z_ground=0.0, z_clean=1.2), 1024),
        'wood': (P.gun_wood('lcvp_deck', light=(0.21, 0.15, 0.09), dark=(0.08, 0.055, 0.035), finish=0.85, grain_scale=0.25, wear=1.4), 512),
        'steel': (P.blued_steel('lcvp_steel', blue=(0.04, 0.04, 0.042), wear=0.6, rough=0.7, matte=True), 256),
        'gun': (P.blued_steel('lcvp_gun', rough=0.6), 256),
    }


def joined(name, lst):
    ob = W.join(name, lst)
    W.shade_smooth(ob, 32)
    return ob


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    preview = argv[argv.index('--preview') + 1] if '--preview' in argv else None
    bake = '--no-bake' not in argv
    W.reset()
    build_hull()
    build_rails()
    build_ramp()
    muz = [m1919(-1), m1919(1)]
    M = mats()
    white = W.plain_material('decal_white', (0.75, 0.75, 0.72), rough=0.8)
    dark = W.plain_material('dark', (0.015, 0.015, 0.014), rough=0.9)

    def finish(prefix, groups):
        out = []
        for g, lst in groups.items():
            if not lst:
                continue
            ob = joined(f'{prefix}_{g}', lst)
            if g in M:
                mat, size = M[g]
                W.assign(ob, mat)
                W.unwrap(ob, 0.004)
                if bake:
                    P.bake(ob, size=size if prefix == 'hull' else min(size, 512), name=f'lcvp_{prefix}_{g}')
            else:
                W.assign(ob, white if g == 'white' else dark)
            out.append(ob)
        return out

    hull = finish('hull', objs)
    rmp = finish('ramp', ramp)
    # the ramp hangs on its pivot at the hinge
    pivot = W.empty('RAMP_PIVOT', (0, HINGE_Y, HINGE_Z))
    for o in rmp:
        o.parent = pivot
        o.location = (0, 0, 0)
    # LOD1: decimated copies
    lods = []
    for name, parts, parent in (('hull_lod1', hull, None), ('ramp_lod1', rmp, pivot)):
        copies = []
        for o in parts:
            c = o.copy()
            c.data = o.data.copy()
            bpy.context.scene.collection.objects.link(c)
            c.parent = None
            c.location = (0, 0, 0)
            copies.append(c)
        lod = W.join(name, copies)
        W.decimate(lod, 0.16)
        lod.data.validate()
        if parent:
            lod.parent = parent
        lods.append(lod)
    # game data
    empties = seats()
    empties.append(W.empty('COXSWAIN', (0.92, -2.35, DECK_Z)))
    empties.append(W.empty('DOOR', (0, HINGE_Y, FLOOR_Z)))
    empties.append(W.empty('MG_L', tuple(muz[0])))
    empties.append(W.empty('MG_R', tuple(muz[1])))
    empties.append(W.empty('PROP', (0, STERN_Y + 0.3, 0.22)))
    ys = (WELL_AFT_Y + HINGE_Y) / 2
    yl = (HINGE_Y - WELL_AFT_Y) / 2
    sy = (WELL_AFT_Y + STERN_Y) / 2
    sl = (WELL_AFT_Y - STERN_Y) / 2
    cols = [
        col('steel', 'side_l', (-1.56, ys, 0.92), (0.1, yl, 0.56)),
        col('steel', 'side_r', (1.56, ys, 0.92), (0.1, yl, 0.56)),
        col('wood', 'floor', (0, ys, FLOOR_Z - 0.12), (WELL_X, yl, 0.12)),
        col('wood', 'stern', (0, sy, (DECK_Z + 0.1) / 2), (1.6, sl, (DECK_Z - 0.1) / 2)),
        col('steel', 'cox', (0.92, -2.35, DECK_Z + 0.6), (0.48, 0.46, 0.6)),
        col('steel', 'ramp', (0, RAMP_T / 2, RAMP_H / 2), (RAMP_W / 2, RAMP_T / 2 + 0.02, RAMP_H / 2), parent=pivot),
    ]
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, 'lcvp.glb')
    allobj = hull + rmp + lods + [pivot] + empties + cols
    W.export_glb(path, allobj)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in hull + rmp)
    tl = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in lods)
    print(f'LCVP exported to {path}: {tris} triangles, LOD1 {tl}')
    if preview:
        render_previews(preview, pivot, lods)


# --- previews -------------------------------------------------------------------------------------------
def render_previews(d, pivot, lods):
    import preview_lib as PL
    os.makedirs(d, exist_ok=True)
    for o in lods:
        o.hide_render = True
    cam = PL.setup(bg=(0.72, 0.73, 0.72))
    scn = bpy.context.scene
    scn.render.film_transparent = False
    # the sea round the boat at its loaded draught (0.75 m): sink the boat rather than raise the water
    root = W.empty('root', (0, 0, 0))
    for o in scn.objects:
        if o.parent is None and o not in (cam, root) and o.type in ('MESH', 'EMPTY') and o.name not in ('key', 'fill'):
            o.parent = root
    root.location = (0, 0, -0.75)
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
    sea = bpy.context.active_object
    sm = W.plain_material('sea', (0.09, 0.1, 0.1), rough=0.25)
    W.assign(sea, sm)
    views = {
        # the photograph: low over the surf off the starboard bow, looking at the ramp with the side running away
        'photo': ((9.5, 14.5, 1.7), (0.3, 1.0, 0.7), 40),
        'q34_port': ((-11, 10, 4.5), (0, 0, 0.8), 35),
        'side': ((18, 0, 1.6), (0, 0, 0.8), 35),
        'front': ((0, 18, 2.2), (0, 0, 1.0), 35),
        'rear': ((-6, -16, 4.0), (0, 0, 0.8), 35),
        'top': ((0.01, 0, 22), (0, 0, 0), 32),
    }
    for name, (loc, tgt, lens) in views.items():
        PL.shot(cam, os.path.join(d, f'lcvp_{name}.png'), loc, tgt, lens=lens, res=(1000, 700))
    # ramp down on the sand (open) from the bow quarter and looking into the well
    pivot.rotation_euler = (math.radians(-99.5), 0, 0)
    sea.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -0.66))
    sand = bpy.context.active_object
    W.assign(sand, W.plain_material('sand', (0.32, 0.27, 0.2), rough=0.9))
    PL.shot(cam, os.path.join(d, 'lcvp_open.png'), (8, 15, 3.5), (0, 2, 0.4), lens=35, res=(1000, 700))
    PL.shot(cam, os.path.join(d, 'lcvp_open_well.png'), (0, 13, 5.5), (0, 0, 0), lens=30, res=(1000, 700))
    PL.shot(cam, os.path.join(d, 'lcvp_close.png'), (0.6, -1.2, 1.9), (0.0, 5.0, 0.2), lens=22, res=(1000, 700))


main()
