"""Hand weapons of 6 June 1944 (Omaha Beach): the US Army's and the German Army's of 1944, built like
tools/blender/weapons.py and exported as glTF (.glb) into public/models/weapons/.

Run:  blender -b --factory-startup --python tools/blender/weapons44.py -- [ids...]

Same model contract as weapons.py: real dimensions in metres, the bore along +X with the muzzle at the far end,
Z up, +Y to the left; meshes `wood`/`metal` and the extra groups (`sights`, `magazine`, `rounds`, ...) with PBR
finishes baked by pbr.py, a moving `bolt` where there is one, a `*_lod1` copy of each group, and the empties
`grip` (right hand), `support` (left hand), `muzzle`, `sight_rear` / `sight_front` (exactly on the aiming
references: the centre of a rear aperture or the top of a notch, the tip of the front blade, or the telescope
axis) and `ejection`, plus `mag` (centre of the magazine) where there is a magazine.
The game hides the `magazine` and `rounds` nodes while a magazine is out (reload) and when a single-shot
launcher is empty (the Panzerfaust's warhead).

Sources: the US Army field manuals of the time (FM 23-5 M1 rifle, FM 23-15 BAR, FM 23-35 pistol, FM 23-30
grenades, TM 9-294 2.36-inch rocket launcher), the German D-series manuals (MG 42, Panzerfaust), and the usual
museum references for dimensions; where a dimension is not documented it is an estimate, marked in a comment.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
from weapons import OUT, finish, prism, arc, notch_plate, barleycorn, post, hood, ears, tangent_rear, mauser_front, perforate  # noqa: E402,F401


# ------------------------------------------------------------------------------------------------
# Finishes and small helpers
# ------------------------------------------------------------------------------------------------
def parkerized(name, wear=0.7, tone=(0.036, 0.038, 0.034)):
    """US wartime phosphate finish (Parkerizing): matt grey-green-black, edges worn to grey steel."""
    return P.blued_steel(name, blue=tone, wear=wear, rough=0.66, matte=True, bright=(0.40, 0.40, 0.38), grime=0.9)


def blued(name, wear=0.9, matte=False):
    """German late-war finish: blued or phosphated steel, matt on the stamped parts."""
    return P.blued_steel(name, blue=(0.044, 0.046, 0.052), wear=wear, rough=0.56, matte=matte)


def sight_mat(us=True):
    return P.blued_steel('sight_steel', blue=(0.058, 0.060, 0.058) if us else (0.060, 0.063, 0.072), wear=1.4, rough=0.5)


def walnut(name='wood'):
    return P.gun_wood(name, light=(0.20, 0.085, 0.032), dark=(0.065, 0.025, 0.008), finish=0.62)


def aperture(name, x, zc, r_in, r_out, t, y=0.0, segs=28):
    """A peep-sight disc: a ring of thickness t (along the bore) round the hole of radius r_in, centred on (x, y, zc)."""
    ring = W.lathe(name, [(-t / 2, r_in), (-t / 2, r_out), (t / 2, r_out), (t / 2, r_in), (-t / 2, r_in)], segs=segs, closed=False)
    ring.location = (x, y, zc)
    return ring


def cut(ob, cutters):
    """Boolean difference of the joined cutters (exact solver) from ob."""
    import bmesh
    c = W.join('cutter', cutters)
    for o in (ob, c):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
    m = ob.modifiers.new('cut', 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = c
    m.solver = 'EXACT'
    W.apply_mods(ob)
    bpy.data.objects.remove(c, do_unlink=True)
    return ob


def cartridge(name, x0, length, r, y, z, neck=0.62, bullet=0.36, segs=12):
    """A rimless cartridge lying along +X (case head at x0): case, shoulder, neck and the bullet."""
    L = length
    xb = x0 + L * (1 - bullet)
    prof = [(x0, 0), (x0, r * 0.94), (x0 + 0.0012, r * 0.94), (x0 + 0.0016, r), (x0 + L * neck, r * 0.97), (x0 + L * neck + L * 0.06, r * 0.70),
            (xb, r * 0.68), (xb + L * bullet * 0.55, r * 0.62), (x0 + L - 0.001, r * 0.18), (x0 + L, 0)]
    ob = W.lathe(name, prof, segs=segs)
    ob.location = (0, y, z)
    return ob


def straight_round(name, x0, length, r, y, z, segs=12):
    """Straight-walled pistol round (.45 ACP, 9 mm) lying along +X."""
    L = length
    prof = [(x0, 0), (x0, r), (x0 + L * 0.68, r), (x0 + L * 0.85, r * 0.86), (x0 + L - 0.0005, r * 0.45), (x0 + L, 0)]
    ob = W.lathe(name, prof, segs=segs)
    ob.location = (0, y, z)
    return ob


def sling_swivel(name, x, z, r=0.010, y=0.0, side=False):
    rot = (math.radians(90), 0, 0) if side else (0, 0, 0)
    return W.torus_arc(name, r, 0.0018, math.radians(180), math.radians(360), (x, y, z), rot=rot, segs=14, tube=6)


# ------------------------------------------------------------------------------------------------
# US Rifle, Caliber .30, M1 (Garand). 1.107 m, barrel 610 mm (24 in), 4.31 kg empty. Gas-operated,
# semi-automatic, loaded with an 8-round en-bloc clip that is thrown out with its ring ("ping") after the last
# shot. Sights: the rear aperture (0.07 in peep) on the receiver heel between protective ears, with the windage
# knob on the left and the elevation knob on the right; the front post between two ears on the gas cylinder.
# Sight radius about 0.71 m (27.9 in). The sight line height over the bore (27 mm) is an estimate from drawings.
# Walnut stock with a semi-pistol grip, rear and front handguards, Parkerized steel.
# ------------------------------------------------------------------------------------------------
def garand():
    W.reset()
    wood, metal, mag, rounds = [], [], [], []
    stock = [
        (0.000, -0.024, -0.152, 0.041), (0.010, -0.022, -0.153, 0.044), (0.070, -0.019, -0.141, 0.046),
        (0.160, -0.020, -0.117, 0.044), (0.250, -0.023, -0.095, 0.040), (0.310, -0.024, -0.084, 0.034),
        (0.345, -0.021, -0.088, 0.031), (0.372, -0.016, -0.096, 0.032), (0.398, -0.012, -0.092, 0.035),
        (0.420, -0.006, -0.074, 0.038), (0.450, -0.004, -0.076, 0.041), (0.480, -0.004, -0.084, 0.043),
        (0.560, -0.004, -0.083, 0.043), (0.592, -0.004, -0.060, 0.040), (0.650, -0.004, -0.046, 0.037),
        (0.760, -0.004, -0.040, 0.034), (0.850, -0.004, -0.035, 0.032), (0.866, -0.004, -0.033, 0.030),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    # Handguards over the barrel: the rear one from the receiver to its ferrule, the front one to the lower band
    wood.append(W.loft('hg_rear', [(0.604, 0.0175, 0.002, 0.028), (0.612, 0.0180, 0.002, 0.030), (0.690, 0.0172, 0.002, 0.029), (0.698, 0.0168, 0.002, 0.028)], ring=20, power=2.3))
    wood.append(W.loft('hg_front', [(0.712, 0.0168, 0.000, 0.029), (0.720, 0.0172, 0.000, 0.030), (0.855, 0.0160, 0.000, 0.029), (0.864, 0.0155, 0.000, 0.028)], ring=20, power=2.3))
    metal.append(W.loft('hg_ferrule', [(0.698, 0.0185, -0.006, 0.031), (0.712, 0.0185, -0.006, 0.031)], ring=20, power=2.4))
    metal.append(W.loft('lower_band', [(0.864, 0.0175, -0.036, 0.033), (0.882, 0.0170, -0.035, 0.032)], ring=24, power=2.6))
    # Barrel, gas cylinder (front sight on top, bayonet lug and stacking swivel under it), lock screw
    metal.append(W.lathe('barrel', [(0.600, 0), (0.600, 0.0142), (0.640, 0.0138), (0.700, 0.0128), (0.880, 0.0115), (0.985, 0.0108), (0.985, 0)], segs=36))
    metal.append(W.lathe('gas_cyl', [(0.985, 0), (0.985, 0.0150), (0.990, 0.0158), (1.090, 0.0158), (1.094, 0.0150), (1.094, 0)], segs=36))
    metal.append(W.lathe('lock_screw', [(1.094, 0), (1.094, 0.0128), (1.103, 0.0128), (1.107, 0.0115), (1.107, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0040, 0.002, (1.1075, 0, 0), segs=14))
    metal.append(W.box('gas_lug', (0.050, 0.014, 0.012), (1.035, 0, -0.019), bevel=0.0015))
    metal.append(W.box('bayonet_lug', (0.030, 0.008, 0.010), (1.060, 0, -0.029), bevel=0.0012))
    metal.append(sling_swivel('stack_swivel', 1.010, -0.034, r=0.009))
    # Receiver: the heel with the rear sight, the side walls round the open top (clip and cartridges show), the
    # bottom over the magazine, the receiver ring
    metal.append(W.box('heel', (0.060, 0.031, 0.049), (0.415, 0, -0.0055), bevel=0.0025))
    for side in (-1, 1):
        metal.append(W.box(f'wall{side}', (0.122, 0.0042, 0.046), (0.506, side * 0.0134, -0.007), bevel=0.0012))
    metal.append(W.box('rec_bottom', (0.122, 0.031, 0.012), (0.506, 0, -0.024), bevel=0.0012))
    metal.append(W.lathe('rec_ring', [(0.565, 0), (0.565, 0.0172), (0.572, 0.0178), (0.598, 0.0178), (0.602, 0.0150), (0.602, 0)], segs=36))
    # Trigger guard (forged, the safety inside its front), trigger housing under the stock, trigger
    metal.append(W.box('tg_housing', (0.150, 0.024, 0.008), (0.470, 0, -0.084), bevel=0.0018))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0032, math.radians(185), math.radians(355), (0.440, 0, -0.080), segs=22, tube=8))
    metal.append(W.box('trigger', (0.005, 0.005, 0.022), (0.437, 0, -0.094), bevel=0.0012, rot=(0, math.radians(-16), 0)))
    metal.append(W.box('safety', (0.006, 0.010, 0.010), (0.462, 0, -0.086), bevel=0.0012))
    # Butt plate with the trap door, sling swivels
    metal.append(W.loft('buttplate', [(-0.005, -0.023, -0.153, 0.041), (0.002, -0.023, -0.153, 0.0435)], ring=28, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.200, -0.110))
    metal.append(sling_swivel('swivel_front', 0.860, -0.040))
    # Moving parts (the `bolt` node): bolt with its lug, the operating rod along the right side and its handle
    bolt = [W.cyl('bolt_body', 0.0088, 0.096, (0.551, 0, 0.0055), segs=20),
            W.box('bolt_lug', (0.016, 0.008, 0.006), (0.545, -0.009, 0.010), bevel=0.0012),
            W.rod('oprod', (0.575, -0.0170, -0.004), (0.985, -0.0135, -0.006), 0.0042, segs=10),
            W.box('oprod_handle', (0.018, 0.016, 0.012), (0.572, -0.022, 0.001), bevel=0.0025)]
    # En-bloc clip (the `magazine` node) and the eight .30-06 rounds (the `rounds` node), seen in the open top
    for side in (-1, 1):
        mag.append(W.box(f'clip{side}', (0.058, 0.0010, 0.014), (0.486, side * 0.0108, 0.000), bevel=0.0003))
        mag.append(W.box(f'clip_lip{side}', (0.058, 0.0030, 0.0010), (0.486, side * 0.0096, 0.0070), bevel=0.0002))
    mag.append(W.box('clip_spine', (0.006, 0.022, 0.020), (0.458, 0, -0.004), bevel=0.0005))
    for i in range(4):
        y = 0.0048 if i % 2 == 0 else -0.0048
        rounds.append(cartridge(f'rd{i}', 0.459, 0.0846, 0.0059, y, 0.0060 - i * 0.0075))
    # Sights, line 27 mm over the bore
    ZS = 0.027
    sights = []
    xr = 0.392
    sights.append(W.box('rs_base', (0.026, 0.024, 0.006), (0.402, 0, 0.0200), bevel=0.0012))
    for side in (-1, 1):
        y0 = side * 0.0082
        ear = [(0.388, 0.019), (0.414, 0.019), (0.414, 0.028), (0.404, ZS + 0.0070)] + [(0.396 - 0.005 * math.cos(math.radians(a)), ZS + 0.0045 + 0.0025 * math.sin(math.radians(a))) for a in range(30, 180, 30)] + [(0.388, ZS + 0.002)]
        sights.append(prism(f'rs_ear{side}', ear, min(y0, y0 + side * 0.0024), max(y0, y0 + side * 0.0024), 'Y', bevel=0.0003))
    sights.append(W.box('rs_slide', (0.0028, 0.0105, ZS - 0.0030 - 0.0215), (xr, 0, (ZS - 0.0030 + 0.0215) / 2), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0009, 0.0044, 0.0028))
    sights.append(W.cyl('rs_windage', 0.0078, 0.0055, (0.404, 0.0150, 0.0190), axis='Y', segs=24, bevel=0.0005))
    sights.append(W.cyl('rs_elevation', 0.0085, 0.0060, (0.404, -0.0155, 0.0190), axis='Y', segs=24, bevel=0.0005))
    xf = 1.085
    sights.append(prism('fs_base', [(xf - 0.009, 0.0150), (xf + 0.007, 0.0150), (xf + 0.006, 0.0190), (xf - 0.007, 0.0190)], -0.0058, 0.0058, 'Y', bevel=0.0005))
    sights.append(post('fs_post', xf, 0.0028, 0.0021, 0.0185, ZS))
    sights.extend(ears('fs_ear', xf, 0.0110, 0.0094, 0.0017, 0.0170, ZS + 0.0022))
    steel = parkerized('steel')
    points = {
        'grip': (0.392, 0, -0.058), 'support': (0.780, 0, -0.028), 'muzzle': (1.107, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.490, 0, 0.016), 'mag': (0.486, 0, -0.004),
    }
    finish('m1garand', wood, metal, ('bolt', bolt, steel), points, walnut(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, parkerized('clip_steel', wear=1.2)), ('rounds', rounds, P.brass('brass'))])


# ------------------------------------------------------------------------------------------------
# US Rifle, Caliber .30, M1903A4 (sniper). 1.097 m, barrel 610 mm, about 4.3 kg with the scope. A M1903A3
# action with the bolt handle bent down to clear the scope, no iron sights (the front sight base stays at the
# muzzle without its blade), the "C" stock with the scant pistol grip, a Redfield one-piece base and rings, and
# the Weaver 330C bought as the M73B1: 2.5x, a 3/4-inch tube 11 in long, a crosshair reticle. With the scope over
# the action it is loaded one round at a time.
# ------------------------------------------------------------------------------------------------
def springfield_a4():
    W.reset()
    wood, metal = [], []
    stock = [
        (0.000, -0.022, -0.150, 0.040), (0.010, -0.020, -0.150, 0.043), (0.060, -0.018, -0.140, 0.045),
        (0.150, -0.019, -0.117, 0.043), (0.240, -0.022, -0.094, 0.039), (0.300, -0.023, -0.086, 0.033),
        (0.335, -0.021, -0.094, 0.031), (0.365, -0.016, -0.100, 0.033), (0.390, -0.012, -0.090, 0.035),
        (0.415, -0.008, -0.062, 0.037), (0.440, -0.006, -0.058, 0.038), (0.560, -0.006, -0.057, 0.038),
        (0.590, -0.006, -0.046, 0.036), (0.640, -0.004, -0.040, 0.034), (0.720, -0.003, -0.035, 0.032),
        (0.820, -0.002, -0.031, 0.030), (0.930, -0.002, -0.029, 0.029), (0.990, -0.002, -0.028, 0.028),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    wood.append(W.loft('handguard', [(0.606, 0.0150, 0.004, 0.026), (0.620, 0.0156, 0.004, 0.028), (0.950, 0.0135, 0.004, 0.027), (0.968, 0.0130, 0.004, 0.026)], ring=20, power=2.2))
    metal.append(W.lathe('barrel', [(0.590, 0), (0.590, 0.0150), (0.620, 0.0150), (0.628, 0.0134), (0.700, 0.0127), (0.850, 0.0115),
                                    (1.000, 0.0104), (1.090, 0.0097), (1.097, 0.0090), (1.097, 0)], segs=40))
    metal.append(W.cyl('bore', 0.0040, 0.003, (1.0975, 0, 0), segs=16))
    metal.append(W.lathe('receiver', [(0.405, 0), (0.405, 0.0150), (0.440, 0.0158), (0.444, 0.0150), (0.548, 0.0150),
                                      (0.552, 0.0172), (0.592, 0.0172), (0.594, 0)], segs=44))
    # Bands: the lower band and the upper band with the bayonet lug; the blank front sight base on the muzzle
    metal.append(W.loft('band_lower', [(0.800, 0.017, -0.034, 0.034), (0.806, 0.0175, -0.0345, 0.0345), (0.818, 0.0175, -0.0345, 0.0345), (0.824, 0.017, -0.034, 0.034)], ring=24, power=2.4))
    metal.append(W.loft('band_upper', [(0.968, 0.016, -0.031, 0.031), (0.972, 0.0165, -0.0318, 0.0318), (1.010, 0.0145, -0.030, 0.029), (1.014, 0.0130, -0.028, 0.026)], ring=24, power=2.4))
    metal.append(W.box('bayonet_lug', (0.040, 0.010, 0.010), (0.995, 0, -0.024), bevel=0.0015))
    metal.append(W.cyl('fs_base', 0.0118, 0.020, (1.080, 0, 0), segs=24, bevel=0.0005))
    metal.append(prism('fs_stud', [(1.072, 0.0100), (1.088, 0.0100), (1.087, 0.0150), (1.073, 0.0150)], -0.0040, 0.0040, 'Y', bevel=0.0004))
    # Trigger guard, floor plate, trigger, butt plate (chequered steel on the A3/A4), swivels
    metal.append(W.torus_arc('trigger_guard', 0.027, 0.0028, math.radians(185), math.radians(355), (0.440, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('floorplate', (0.086, 0.023, 0.004), (0.510, 0, -0.0580), bevel=0.0012))
    metal.append(W.box('trigger', (0.005, 0.004, 0.024), (0.437, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-18), 0)))
    metal.append(W.loft('buttplate', [(-0.004, -0.021, -0.151, 0.041), (0.003, -0.021, -0.151, 0.0435)], ring=28, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.180, -0.112))
    metal.append(sling_swivel('swivel_front', 0.812, -0.036))
    # Redfield one-piece base over the bridge and ring, two split rings, the Weaver M73B1 (19 mm tube)
    ZSc = 0.0405
    r = 0.00953
    metal.append(prism('mount_base', [(-0.0080, 0.0130), (0.0080, 0.0130), (0.0090, 0.0190), (0.0078, 0.0205), (-0.0078, 0.0205), (-0.0090, 0.0190)], 0.415, 0.585, 'X', bevel=0.0006))
    for k, x in enumerate((0.448, 0.552)):
        metal.append(prism(f'ring_stem{k}', [(-0.0055, 0.0200), (0.0055, 0.0200), (0.0042, ZSc - r - 0.0010), (-0.0042, ZSc - r - 0.0010)], x - 0.006, x + 0.006, 'X', bevel=0.0004))
        ring = W.lathe(f'ring{k}', [(x - 0.0065, r - 0.0002), (x - 0.0065, r + 0.0022), (x + 0.0065, r + 0.0022), (x + 0.0065, r - 0.0002), (x - 0.0065, r - 0.0002)], segs=32, closed=False)
        ring.location.z = ZSc
        metal.append(ring)
        for side in (-1, 1):
            metal.append(W.cyl(f'windage{k}{side}', 0.0028, 0.006, (x, side * 0.012, 0.0185), axis='Y', segs=12))
    x0, x1 = 0.330, 0.610
    tube = W.lathe('scope', [(x0, 0), (x0, 0.0128), (x0 + 0.040, 0.0128), (x0 + 0.058, r), (x1 - 0.012, r), (x1 - 0.006, 0.0102), (x1, 0.0102), (x1, 0)], segs=32)
    tube.location.z = ZSc
    metal.append(tube)
    metal.append(W.cyl('turret_top', 0.0062, 0.012, (0.500, 0, ZSc + r + 0.004), axis='Z', segs=18))
    metal.append(W.cyl('turret_side', 0.0062, 0.012, (0.500, -(r + 0.004), ZSc), axis='Y', segs=18))
    # Bolt: body, cocking piece, the bent handle with its knob
    bolt = [
        W.cyl('bolt_body', 0.0090, 0.112, (0.462, 0, 0.0035), segs=20),
        W.lathe('shroud', [(0.355, 0), (0.355, 0.0080), (0.366, 0.0112), (0.405, 0.0112), (0.407, 0)], segs=36),
        W.rod('bolt_root', (0.420, -0.004, 0.006), (0.420, -0.028, 0.004), 0.0052),
        W.rod('bolt_stem', (0.420, -0.028, 0.004), (0.408, -0.046, -0.020), 0.0045),
        W.sphere('bolt_knob', 0.0100, (0.406, -0.049, -0.026), segs=18),
    ]
    steel = parkerized('steel')
    points = {
        'grip': (0.395, 0, -0.050), 'support': (0.760, 0, -0.018), 'muzzle': (1.097, 0, 0),
        # through the telescope: the ocular and the objective on the scope axis
        'sight_rear': (0.335, 0, ZSc), 'sight_front': (0.605, 0, ZSc), 'ejection': (0.50, -0.016, 0.012),
    }
    finish('m1903a4', wood, metal, ('bolt', bolt, steel), points, walnut(), steel, baker=P.bake)


# ------------------------------------------------------------------------------------------------
# Thompson Submachine Gun, Caliber .45, M1A1 (1942). 813 mm, barrel 267 mm (10.5 in) without fins or compensator,
# 4.8 kg empty. Blowback, about 700 rounds a minute; 20- and 30-round box magazines (no drum on the M1/M1A1).
# Fixed walnut butt, horizontal fore-end, pistol grip, the cocking knob on the right side, the fire selector and
# safety on the left. Sights: the fixed L-shaped rear peep between protective ears, a blade at the muzzle. The
# sight line height (32 mm) is an estimate from photographs.
# ------------------------------------------------------------------------------------------------
def thompson():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, -0.022, -0.140, 0.040), (0.010, -0.020, -0.141, 0.043), (0.080, -0.017, -0.126, 0.044), (0.200, -0.010, -0.086, 0.040),
                                (0.262, -0.006, -0.060, 0.034), (0.290, -0.006, -0.046, 0.030)], ring=24, power=2.7))
    metal.append(W.loft('buttplate', [(-0.005, -0.021, -0.140, 0.040), (0.002, -0.021, -0.141, 0.0430)], ring=24, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.120, -0.122, side=True, y=0.022))
    # Upper receiver (milled, flat sides), the trigger frame under it, the barrel
    metal.append(W.box('receiver', (0.246, 0.031, 0.042), (0.408, 0, 0.000), bevel=0.0030))
    metal.append(W.box('frame', (0.180, 0.028, 0.026), (0.385, 0, -0.033), bevel=0.0025))
    metal.append(W.box('ejection_port', (0.032, 0.0010, 0.010), (0.440, -0.0158, 0.006), bevel=0.0003))
    metal.append(W.lathe('barrel', [(0.528, 0), (0.528, 0.0135), (0.545, 0.0118), (0.800, 0.0110), (0.813, 0.0104), (0.813, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0058, 0.002, (0.8135, 0, 0), segs=16))
    # Horizontal walnut fore-end on its screw
    wood.append(W.loft('forend', [(0.548, -0.010, -0.040, 0.030), (0.556, -0.008, -0.046, 0.034), (0.700, -0.008, -0.046, 0.034), (0.716, -0.010, -0.040, 0.030)], ring=20, power=2.6))
    # Pistol grip, trigger guard, trigger, levers, magazine catch and housing
    wood.append(W.loft_path('pistol_grip', [(0.338, -0.044, 0.034, 0.028), (0.332, -0.066, 0.038, 0.031), (0.320, -0.100, 0.040, 0.032), (0.310, -0.132, 0.038, 0.030), (0.306, -0.142, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0026, math.radians(190), math.radians(350), (0.372, 0, -0.046), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.018), (0.370, 0, -0.056), bevel=0.0010, rot=(0, math.radians(-14), 0)))
    metal.append(W.box('selector', (0.014, 0.004, 0.006), (0.318, 0.0170, -0.016), bevel=0.0010))
    metal.append(W.box('safety', (0.014, 0.004, 0.006), (0.345, 0.0170, -0.016), bevel=0.0010))
    metal.append(W.box('mag_housing', (0.044, 0.032, 0.020), (0.452, 0, -0.050), bevel=0.0020))
    metal.append(W.box('mag_catch', (0.008, 0.010, 0.010), (0.426, 0, -0.050), bevel=0.0010))
    # 30-round box magazine (the `magazine` node)
    mag.append(W.box('mag_body', (0.034, 0.024, 0.240), (0.452, 0, -0.165), bevel=0.0015))
    mag.append(W.box('mag_floor', (0.038, 0.027, 0.006), (0.452, 0, -0.286), bevel=0.0012))
    for side in (-1, 1):
        mag.append(W.box(f'mag_rib{side}', (0.022, 0.0012, 0.200), (0.452, side * 0.0124, -0.170), bevel=0.0004))
    # Cocking knob on the right (the moving `bolt` node)
    bolt = [W.rod('cocking_stem', (0.480, -0.015, 0.010), (0.480, -0.024, 0.010), 0.0030, segs=10),
            W.cyl('cocking_knob', 0.0068, 0.009, (0.480, -0.028, 0.010), axis='Y', segs=20, bevel=0.0012)]
    # Sights, line 32 mm over the bore. Rear: the fixed peep with its two protective ears on the receiver; front: a
    # blade on a base clamped round the muzzle.
    ZS = 0.032
    sights = []
    xr = 0.302
    sights.append(W.box('rs_base', (0.026, 0.020, 0.005), (0.308, 0, 0.0230), bevel=0.0010))
    for side in (-1, 1):
        y0 = side * 0.0070
        sights.append(prism(f'rs_ear{side}', [(0.296, 0.0225), (0.320, 0.0225), (0.318, 0.0270), (0.306, ZS + 0.0060), (0.298, ZS + 0.0060), (0.296, ZS + 0.0040)], min(y0, y0 + side * 0.0020), max(y0, y0 + side * 0.0020), 'Y', bevel=0.0003))
    sights.append(W.box('rs_leaf', (0.0025, 0.0090, ZS - 0.0030 - 0.0230), (xr, 0, (ZS - 0.0030 + 0.0230) / 2), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0011, 0.0040, 0.0025))
    xf = 0.800
    sights.append(W.cyl('fs_collar', 0.0128, 0.012, (xf, 0, 0), segs=24, bevel=0.0005))
    sights.append(prism('fs_base', [(xf - 0.006, 0.0110), (xf + 0.006, 0.0110), (xf + 0.004, 0.0200), (xf - 0.003, 0.0205)], -0.0040, 0.0040, 'Y', bevel=0.0004))
    sights.append(post('fs_blade', xf, 0.0028, 0.0022, 0.0195, ZS))
    steel = parkerized('steel')
    points = {
        'grip': (0.326, 0, -0.082), 'support': (0.630, 0, -0.034), 'muzzle': (0.813, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.440, -0.016, 0.006), 'mag': (0.452, 0, -0.140),
    }
    finish('thompson', wood, metal, ('bolt', bolt, steel), points, walnut(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, parkerized('mag_steel', wear=1.1))])


# ------------------------------------------------------------------------------------------------
# Browning Automatic Rifle, Caliber .30, M1918A2. 1.214 m, barrel 610 mm, 8.8 kg empty (about 9 kg with the
# bipod). Gas-operated, automatic only, with two rates set by the rate reducer in the butt: slow about 300-450
# and fast about 500-650 rounds a minute; 20-round box magazine. The A2 has the bipod with skid feet on the
# flash hider, the shortened fore-end, the rate selector on the left of the trigger guard and a straight
# wrist (no pistol grip). Sights: a folding leaf with the peep aperture at the rear of the receiver, a blade
# between ears at the muzzle (sight line 50 mm over the bore, as on the Polish wz. 28 which is the same rifle).
# ------------------------------------------------------------------------------------------------
def bar_a2():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, 0.002, -0.122, 0.040), (0.010, 0.003, -0.124, 0.043), (0.090, 0.001, -0.106, 0.044), (0.200, -0.008, -0.076, 0.038),
                                (0.262, -0.014, -0.068, 0.032), (0.300, -0.013, -0.072, 0.033), (0.328, -0.010, -0.052, 0.036)], ring=24, power=2.6))
    metal.append(W.loft('buttplate', [(-0.006, 0.002, -0.122, 0.040), (0.002, 0.0025, -0.123, 0.042)], ring=24, power=2.6))
    metal.append(W.box('rec', (0.292, 0.036, 0.060), (0.471, 0, -0.009), bevel=0.0030))
    metal.append(W.box('trigger_group', (0.110, 0.030, 0.020), (0.392, 0, -0.048), bevel=0.0025))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0028, math.radians(185), math.radians(355), (0.385, 0, -0.058), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.022), (0.383, 0, -0.068), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    metal.append(W.box('rate_selector', (0.016, 0.004, 0.008), (0.410, 0.0170, -0.044), bevel=0.0010))
    metal.append(W.box('ejection_cover', (0.060, 0.004, 0.022), (0.480, -0.019, 0.004), bevel=0.0008))
    metal.append(W.box('mag_well', (0.080, 0.034, 0.010), (0.500, 0, -0.042), bevel=0.0015))
    metal.append(W.box('cocking_track', (0.120, 0.003, 0.008), (0.520, 0.0185, -0.010), bevel=0.0005))
    # Barrel, gas cylinder under it, the short fore-end, gas block, front sight base, flash hider
    metal.append(W.lathe('barrel', [(0.615, 0), (0.615, 0.0155), (0.650, 0.0145), (0.950, 0.0122), (1.150, 0.0108), (1.150, 0)], segs=28))
    metal.append(W.cyl('gas_tube', 0.0090, 0.320, (0.785, 0, -0.030), segs=16))
    wood.append(W.loft('forend', [(0.626, -0.012, -0.050, 0.036), (0.640, -0.010, -0.054, 0.040), (0.800, -0.010, -0.050, 0.038), (0.812, -0.014, -0.046, 0.034)], ring=20, power=2.6))
    metal.append(W.box('gas_block', (0.030, 0.030, 0.054), (0.958, 0, -0.012), bevel=0.0030))
    metal.append(W.lathe('flash_hider', [(1.148, 0), (1.148, 0.0140), (1.160, 0.0140), (1.214, 0.0172), (1.214, 0.0110), (1.200, 0.0095), (1.200, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0040, 0.002, (1.2005, 0, 0), segs=14))
    # Bipod: clamp on the flash hider, legs folded back along the barrel, skid feet
    metal.append(W.cyl('bipod_clamp', 0.0175, 0.016, (1.150, 0, 0), segs=24, bevel=0.0006))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.146, side * 0.014, -0.010), (0.870, side * 0.024, -0.052), 0.0050, segs=10))
        metal.append(W.box(f'skid{side}', (0.040, 0.010, 0.006), (0.862, side * 0.024, -0.058), bevel=0.0015, rot=(0, math.radians(-8), 0)))
    metal.append(sling_swivel('swivel_rear', 0.130, -0.110))
    metal.append(sling_swivel('swivel_front', 0.950, -0.044))
    # 20-round box magazine (the `magazine` node)
    mag.append(W.box('mag_body', (0.074, 0.030, 0.100), (0.500, 0, -0.095), bevel=0.0018))
    mag.append(W.box('mag_floor', (0.078, 0.032, 0.006), (0.500, 0, -0.146), bevel=0.0012))
    # Cocking handle on the left (the `bolt` node)
    bolt = [W.rod('cocking', (0.540, 0.019, -0.010), (0.540, 0.036, -0.010), 0.0045),
            W.box('cocking_tip', (0.012, 0.012, 0.010), (0.540, 0.040, -0.010), bevel=0.0020)]
    ZS = 0.050
    xr = 0.345
    sights = []
    sights.append(prism('rs_base', [(xr - 0.020, 0.0205), (xr + 0.020, 0.0205), (xr + 0.020, 0.0265), (xr + 0.015, 0.0285), (xr - 0.015, 0.0285), (xr - 0.020, 0.0260)], -0.0125, 0.0125, 'Y', bevel=0.0008))
    sights.append(W.cyl('rs_hinge', 0.0024, 0.0190, (xr, 0, 0.0295), axis='Y', segs=14))
    for side in (-1, 1):
        sights.append(W.box(f'rs_bar{side}', (0.0030, 0.0026, 0.0340), (xr, side * 0.0058, 0.0450), bevel=0.0003))
    sights.append(W.box('rs_top', (0.0030, 0.0142, 0.0028), (xr, 0, 0.0620), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0017, 0.0062, 0.0032))
    for side in (-1, 1):
        sights.append(W.box(f'rs_slide{side}', (0.0050, 0.0030, 0.0110), (xr, side * 0.0062, ZS), bevel=0.0004))
    xf = 1.120
    sights.append(W.cyl('fs_collar', 0.0132, 0.012, (xf, 0, 0), segs=24, bevel=0.0005))
    sights.append(prism('fs_tower', [(xf - 0.007, 0.0090), (xf + 0.007, 0.0090), (xf + 0.0065, 0.0370), (xf - 0.0035, 0.0375), (xf - 0.007, 0.0340)], -0.0046, 0.0046, 'Y', bevel=0.0005))
    sights.append(post('fs_blade', xf, 0.0030, 0.0024, 0.0360, ZS))
    sights.extend(ears('fs_ear', xf, 0.0120, 0.0088, 0.0018, 0.0290, ZS + 0.0025))
    steel = parkerized('steel')
    points = {
        'grip': (0.318, 0, -0.060), 'support': (0.720, 0, -0.050), 'muzzle': (1.214, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.480, -0.019, 0.004), 'mag': (0.500, 0, -0.095),
    }
    finish('bar', wood, metal, ('bolt', bolt, steel), points, walnut(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, parkerized('mag_steel', wear=1.1))])


# ------------------------------------------------------------------------------------------------
# Pistol, Caliber .45, M1911A1. 216 mm, barrel 127 mm, 1.1 kg, 7-round magazine. Arched mainspring housing,
# short trigger, grip safety with its tang, the brown plastic grips of the war years, Parkerized. Sights: a
# small fixed rear sight with a square notch, the half-moon front blade staked in the slide.
# ------------------------------------------------------------------------------------------------
def m1911():
    W.reset()
    metal, grips = [], []
    metal.append(W.box('slide', (0.196, 0.0235, 0.0250), (0.110, 0, 0.0045), bevel=0.0022))
    for k in range(9):
        metal.append(W.box(f'serr{k}', (0.0016, 0.0242, 0.017), (0.018 + k * 0.0036, 0, 0.0045), bevel=0.0003))
    metal.append(W.cyl('bushing', 0.0098, 0.010, (0.205, 0, 0.000), segs=20))
    metal.append(W.cyl('bore', 0.0056, 0.003, (0.2095, 0, 0.000), segs=14))
    metal.append(W.box('frame', (0.150, 0.0215, 0.012), (0.100, 0, -0.0145), bevel=0.0015))
    path = [(0.040, -0.014), (0.032, -0.042), (0.021, -0.076), (0.011, -0.108), (0.008, -0.118)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.0225) for (x, z), d in zip(path, (0.044, 0.044, 0.042, 0.041, 0.038))], ring=20, power=3.4))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.0310) for (x, z), d in zip(path[1:-1], (0.036, 0.035, 0.034))], ring=20, power=3.0))
    metal.append(W.box('grip_safety', (0.020, 0.016, 0.010), (0.008, 0, -0.012), bevel=0.0025, rot=(0, math.radians(-15), 0)))
    metal.append(W.box('mainspring', (0.008, 0.020, 0.070), (0.008, 0, -0.080), bevel=0.0030, rot=(0, math.radians(-18), 0)))
    metal.append(W.torus_arc('trigger_guard', 0.019, 0.0026, math.radians(190), math.radians(350), (0.072, 0, -0.024), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.010, 0.012), (0.067, 0, -0.026), bevel=0.0012))
    metal.append(W.box('hammer', (0.010, 0.008, 0.016), (0.004, 0, 0.012), bevel=0.0015, rot=(0, math.radians(22), 0)))
    metal.append(W.box('thumb_safety', (0.016, 0.004, 0.006), (0.030, 0.0128, -0.006), bevel=0.0008))
    metal.append(W.box('slide_stop', (0.026, 0.003, 0.007), (0.085, 0.0124, -0.008), bevel=0.0008))
    metal.append(W.box('mag_base', (0.034, 0.022, 0.006), (0.008, 0, -0.121), bevel=0.0015, rot=(0, math.radians(18), 0)))
    ZS = 0.0215
    sights = [notch_plate('rs', 0.0150, 0.0060, 0.0110, 0.0165, ZS, 'square', half=0.0015, depth=0.0020, bevel=0.0002)]
    sights.append(prism('rs_dovetail', [(-0.0060, 0.0165), (0.0060, 0.0165), (0.0050, 0.0175), (-0.0050, 0.0175)], 0.0150, 0.0210, 'X'))
    xf = 0.192
    sights.append(prism('fs', [(xf - 0.006, 0.0165), (xf + 0.006, 0.0165), (xf + 0.004, 0.0195), (xf + 0.0015, ZS), (xf - 0.0015, ZS), (xf - 0.0045, 0.0190)], -0.0012, 0.0012, 'Y', bevel=0.0001))
    steel = parkerized('steel')
    points = {
        'grip': (0.012, 0, -0.055), 'support': (0.010, 0.012, -0.065), 'muzzle': (0.210, 0, 0.000),
        'sight_rear': (0.0180, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.112, -0.012, 0.012),
    }
    finish('m1911', grips, metal, None, points, P.bakelite('grips', (0.045, 0.022, 0.012), rough=0.55), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat())])


# ------------------------------------------------------------------------------------------------
# Hand Grenade, Fragmentation, Mk 2 (Mk II): the cast-iron "pineapple", 595 g, about 57 g of TNT (flaked TNT
# from 1943; earlier ones held EC powder), the M204 (or M10A3) fuze with its lever and pin, 4-5 s delay.
# Olive drab from 1943 (yellow was kept for practice and the early war). Grip point on the lever side.
# ------------------------------------------------------------------------------------------------
def mk2():
    W.reset()
    body, fuze = [], []
    # Body along +X: rounded base, 8 columns x 5 rows of segments (the serrations), the threaded neck
    prof = [(0.000, 0), (0.002, 0.012), (0.008, 0.021), (0.020, 0.0270), (0.045, 0.0285), (0.068, 0.0262), (0.080, 0.0200), (0.086, 0.0130), (0.088, 0.0110), (0.088, 0)]
    body.append(W.lathe('body', prof, segs=24))
    for row in range(5):
        x = 0.014 + row * 0.0145
        rr = [0.0230, 0.0270, 0.0285, 0.0275, 0.0240][row]
        for col in range(8):
            a = math.radians(col * 45 + (0 if row % 2 == 0 else 0))
            body.append(W.box(f'seg{row}_{col}', (0.0118, 0.0150, 0.0042), (x, rr * math.cos(a), rr * math.sin(a)), bevel=0.0016, rot=(a - math.pi / 2, 0, 0)))
    # Fuze: neck, body, the lever (spoon) down the side, the striker hinge, the pin and its ring
    fuze.append(W.cyl('fuze_neck', 0.0100, 0.0060, (0.0910, 0, 0), segs=18))
    fuze.append(W.lathe('fuze', [(0.094, 0), (0.094, 0.0092), (0.112, 0.0088), (0.116, 0.0062), (0.116, 0)], segs=18))
    fuze.append(W.box('lever_top', (0.010, 0.014, 0.003), (0.114, 0, 0.0105), bevel=0.0006))
    fuze.append(W.box('lever', (0.070, 0.013, 0.0025), (0.080, 0, 0.0305), bevel=0.0006, rot=(0, math.radians(8), 0)))
    fuze.append(W.cyl('pin', 0.0012, 0.030, (0.104, 0, 0.004), axis='Y', segs=8))
    fuze.append(W.torus_arc('ring', 0.012, 0.0013, 0, 2 * math.pi, (0.104, 0.028, 0.004), segs=20, tube=6))
    # PBR finishes (pbr.py) like the weapons: matt olive drab chipped on the serrations, a darker steel fuze
    groups = [('paint', body, P.army_paint('od', (0.060, 0.064, 0.034), rough=0.8, chip=1.2, dirt=0.2, z_ground=-0.6, z_clean=-0.5)),
              ('metal', fuze, P.blued_steel('fuze_steel', blue=(0.05, 0.05, 0.048), wear=0.8, rough=0.55, matte=True))]
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        P.bake(ob, size=512, name=f'mk2_{label}')
        objs.append(ob)
    empties = [W.empty(k, v) for k, v in {'grip': (0.060, 0, 0.020), 'center': (0.055, 0, 0)}.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, 'mk2.glb'), objs + empties)
    print('EXPORTED mk2', sum(len(o.data.polygons) for o in objs), 'faces')


# ------------------------------------------------------------------------------------------------
# Maschinenpistole 40. 833 mm with the stock out (630 folded), barrel 251 mm, 4.0 kg, 32-round magazine, about
# 500 rounds a minute. The MP 38 simplified for mass production: smooth receiver tube, stamped steel lower frame,
# the ribbed magazine housing without the round hole, Bakelite grip panels. Sights as the MP 38: a fixed 100 m
# V notch with the 200 m flip leaf, a hooded barleycorn at the muzzle.
# ------------------------------------------------------------------------------------------------
def mp40():
    W.reset()
    metal, grip, mag = [], [], []
    metal.append(W.lathe('receiver', [(0.000, 0), (0.000, 0.0150), (0.010, 0.0185), (0.255, 0.0185), (0.262, 0.0165), (0.300, 0.0160), (0.302, 0)], segs=32))
    metal.append(W.lathe('barrel', [(0.300, 0), (0.300, 0.0105), (0.330, 0.0100), (0.335, 0.0090), (0.515, 0.0090), (0.518, 0.0082), (0.518, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.003, (0.5185, 0, 0), segs=14))
    metal.append(W.box('rest_bar', (0.090, 0.016, 0.012), (0.470, 0, -0.016), bevel=0.0015))
    metal.append(W.box('mag_well', (0.036, 0.028, 0.065), (0.230, 0, -0.045), bevel=0.0015))
    for k in range(3):
        metal.append(W.box(f'well_rib{k}', (0.004, 0.0295, 0.052), (0.218 + k * 0.012, 0, -0.045), bevel=0.0008))
    mag.append(W.box('mag_body', (0.030, 0.024, 0.245), (0.230, 0, -0.180), bevel=0.0018))
    mag.append(W.box('mag_rib', (0.006, 0.025, 0.200), (0.230, 0, -0.180), bevel=0.0006))
    mag.append(W.box('mag_floor', (0.034, 0.027, 0.006), (0.230, 0, -0.303), bevel=0.0012))
    # Stamped lower frame, Bakelite grip panels, trigger guard, trigger
    metal.append(W.loft('frame', [(0.020, -0.012, -0.030, 0.026), (0.040, -0.012, -0.033, 0.028), (0.190, -0.012, -0.033, 0.028), (0.205, -0.012, -0.028, 0.024)], ring=20, power=3.0))
    metal.append(W.loft_path('grip_frame', [(0.066, -0.026, 0.032, 0.022), (0.060, -0.050, 0.036, 0.022), (0.051, -0.085, 0.038, 0.022), (0.043, -0.118, 0.036, 0.022), (0.040, -0.130, 0.030, 0.020)], ring=20, power=2.8))
    grip.append(W.loft_path('pistol_grip', [(0.062, -0.040, 0.034, 0.030), (0.055, -0.070, 0.038, 0.031), (0.047, -0.105, 0.037, 0.030), (0.043, -0.122, 0.033, 0.028)], ring=20, power=2.8))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0024, math.radians(190), math.radians(350), (0.105, 0, -0.033), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.020), (0.100, 0, -0.045), bevel=0.001, rot=(0, math.radians(-15), 0)))
    for side in (-1, 1):
        metal.append(W.rod(f'strut{side}', (0.010, side * 0.013, -0.028), (-0.290, side * 0.013, -0.036), 0.0045, segs=10))
    metal.append(W.box('butt', (0.012, 0.042, 0.100), (-0.296, 0, -0.068), bevel=0.003))
    metal.append(W.box('stock_hinge', (0.030, 0.034, 0.020), (0.005, 0, -0.030), bevel=0.002))
    metal.append(W.box('cocking_slot', (0.150, 0.0020, 0.006), (0.150, 0.0186, 0.002), bevel=0.0004))
    bolt = [W.cyl('cocking_stem', 0.0035, 0.024, (0.180, 0.026, 0.002), axis='Y', segs=10), W.sphere('cocking_knob', 0.0065, (0.180, 0.039, 0.002), segs=12)]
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
    steel = blued('steel', matte=True)
    points = {
        'grip': (0.055, 0, -0.060), 'support': (0.230, 0, -0.090), 'muzzle': (0.520, 0, 0),
        'sight_rear': (0.19875, 0, ZS), 'sight_front': (0.506, 0, ZS), 'ejection': (0.235, -0.019, 0.004), 'mag': (0.230, 0, -0.150),
    }
    finish('mp40', grip, metal, ('bolt', bolt, steel), points, P.bakelite('bakelite', (0.030, 0.014, 0.008)), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat(False)), ('magazine', mag, blued('mag_steel', wear=1.1, matte=True))])


# ------------------------------------------------------------------------------------------------
# Maschinengewehr 42. 1.22 m, barrel 533 mm, 11.6 kg with the bipod, about 1,200 rounds a minute (1,200-1,500),
# belt fed; the 50-round belt drum (Gurttrommel 34) clipped to the left of the feed. Stamped receiver, the
# square perforated barrel jacket with the barrel-change opening on the right, the conical muzzle booster,
# the bipod at the front of the jacket (folded back), Bakelite butt and pistol grip. Sights: the tangent rear
# sight on the front of the receiver (V notch) and the folding front post on the jacket; sight line about
# 58 mm over the bore (estimated from drawings).
# ------------------------------------------------------------------------------------------------
def mg42():
    W.reset()
    bake, metal, drum = [], [], []
    bake.append(W.loft('stock', [(0.000, 0.010, -0.110, 0.038), (0.008, 0.011, -0.112, 0.042), (0.060, 0.010, -0.100, 0.044), (0.150, 0.007, -0.074, 0.040),
                                 (0.215, 0.006, -0.050, 0.036), (0.250, 0.006, -0.034, 0.040), (0.262, 0.006, -0.031, 0.044)], ring=24, power=2.8))
    metal.append(W.loft('buttplate', [(-0.004, 0.010, -0.110, 0.038), (0.003, 0.0105, -0.111, 0.041)], ring=24, power=2.6))
    # Stamped receiver (rounded box), the feed cover with its crowned top, the feed tray, cocking handle (right)
    metal.append(W.loft('receiver', [(0.258, 0.022, -0.030, 0.046), (0.262, 0.024, -0.032, 0.050), (0.520, 0.024, -0.032, 0.050), (0.526, 0.022, -0.030, 0.048)], ring=24, power=4.5))
    crown = [(-0.0255, 0.0170), (0.0255, 0.0170), (0.0255, 0.0300)] + [(0.0255 * math.cos(math.radians(a)), 0.0300 + 0.0065 * math.sin(math.radians(a))) for a in range(15, 180, 15)] + [(-0.0255, 0.0300)]
    metal.append(prism('feed_cover', crown, 0.385, 0.522, 'X', bevel=0.0012))
    metal.append(W.box('feed_tray', (0.070, 0.108, 0.010), (0.470, 0, 0.012), bevel=0.0020))
    metal.append(W.box('cover_latch', (0.012, 0.034, 0.012), (0.378, 0, 0.030), bevel=0.0020))
    metal.append(W.box('cocking_slot', (0.120, 0.0020, 0.008), (0.420, -0.0252, -0.004), bevel=0.0004))
    metal.append(W.rod('cocking', (0.470, -0.025, -0.004), (0.470, -0.044, -0.004), 0.0050))
    metal.append(W.box('cocking_tip', (0.014, 0.010, 0.022), (0.470, -0.048, -0.004), bevel=0.0025))
    # Square barrel jacket: a four-sided tube, ventilation slots on top and both sides, the long barrel-change
    # opening on the right, the barrel inside
    jr = 0.0240 * math.sqrt(2)
    jacket = W.lathe('jacket', [(0.520, jr - 0.0025), (0.520, jr), (1.040, jr), (1.040, jr - 0.0025), (0.520, jr - 0.0025)], segs=4, closed=False)
    jacket.rotation_euler.x = math.radians(45)
    W.select_only(jacket)
    bpy.ops.object.transform_apply(rotation=True)
    holes = [(0.600 + i * 0.054, a) for i in range(8) for a in (0, 90)]
    perforate(jacket, holes, r=0.0055, stretch_x=2.4)
    slot = W.box('slot_cut', (0.200, 0.030, 0.020), (0.700, -0.030, 0.000), bevel=0)
    cut(jacket, [slot])
    metal.append(jacket)
    metal.append(W.lathe('barrel', [(0.520, 0), (0.520, 0.0125), (1.040, 0.0105), (1.040, 0)], segs=20))
    metal.append(W.lathe('booster', [(1.035, 0), (1.035, 0.0230), (1.060, 0.0225), (1.075, 0.0175), (1.170, 0.0165), (1.200, 0.0220), (1.218, 0.0225), (1.218, 0.0075), (1.205, 0.0065), (1.205, 0)], segs=28))
    # Bipod on the front of the jacket, legs folded back under it
    metal.append(W.box('bipod_mount', (0.030, 0.040, 0.020), (1.020, 0, -0.030), bevel=0.0030))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.015, side * 0.012, -0.036), (0.700, side * 0.020, -0.046), 0.0055, segs=10))
        metal.append(W.box(f'foot{side}', (0.030, 0.012, 0.010), (0.694, side * 0.021, -0.050), bevel=0.0015))
    # Pistol grip, trigger housing, guard, trigger
    bake.append(W.loft_path('pistol_grip', [(0.330, -0.030, 0.034, 0.028), (0.322, -0.056, 0.038, 0.031), (0.310, -0.094, 0.040, 0.032), (0.300, -0.124, 0.038, 0.030), (0.297, -0.134, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.box('trigger_housing', (0.095, 0.030, 0.020), (0.350, 0, -0.038), bevel=0.0030))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0026, math.radians(185), math.radians(355), (0.362, 0, -0.046), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.022), (0.360, 0, -0.058), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # 50-round belt drum (the `magazine` node) on the left of the feed, with its handle and the belt entry
    d = W.lathe('drum', [(0.430, 0), (0.430, 0.050), (0.435, 0.054), (0.505, 0.054), (0.510, 0.050), (0.510, 0)], segs=32)
    d.location = (0.0, 0.088, -0.034)
    drum.append(d)
    drum.append(W.torus_arc('drum_handle', 0.022, 0.0028, 0, math.pi, (0.470, 0.088, 0.020), segs=14, tube=6))
    drum.append(W.box('belt_entry', (0.040, 0.040, 0.018), (0.470, 0.052, 0.008), bevel=0.0020))
    ZS = 0.058
    sights = []
    xr = 0.5350
    sights.append(prism('rs_base', [(0.522, 0.0230), (0.572, 0.0230), (0.572, 0.0290), (0.560, 0.0325), (0.528, 0.0325), (0.522, 0.0300)], -0.0115, 0.0115, 'Y', bevel=0.0008))
    for side in (-1, 1):
        y0 = side * 0.0105
        sights.append(prism(f'rs_cam{side}', [(0.540, 0.030), (0.571, 0.030), (0.571, 0.0340)] + [(0.571 - 0.031 * i / 8, 0.0340 + 0.0065 * math.sin(math.pi / 2 * i / 8)) for i in range(1, 9)], min(y0, y0 + side * 0.0018), max(y0, y0 + side * 0.0018), 'Y', bevel=0.0003))
    sights.append(W.cyl('rs_hinge', 0.0024, 0.0200, (0.5365, 0, 0.0330), axis='Y', segs=14))
    sights.append(notch_plate('rs_leaf', xr - 0.0015, 0.0030, 0.0150, 0.0310, ZS, 'V', half=0.0026, depth=0.0024))
    sights.append(prism('rs_slider', [(-0.0088, 0.0380), (0.0088, 0.0380), (0.0088, 0.0435), (-0.0088, 0.0435)], 0.5340, 0.5400, 'X', bevel=0.0005))
    xf = 1.012
    sights.append(prism('fs_block', [(xf - 0.012, 0.0240), (xf + 0.012, 0.0240), (xf + 0.011, 0.0310), (xf - 0.010, 0.0310)], -0.0080, 0.0080, 'Y', bevel=0.0008))
    sights.append(W.cyl('fs_hinge', 0.0024, 0.0175, (xf, 0, 0.0320), axis='Y', segs=14))
    sights.append(barleycorn('fs_post', xf, 0.0035, 0.0042, 0.0310, ZS, shoulder=ZS - 0.0040))
    steel = blued('steel', wear=0.8, matte=True)
    points = {
        'grip': (0.312, 0, -0.078), 'support': (0.200, 0, -0.080), 'muzzle': (1.218, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.44, 0, -0.03), 'mag': (0.470, 0.088, -0.034),
    }
    finish('mg42', bake, metal, None, points, P.bakelite('bakelite', (0.026, 0.013, 0.008)), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat(False)), ('magazine', drum, blued('drum_steel', wear=1.0, matte=True))])


# ------------------------------------------------------------------------------------------------
# Walther P 38. 216 mm, barrel 125 mm, 0.8 kg, 8 rounds 9 mm. The slide is open over the front half of the
# barrel; exposed hammer, black Bakelite grips, the slide-mounted safety/decocker on the left. Sights: a U notch
# on the rear of the slide, the blade on the front bridge of the slide.
# ------------------------------------------------------------------------------------------------
def p38():
    W.reset()
    metal, grips = [], []
    metal.append(W.box('slide_rear', (0.112, 0.0235, 0.0260), (0.058, 0, 0.0040), bevel=0.0022))
    for side in (-1, 1):
        metal.append(W.box(f'slide_rail{side}', (0.070, 0.0045, 0.0170), (0.148, side * 0.0095, -0.0005), bevel=0.0012))
    metal.append(W.box('slide_bridge', (0.010, 0.0235, 0.0220), (0.181, 0, 0.0020), bevel=0.0020))
    metal.append(W.lathe('barrel', [(0.060, 0), (0.060, 0.0076), (0.192, 0.0074), (0.194, 0.0068), (0.194, 0)], segs=24))
    metal.append(W.cyl('bore', 0.0045, 0.002, (0.1945, 0, 0), segs=14))
    metal.append(W.box('safety', (0.010, 0.006, 0.012), (0.010, 0.0145, 0.010), bevel=0.0012))
    metal.append(W.box('frame', (0.150, 0.0205, 0.012), (0.098, 0, -0.0150), bevel=0.0015))
    path = [(0.036, -0.014), (0.028, -0.042), (0.018, -0.076), (0.009, -0.106), (0.007, -0.116)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.0215) for (x, z), d in zip(path, (0.040, 0.041, 0.040, 0.039, 0.036))], ring=20, power=3.2))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.0300) for (x, z), d in zip(path[1:-1], (0.035, 0.034, 0.033))], ring=20, power=2.8))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0028, math.radians(190), math.radians(350), (0.070, 0, -0.024), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.016), (0.065, 0, -0.028), bevel=0.0012, rot=(0, math.radians(-10), 0)))
    metal.append(W.torus_arc('hammer', 0.0060, 0.0020, 0, 2 * math.pi, (-0.004, 0, 0.012), rot=(0, math.radians(15), 0), segs=14, tube=6))
    metal.append(W.box('mag_base', (0.032, 0.021, 0.006), (0.006, 0, -0.119), bevel=0.0015, rot=(0, math.radians(16), 0)))
    metal.append(W.box('lanyard', (0.006, 0.004, 0.010), (-0.002, 0.012, -0.112), bevel=0.0008))
    ZS = 0.0205
    sights = [notch_plate('rs', 0.0040, 0.0050, 0.0115, 0.0165, ZS, 'U', half=0.0016, depth=0.0018, bevel=0.0002)]
    xf = 0.181
    sights.append(prism('fs', [(xf - 0.004, 0.0125), (xf + 0.004, 0.0125), (xf + 0.003, ZS - 0.001), (xf + 0.0008, ZS), (xf - 0.0008, ZS), (xf - 0.003, ZS - 0.001)], -0.0011, 0.0011, 'Y', bevel=0.0001))
    steel = blued('steel', wear=1.0)
    points = {
        'grip': (0.010, 0, -0.054), 'support': (0.008, 0.012, -0.064), 'muzzle': (0.194, 0, 0.000),
        'sight_rear': (0.0065, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.090, -0.012, 0.012),
    }
    finish('p38', grips, metal, None, points, P.bakelite('grips', (0.012, 0.010, 0.009), rough=0.45), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat(False))])


# ------------------------------------------------------------------------------------------------
# Gewehr 43 (also K 43). 1.130 m, barrel 546 mm, 4.4 kg, gas-operated semi-automatic (piston above the barrel),
# 10-round detachable box magazine, the cocking handle on the left. Walnut or laminated stock, a wooden top cover
# over the gas cylinder. Sights: a tangent rear sight on the rear of the gas housing, a hooded barleycorn at the
# muzzle; line 34 mm over the bore (estimated). The sniper version carries the Zielfernrohr 4 (4x, 1943) on the
# dovetail rail milled into the right side of the receiver; its mount puts the scope over the bore here.
# ------------------------------------------------------------------------------------------------
def g43(scoped=False):
    W.reset()
    wood, metal, mag = [], [], []
    stock = [
        (0.000, -0.022, -0.150, 0.040), (0.010, -0.020, -0.150, 0.043), (0.060, -0.018, -0.140, 0.045),
        (0.150, -0.020, -0.116, 0.043), (0.240, -0.023, -0.093, 0.039), (0.300, -0.024, -0.080, 0.033),
        (0.335, -0.022, -0.082, 0.030), (0.370, -0.018, -0.090, 0.031), (0.395, -0.014, -0.086, 0.034),
        (0.415, -0.010, -0.062, 0.037), (0.440, -0.008, -0.058, 0.038), (0.590, -0.008, -0.057, 0.038),
        (0.620, -0.008, -0.046, 0.036), (0.700, -0.006, -0.040, 0.034), (0.790, -0.006, -0.036, 0.032), (0.805, -0.006, -0.034, 0.030),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    # (the cover and the gas cylinder stay under the sight line, which runs 34 mm over the bore)
    wood.append(W.loft('top_cover', [(0.690, 0.025, 0.006, 0.026), (0.700, 0.027, 0.006, 0.028), (0.770, 0.026, 0.006, 0.027), (0.782, 0.024, 0.006, 0.026)], ring=20, power=2.6))
    # Receiver (milled, flat sides), the dovetail rail on the right, barrel, gas cylinder over it, bands
    metal.append(W.loft('receiver', [(0.418, 0.014, -0.022, 0.030), (0.424, 0.016, -0.024, 0.032), (0.602, 0.016, -0.024, 0.032), (0.608, 0.014, -0.022, 0.030)], ring=24, power=4.0))
    metal.append(W.box('zf_rail', (0.090, 0.004, 0.014), (0.515, -0.0175, 0.002), bevel=0.0006))
    metal.append(W.lathe('barrel', [(0.600, 0), (0.600, 0.0145), (0.640, 0.0135), (0.800, 0.0120), (1.000, 0.0105), (1.130, 0.0095), (1.130, 0)], segs=36))
    metal.append(W.cyl('bore', 0.0040, 0.002, (1.1305, 0, 0), segs=14))
    metal.append(W.cyl('gas_cyl', 0.0078, 0.300, (0.760, 0, 0.0185), segs=18))
    metal.append(W.box('gas_block', (0.030, 0.024, 0.040), (0.920, 0, 0.0060), bevel=0.0030))
    metal.append(W.loft('band', [(0.790, 0.034, -0.036, 0.034), (0.806, 0.034, -0.036, 0.034)], ring=24, power=2.6))
    metal.append(W.box('bayonet_lug', (0.032, 0.008, 0.010), (0.840, 0, -0.022), bevel=0.0012))
    # 10-round magazine (the `magazine` node) under the receiver, trigger guard, trigger, butt plate
    mag.append(W.box('mag_body', (0.064, 0.026, 0.092), (0.535, 0, -0.072), bevel=0.0018))
    mag.append(W.box('mag_floor', (0.068, 0.029, 0.006), (0.535, 0, -0.118), bevel=0.0012))
    metal.append(W.box('mag_catch', (0.008, 0.016, 0.010), (0.495, 0, -0.050), bevel=0.0012))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.440, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.022), (0.437, 0, -0.070), bevel=0.0012, rot=(0, math.radians(-18), 0)))
    metal.append(W.loft('buttplate', [(-0.004, -0.021, -0.151, 0.041), (0.003, -0.021, -0.151, 0.0435)], ring=28, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.180, -0.110, side=True, y=0.022))
    # Bolt carrier with the cocking handle on the left (the `bolt` node)
    bolt = [W.box('carrier', (0.080, 0.020, 0.014), (0.520, 0, 0.012), bevel=0.0020),
            W.rod('cock_stem', (0.545, 0.016, 0.006), (0.545, 0.030, 0.006), 0.0040),
            W.sphere('cock_knob', 0.0068, (0.545, 0.034, 0.006), segs=14)]
    ZS = 0.034
    xr = 0.616
    sights = tangent_rear(xr, ZS, 0.0145)
    sights.append(prism('rs_block', [(-0.0076, 0.0140), (0.0076, 0.0140), (0.0076, ZS - 0.0090), (-0.0076, ZS - 0.0090)], xr + 0.004, xr + 0.066, 'X', bevel=0.0006))
    xf = 1.108
    sights += mauser_front(xf, ZS, 0.0100, 'hood')
    points = {
        'grip': (0.405, 0, -0.050), 'support': (0.700, 0, -0.020), 'muzzle': (1.130, 0, 0),
        'sight_rear': (xr + 0.0013, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.520, -0.016, 0.012), 'mag': (0.535, 0, -0.072),
    }
    if scoped:
        # Zielfernrohr 4: 4x, 26 mm tube, about 270 mm long, on the quick-detachable mount clamped to the rail.
        zc = 0.068
        r = 0.0130
        x0, x1 = 0.395, 0.665
        tube = W.lathe('zf4', [(x0, 0), (x0, 0.0185), (x0 + 0.042, 0.0185), (x0 + 0.060, r), (x1 - 0.065, r), (x1 - 0.040, 0.0175), (x1, 0.0175), (x1, 0)], segs=32)
        tube.location.z = zc
        metal.append(tube)
        metal.append(W.cyl('zf4_turret', 0.0095, 0.016, (0.520, 0, zc + r + 0.006), axis='Z', segs=18))
        metal.append(W.cyl('zf4_turret_side', 0.0085, 0.014, (0.520, -(r + 0.006), zc), axis='Y', segs=16))
        metal.append(W.box('zf4_mount', (0.100, 0.012, 0.030), (0.515, -0.020, 0.022), bevel=0.0020))
        metal.append(W.box('zf4_bridge', (0.090, 0.024, 0.010), (0.515, -0.008, zc - r - 0.006), bevel=0.0020))
        for k, x in enumerate((0.475, 0.560)):
            ring = W.lathe(f'zf4_ring{k}', [(x - 0.007, r - 0.0002), (x - 0.007, r + 0.0022), (x + 0.007, r + 0.0022), (x + 0.007, r - 0.0002), (x - 0.007, r - 0.0002)], segs=32, closed=False)
            ring.location.z = zc
            metal.append(ring)
        metal.append(W.cyl('zf4_lever', 0.0035, 0.024, (0.540, -0.030, 0.022), axis='Z', segs=12))
        points.update({'sight_rear': (x0 + 0.005, 0, zc), 'sight_front': (x1 - 0.005, 0, zc)})
    steel = blued('steel', matte=True)
    wood_mat = P.gun_wood('wood', light=(0.26, 0.13, 0.055), dark=(0.085, 0.036, 0.014), finish=0.6)
    # the bolt carrier lies under the eye in the aimed view: its own baked steel (not the body's texture re-used)
    finish('g43_zf4' if scoped else 'g43', wood, metal, ('bolt', bolt, steel), points, wood_mat, steel, baker=P.bake, moving_mat=blued('bolt_steel', matte=True),
           extra=[('sights', sights, sight_mat(False)), ('magazine', mag, blued('mag_steel', wear=1.1, matte=True))])


# ------------------------------------------------------------------------------------------------
# Sturmgewehr 44 (MP 44). 940 mm, barrel 419 mm, 4.6 kg, 7.92 x 33 mm Kurz, 30-round curved magazine, about 550
# rounds a minute, single shots or bursts. Stamped receiver and trigger housing, wooden butt, the gas cylinder
# over the barrel to the front sight base, cocking handle on the left. Sights: a tangent rear sight on the front
# of the receiver (V notch), a hooded post on the front sight base; line about 52 mm over the bore (estimated).
# ------------------------------------------------------------------------------------------------
def stg44():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, 0.006, -0.112, 0.038), (0.010, 0.007, -0.114, 0.042), (0.090, 0.005, -0.094, 0.042), (0.190, 0.004, -0.064, 0.036), (0.230, 0.005, -0.048, 0.034)], ring=24, power=2.8))
    metal.append(W.loft('buttplate', [(-0.006, 0.006, -0.112, 0.038), (0.002, 0.0065, -0.113, 0.041)], ring=24, power=2.6))
    metal.append(W.loft('receiver', [(0.225, 0.024, -0.024, 0.034), (0.232, 0.026, -0.026, 0.036), (0.505, 0.026, -0.026, 0.036), (0.512, 0.022, -0.022, 0.032)], ring=24, power=4.2))
    metal.append(W.box('trigger_housing', (0.170, 0.030, 0.026), (0.330, 0, -0.038), bevel=0.0030))
    metal.append(W.box('mag_well', (0.048, 0.030, 0.030), (0.465, 0, -0.038), bevel=0.0020))
    metal.append(W.lathe('barrel', [(0.505, 0), (0.505, 0.0130), (0.540, 0.0120), (0.900, 0.0100), (0.940, 0.0095), (0.940, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0040, 0.002, (0.9405, 0, 0), segs=14))
    metal.append(W.cyl('gas_cyl', 0.0125, 0.290, (0.660, 0, 0.0220), segs=20))
    metal.append(W.cyl('gas_nut', 0.0105, 0.020, (0.813, 0, 0.0220), segs=16))
    metal.append(W.box('fs_block', (0.030, 0.024, 0.044), (0.820, 0, 0.0050), bevel=0.0030))
    wood.append(W.loft_path('pistol_grip', [(0.300, -0.048, 0.034, 0.028), (0.292, -0.074, 0.038, 0.031), (0.280, -0.108, 0.040, 0.032), (0.270, -0.136, 0.038, 0.030), (0.267, -0.146, 0.032, 0.027)], ring=20, power=2.7))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0026, math.radians(190), math.radians(350), (0.330, 0, -0.054), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.018), (0.328, 0, -0.064), bevel=0.0010, rot=(0, math.radians(-14), 0)))
    metal.append(W.box('selector', (0.008, 0.032, 0.006), (0.300, 0, -0.030), bevel=0.0010))
    # Curved 30-round magazine (the `magazine` node)
    mag.append(W.loft_path('mag_body', [(0.465, -0.050, 0.042, 0.026), (0.470, -0.110, 0.042, 0.026), (0.482, -0.170, 0.042, 0.026), (0.500, -0.226, 0.042, 0.026)], ring=20, power=6.0))
    mag.append(W.box('mag_floor', (0.048, 0.030, 0.006), (0.501, 0, -0.230), bevel=0.0012, rot=(0, math.radians(-16), 0)))
    bolt = [W.rod('cocking', (0.470, 0.018, 0.016), (0.470, 0.034, 0.016), 0.0045),
            W.box('cocking_tip', (0.010, 0.008, 0.012), (0.470, 0.038, 0.016), bevel=0.0020)]
    ZS = 0.052
    sights = []
    xr = 0.512
    sights.append(prism('rs_base', [(0.505, 0.0240), (0.560, 0.0240), (0.560, 0.0330), (0.550, 0.0370), (0.512, 0.0370), (0.505, 0.0340)], -0.0100, 0.0100, 'Y', bevel=0.0008))
    sights.append(prism('rs_leaf', [(xr + 0.0010, ZS - 0.0068), (0.552, 0.0380), (0.552, 0.0400), (xr + 0.0010, ZS - 0.0044)], -0.0066, 0.0066, 'Y', bevel=0.0002))
    sights.append(notch_plate('rs_notch', xr, 0.0026, 0.0150, ZS - 0.0070, ZS, 'V', half=0.0026, depth=0.0021))
    xf = 0.825
    sights.append(prism('fs_tower', [(xf - 0.010, 0.0250), (xf + 0.010, 0.0250), (xf + 0.008, ZS - 0.0080), (xf - 0.008, ZS - 0.0080)], -0.0060, 0.0060, 'Y', bevel=0.0005))
    sights.append(barleycorn('fs_post', xf, 0.0030, 0.0030, ZS - 0.0085, ZS, shoulder=ZS - 0.0030))
    sights.append(hood('fs_hood', xf, 0.0150, ZS - 0.0040, 0.0072, 0.0009, ZS - 0.0110))
    steel = blued('steel', matte=True)
    points = {
        'grip': (0.290, 0, -0.085), 'support': (0.560, 0, -0.010), 'muzzle': (0.940, 0, 0),
        'sight_rear': (xr + 0.0013, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.440, -0.018, 0.010), 'mag': (0.480, 0, -0.140),
    }
    finish('stg44', wood, metal, ('bolt', bolt, steel), points, P.gun_wood('wood', light=(0.26, 0.13, 0.055), dark=(0.085, 0.036, 0.014)), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat(False)), ('magazine', mag, blued('mag_steel', wear=1.1, matte=True))])


# ------------------------------------------------------------------------------------------------
# Launcher, Rocket, AT, 2.36-inch, M1A1 ("bazooka", 1943). Tube 1.38 m (54.5 in), 60 mm bore, 5.9 kg, olive drab.
# The M6A1 rocket (1.59 kg, about 0.23 kg of pentolite in a shaped charge) leaves at about 83 m/s (270 ft/s);
# effective against tanks to about 100 m. Fired by a magneto-less battery circuit (two dry cells in the wooden
# shoulder stock), loaded from the rear by the assistant: the contact latch and spring at the rear end.
# Sights on the LEFT of the tube: a peep rear sight, a front sight frame with range studs (100/200/300/400 yd;
# the stud layout here is approximate). The front hand grip and the shape of the shoulder stock follow
# photographs of the M1A1; the wire flash deflector of late launchers is not fitted.
# ------------------------------------------------------------------------------------------------
def bazooka():
    W.reset()
    wood, metal = [], []
    R = 0.0315
    tube = W.lathe('tube', [(0.000, R - 0.0018), (0.000, R + 0.0010), (0.012, R + 0.0010), (0.014, R), (1.370, R), (1.372, R + 0.0010), (1.380, R + 0.0010), (1.380, R - 0.0018), (0.000, R - 0.0018)], segs=40, closed=False)
    metal.append(tube)
    # Reinforcing bands, the contact latch and spring at the rear, the sling swivels
    for k, x in enumerate((0.030, 0.460, 0.800, 1.100, 1.350)):
        metal.append(W.cyl(f'band{k}', R + 0.0018, 0.014, (x, 0, 0), segs=40, bevel=0.0004))
    metal.append(W.box('latch_box', (0.060, 0.016, 0.014), (0.065, 0, R + 0.006), bevel=0.0020))
    metal.append(W.box('latch', (0.030, 0.008, 0.008), (0.040, 0, R + 0.014), bevel=0.0012))
    metal.append(W.box('contact', (0.020, 0.010, 0.010), (0.060, -R - 0.004, 0.0), bevel=0.0015))
    # Wooden shoulder stock under the tube (battery compartment), trigger grip with the trigger guard, front grip
    wood.append(W.loft('stock', [(0.420, -0.022, -0.060, 0.042), (0.440, -0.020, -0.075, 0.046), (0.580, -0.020, -0.080, 0.048), (0.700, -0.020, -0.066, 0.046), (0.730, -0.022, -0.052, 0.040)], ring=24, power=2.6))
    metal.append(W.box('stock_strap0', (0.012, 0.050, 0.062), (0.460, 0, -0.034), bevel=0.0015))
    metal.append(W.box('stock_strap1', (0.012, 0.050, 0.062), (0.700, 0, -0.034), bevel=0.0015))
    wood.append(W.loft_path('trigger_grip', [(0.790, -0.034, 0.032, 0.028), (0.784, -0.060, 0.036, 0.030), (0.774, -0.094, 0.038, 0.031), (0.766, -0.120, 0.036, 0.029), (0.764, -0.128, 0.030, 0.026)], ring=20, power=2.6))
    metal.append(W.box('grip_bracket', (0.050, 0.026, 0.012), (0.800, 0, -R - 0.004), bevel=0.0020))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0026, math.radians(190), math.radians(350), (0.820, 0, -0.050), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.020), (0.818, 0, -0.058), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    wood.append(W.loft_path('front_grip', [(1.010, -0.034, 0.032, 0.028), (1.006, -0.060, 0.036, 0.030), (0.998, -0.094, 0.037, 0.030), (0.994, -0.112, 0.033, 0.027)], ring=20, power=2.6))
    metal.append(W.box('front_bracket', (0.040, 0.026, 0.010), (1.010, 0, -R - 0.003), bevel=0.0020))
    metal.append(sling_swivel('swivel_rear', 0.300, -R - 0.004))
    metal.append(sling_swivel('swivel_front', 1.200, -R - 0.004))
    # Sights on the left of the tube. Rear: the peep on its bracket. Front: the frame with the range studs; the
    # sight line runs parallel to the bore, 40 mm to the left and 30 mm above the axis.
    YS, ZS = 0.040, 0.030
    sights = []
    xr = 0.520
    sights.append(W.box('rs_bracket', (0.030, YS - R + 0.006, 0.010), (xr + 0.006, (YS + R) / 2 - 0.001, 0.016), bevel=0.0012))
    sights.append(W.box('rs_post', (0.008, 0.008, ZS - 0.016), (xr + 0.004, YS, (ZS + 0.016) / 2 - 0.003), bevel=0.0010))
    rs_plate = W.box('rs_plate', (0.0025, 0.012, 0.012), (xr, YS, ZS), bevel=0.0004)
    cut(rs_plate, [W.cyl('rs_hole', 0.0035, 0.010, (xr, YS, ZS), segs=24)])  # the plate used to blind the peep
    sights.append(rs_plate)
    # Peep hole 7 mm across (an estimate: big enough that the whole stud frame shows through it at the cheek, as it
    # does in photos taken through the sight; a 4 mm hole hid all but the 100 yd stud).
    sights.append(aperture('rs_aperture', xr - 0.0005, ZS, 0.0035, 0.0070, 0.0030, y=YS))
    xf = 1.130
    sights.append(W.box('fs_bracket', (0.020, YS - R + 0.006, 0.010), (xf, (YS + R) / 2 - 0.001, 0.010), bevel=0.0012))
    fw, fh = 0.022, 0.044  # frame across and up (ranges below the 100 yd stud)
    for k, (dy, dz, sy, sz) in enumerate(((-fw / 2, 0.0, 0.003, fh), (fw / 2, 0.0, 0.003, fh), (0.0, fh / 2, fw + 0.003, 0.003), (0.0, -fh / 2, fw + 0.003, 0.003))):
        sights.append(W.box(f'fs_frame{k}', (0.003, sy, sz), (xf, YS + dy, ZS - fh / 2 + 0.004 + dz), bevel=0.0004))
    for k in range(4):
        z = ZS - k * 0.010
        sights.append(W.box(f'fs_stud{k}', (0.003, fw / 2 - 0.0015, 0.0024), (xf, YS + fw / 4 + 0.0008, z - 0.0012), bevel=0.0002))
    paint = P.army_paint('od', (0.070, 0.072, 0.040), rough=0.78, chip=0.8, dirt=0.2, z_ground=-0.6, z_clean=-0.5)
    points = {
        'grip': (0.780, 0, -0.085), 'support': (1.000, 0, -0.080), 'muzzle': (1.380, 0, 0),
        'sight_rear': (xr, YS, ZS), 'sight_front': (xf, YS, ZS), 'ejection': (0.000, 0, 0),
    }
    finish('bazooka', wood, metal, None, points, walnut(), paint, baker=P.bake,
           extra=[('sights', sights, P.army_paint('sight_od', (0.060, 0.062, 0.036), rough=0.7, chip=1.2, dirt=0.1, z_ground=-0.6, z_clean=-0.5))])


# ------------------------------------------------------------------------------------------------
# Panzerfaust 30 (the "gross" model of 1943-44). 1.045 m, 5.1 kg; a steel launching tube 44 mm across and about
# 0.8 m long holding a black-powder charge, the 149 mm hollow-charge warhead (0.8 kg of TNT/RDX) on a wooden tail
# boom with spring-steel fins folded inside the tube. 30 m/s; effective 30 m. Single shot, the tube is thrown
# away. Sight: a folding leaf with one aperture for 30 m, the top edge of the warhead serving as the front sight;
# the trigger lever under the leaf. Fired from under the arm, the rear of the tube clear behind ("Achtung!
# Feuerstrahl!" stencilled on it). Painted dark yellow (some green or field grey); the warhead is the
# `magazine` node (the game hides it once fired).
# ------------------------------------------------------------------------------------------------
def panzerfaust():
    W.reset()
    metal, head = [], []
    R = 0.0250
    metal.append(W.lathe('tube', [(0.000, R - 0.0015), (0.000, R), (0.805, R), (0.805, R - 0.0015), (0.000, R - 0.0015)], segs=32, closed=False))
    metal.append(W.cyl('rear_ring', R + 0.0008, 0.010, (0.006, 0, 0), segs=32))
    metal.append(W.cyl('front_ring', R + 0.0008, 0.012, (0.798, 0, 0), segs=32))
    # Warhead: the tail boom into the tube, the conical rear, the 149 mm body and the ogive nose cap
    head.append(W.cyl('boom', 0.0190, 0.060, (0.820, 0, 0), segs=20))
    head.append(W.lathe('warhead', [(0.840, 0), (0.840, 0.0220), (0.880, 0.0500), (0.905, 0.0700), (0.918, 0.0745), (0.940, 0.0745), (0.950, 0.0720),
                                    (0.985, 0.0560), (1.015, 0.0320), (1.038, 0.0120), (1.045, 0)], segs=40))
    # Sight leaf (raised) with its 30 m aperture, the hinge block, the trigger lever folded under it
    ZS = 0.0765
    xr = 0.640
    sights = []
    sights.append(W.box('rs_block', (0.030, 0.020, 0.008), (xr + 0.004, 0, R + 0.003), bevel=0.0015))
    sights.append(W.cyl('rs_hinge', 0.0024, 0.020, (xr + 0.012, 0, R + 0.008), axis='Y', segs=12))
    leaf = prism('rs_leaf', [(-0.0090, R + 0.006), (0.0090, R + 0.006), (0.0090, ZS + 0.0060), (0.0060, ZS + 0.0090), (-0.0060, ZS + 0.0090), (-0.0090, ZS + 0.0060)], xr - 0.0010, xr + 0.0010, 'X', bevel=0.0002)
    cut(leaf, [W.cyl('hole', 0.0022, 0.010, (xr, 0, ZS), segs=20)])
    sights.append(leaf)
    sights.append(W.box('trigger_lever', (0.090, 0.008, 0.005), (xr + 0.060, 0, R + 0.004), bevel=0.0012))
    sights.append(W.box('trigger_button', (0.012, 0.010, 0.008), (xr + 0.100, 0, R + 0.007), bevel=0.0015))
    sights.append(W.box('safety_pin', (0.004, 0.030, 0.004), (xr + 0.030, 0, R + 0.004), bevel=0.0008))
    paint = P.army_paint('dunkelgelb', (0.300, 0.230, 0.110), rough=0.80, chip=0.8, dirt=0.25, z_ground=-0.6, z_clean=-0.5)
    head_paint = P.army_paint('head_paint', (0.290, 0.225, 0.105), rough=0.75, chip=0.6, dirt=0.2, z_ground=-0.6, z_clean=-0.5)
    points = {
        'grip': (0.580, 0, -0.030), 'support': (0.760, 0, -0.030), 'muzzle': (0.805, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (0.929, 0, ZS), 'ejection': (0.000, 0, 0), 'mag': (0.930, 0, 0),
    }
    finish('panzerfaust', [], metal, None, points, None, paint, baker=P.bake,
           extra=[('sights', sights, P.army_paint('sight_paint', (0.28, 0.21, 0.10), rough=0.7, chip=1.0, dirt=0.1, z_ground=-0.6, z_clean=-0.5)), ('magazine', head, head_paint)])


BUILD = {
    'm1garand': garand, 'm1903a4': springfield_a4, 'thompson': thompson, 'bar': bar_a2, 'm1911': m1911, 'mk2': mk2,
    'mp40': mp40, 'mg42': mg42, 'p38': p38, 'g43': g43, 'g43_zf4': lambda: g43(scoped=True), 'stg44': stg44,
    'bazooka': bazooka, 'panzerfaust': panzerfaust,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
