"""Hand weapons of the Red Army at Stalingrad (autumn 1942), built like tools/blender/weapons.py and
weapons44.py and exported as glTF (.glb) into public/models/weapons/.

Run:  blender -b --factory-startup --python tools/blender/weapons_su.py -- [ids...]

Same model contract as weapons.py: real dimensions in metres, the bore along +X with the muzzle at the far end,
Z up, +Y to the left; meshes `wood`/`metal` and the extra groups (`sights`, `magazine`, `rounds`) with PBR
finishes baked by pbr.py, a moving `bolt` where there is one, a `*_lod1` copy of each group, and the empties
`grip`, `support`, `muzzle`, `sight_rear` / `sight_front` (on the aiming references) and `ejection`, plus `mag`.

- mosin9130: Mosin-Nagant M1891/30. 1.232 m, barrel 730 mm, 4.0 kg. Straight bolt handle, the hooded post
  front sight on the muzzle, the tangent rear sight graduated in metres on the barrel, two spring-retained
  barrel bands, a straight-wristed birch stock with sling slots, the round receiver of the wartime rifles.
- mosin9130_pu: the sniper rifle: the same rifle with the bent-down bolt handle and the 3.5x PU telescope in
  the side mount on the left of the receiver (1942).
- ppsh41: PPSh-41. 843 mm, 3.63 kg, 71-round drum, about 900-1000 rounds a minute. Stamped receiver hinged at
  the front, perforated barrel jacket with the sloping compensator lip, birch stock, the L flip rear sight
  (100 and 200 m) of the wartime guns, a hooded post.
- dp28: Degtyaryov DP (DP-27/28). 1.27 m, 9.1 kg empty, 47-round pan on top, the conical flash hider, the
  perforated shroud, the folding bipod, the wooden butt and the "tail" behind the trigger.
- ptrd41: PTRD-41 anti-tank rifle, 14.5 x 114 mm. 2.0 m, 17.3 kg, single shot, the two-baffle muzzle brake,
  the bipod, the carrying handle, the padded butt and the long rear sight.
- tt33: Tokarev TT-33 pistol, 7.62 x 25 mm, 8 rounds, 196 mm, 0.85 kg.
- f1: the F-1 "limonka" defensive grenade (segmented cast-iron body, UZRG fuze, ring and lever).
- rgd33: the RGD-33 stick grenade, offensive, with its fragmentation sleeve fitted (defensive).

Dimensions from the Soviet manuals of the time (NSD 1938, rifle; NSD PPSh 1942; DP manual) and museum references;
where a figure is an estimate it is marked in a comment.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
from weapons import OUT, finish, prism, notch_plate, post, hood, tangent_rear, perforate, scope  # noqa: E402,F401
from weapons44 import cartridge, straight_round, sling_swivel, aperture  # noqa: E402,F401


def blued(name, wear=0.9, matte=False):
    """Soviet wartime finish: blued steel, worn bright on the edges; the stampings matt."""
    return P.blued_steel(name, blue=(0.040, 0.042, 0.048), wear=wear, rough=0.55, matte=matte)


def sight_mat():
    return P.blued_steel('sight_steel', blue=(0.060, 0.062, 0.068), wear=1.4, rough=0.5)


def birch(name='wood'):
    """Birch stock under a dark reddish-brown shellac, as the wartime Izhevsk and Tula stocks."""
    return P.gun_wood(name, light=(0.23, 0.095, 0.035), dark=(0.085, 0.030, 0.010), finish=0.55)


# ------------------------------------------------------------------------------------------------
# Mosin-Nagant M1891/30
# ------------------------------------------------------------------------------------------------
def mosin(scoped=False):
    W.reset()
    wood, metal = [], []
    # straight wrist (no pistol grip), the butt with its sling slot; fore-end to 80 mm short of the muzzle
    stock = [
        (0.000, -0.022, -0.140, 0.040), (0.010, -0.021, -0.141, 0.043), (0.070, -0.019, -0.128, 0.045),
        (0.170, -0.020, -0.100, 0.042), (0.260, -0.021, -0.074, 0.036), (0.320, -0.019, -0.062, 0.031),
        (0.360, -0.014, -0.058, 0.031), (0.395, -0.010, -0.056, 0.034), (0.440, -0.008, -0.056, 0.037),
        (0.560, -0.006, -0.055, 0.038), (0.600, -0.006, -0.042, 0.036), (0.680, -0.004, -0.036, 0.033),
        (0.800, -0.003, -0.031, 0.031), (0.950, -0.002, -0.028, 0.029), (1.075, -0.002, -0.026, 0.027),
        (1.100, -0.002, -0.024, 0.025),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    wood.append(W.loft('handguard', [(0.640, 0.0140, 0.004, 0.025), (0.660, 0.0146, 0.004, 0.027), (0.880, 0.0132, 0.004, 0.026), (0.900, 0.0128, 0.004, 0.025)], ring=20, power=2.2))
    # Barrel to the 1.232 m muzzle (stepped), round receiver, magazine box below
    metal.append(W.lathe('barrel', [(0.580, 0), (0.580, 0.0158), (0.640, 0.0150), (0.700, 0.0138), (0.880, 0.0122), (1.050, 0.0110), (1.226, 0.0102), (1.232, 0.0094), (1.232, 0)], segs=40))
    metal.append(W.cyl('bore', 0.0040, 0.003, (1.2325, 0, 0), segs=16))
    metal.append(W.lathe('receiver', [(0.400, 0), (0.400, 0.0150), (0.430, 0.0158), (0.500, 0.0158), (0.505, 0.0172), (0.580, 0.0172), (0.584, 0)], segs=40))
    metal.append(W.box('mag_box', (0.080, 0.026, 0.030), (0.505, 0, -0.050), bevel=0.0015))
    metal.append(W.box('floorplate', (0.090, 0.028, 0.004), (0.505, 0, -0.066), bevel=0.0012))
    metal.append(W.torus_arc('trigger_guard', 0.025, 0.0028, math.radians(185), math.radians(355), (0.440, 0, -0.058), segs=22, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.026), (0.437, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # Barrel bands with their springs, sling swivels in the slots, cleaning rod, the bayonet socket boss
    for k, x in enumerate((0.790, 1.040)):
        metal.append(W.loft(f'band{k}', [(x, 0.0165, -0.032, 0.033), (x + 0.006, 0.017, -0.033, 0.034), (x + 0.016, 0.017, -0.033, 0.034), (x + 0.022, 0.0165, -0.032, 0.033)], ring=24, power=2.4))
        metal.append(W.box(f'band_spring{k}', (0.040, 0.004, 0.004), (x - 0.024, 0.0175, -0.010), bevel=0.0008))
    metal.append(W.cyl('cleaning_rod', 0.0030, 0.60, (0.85, 0, -0.022), segs=10))
    metal.append(W.sphere('rod_head', 0.0045, (1.152, 0, -0.022), segs=10))
    metal.append(W.lathe('socket_boss', [(1.150, 0), (1.150, 0.0128), (1.168, 0.0128), (1.170, 0)], segs=24))
    metal.append(W.loft('buttplate', [(-0.004, -0.021, -0.141, 0.041), (0.003, -0.021, -0.141, 0.0435)], ring=28, power=2.7))
    for side in (-1, 1):
        metal.append(W.box(f'sling_slot{side}', (0.036, 0.0016, 0.010), (0.160, side * 0.0222, -0.096), bevel=0.0006))
        metal.append(W.box(f'sling_slot_f{side}', (0.030, 0.0016, 0.009), (0.860, side * 0.0155, -0.022), bevel=0.0006))
    # Bolt: body, the cocking knob at the rear, the handle (straight, or bent down for the scope)
    bolt = [W.cyl('bolt_body', 0.0090, 0.150, (0.455, 0, 0.004), segs=20),
            W.lathe('cocking_knob', [(0.355, 0), (0.355, 0.0105), (0.368, 0.0118), (0.382, 0.0105), (0.384, 0)], segs=24),
            W.rod('bolt_root', (0.392, -0.004, 0.006), (0.392, -0.030, 0.004), 0.0050)]
    if scoped:
        bolt.append(W.rod('bolt_stem', (0.392, -0.030, 0.004), (0.388, -0.050, -0.022), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0100, (0.387, -0.052, -0.030), segs=18))
    else:
        bolt.append(W.rod('bolt_stem', (0.392, -0.030, 0.004), (0.392, -0.062, 0.004), 0.0045))
        bolt.append(W.sphere('bolt_knob', 0.0105, (0.392, -0.069, 0.004), segs=18))
    # Sights: tangent rear on the barrel ahead of the receiver (graduated 100-2000 m), hooded post at the muzzle.
    ZS = 0.0250
    xr = 0.600
    sights = tangent_rear(xr, ZS, 0.0152)
    xf = 1.210
    sights.append(W.cyl('fs_collar', 0.0124, 0.020, (xf, 0, 0), segs=28, bevel=0.0006))
    sights.append(prism('fs_base', [(xf - 0.009, 0.0110), (xf + 0.009, 0.0110), (xf + 0.007, 0.0168), (xf - 0.007, 0.0168)], -0.0055, 0.0055, 'Y', bevel=0.0004))
    sights.append(post('fs_post', xf, 0.0030, 0.0022, 0.0160, ZS))
    sights.append(hood('fs_hood', xf, 0.018, ZS - 0.0040, 0.0078, 0.0009, 0.0115))
    steel = blued('steel')
    points = {
        'grip': (0.375, 0, -0.050), 'support': (0.780, 0, -0.022), 'muzzle': (1.232, 0, 0),
        'sight_rear': (xr + 0.0013, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.470, -0.016, 0.012), 'mag': (0.505, 0, -0.050),
    }
    name = 'mosin9130'
    if scoped:
        # PU 3.5x telescope in the side mount on the left of the receiver (the axis offset 30 mm to the left
        # of the bore is an approximation: the game aims along the scope axis).
        scope(metal, 0.335, 0.505, 0.060, r=0.0115)
        points.update({'sight_rear': (0.345, 0, 0.060), 'sight_front': (0.495, 0, 0.060)})
        name = 'mosin9130_pu'
    finish(name, wood, metal, ('bolt', bolt, steel), points, birch(), steel, baker=P.bake, extra=[('sights', sights, sight_mat())])


# ------------------------------------------------------------------------------------------------
# PPSh-41
# ------------------------------------------------------------------------------------------------
def ppsh41():
    W.reset()
    wood, metal, mag = [], [], []
    # birch stock: butt, straight wrist and the fore-end under the receiver
    wood.append(W.loft('stock', [(0.000, -0.018, -0.128, 0.040), (0.010, -0.017, -0.129, 0.043), (0.090, -0.014, -0.110, 0.044), (0.200, -0.012, -0.076, 0.038),
                                 (0.270, -0.012, -0.060, 0.032), (0.320, -0.012, -0.058, 0.033), (0.360, -0.010, -0.048, 0.040), (0.470, -0.010, -0.040, 0.040),
                                 (0.500, -0.008, -0.030, 0.034)], ring=24, power=2.7))
    metal.append(W.loft('buttplate', [(-0.004, -0.017, -0.129, 0.041), (0.003, -0.017, -0.129, 0.0435)], ring=24, power=2.6))
    # Stamped receiver (rear half on the stock), the bolt slot on the right
    metal.append(W.box('receiver', (0.170, 0.030, 0.034), (0.430, 0, 0.006), bevel=0.004))
    metal.append(W.box('safety_slot', (0.090, 0.0012, 0.006), (0.440, -0.0155, 0.012), bevel=0.0003))
    metal.append(W.box('trigger_guard_plate', (0.070, 0.022, 0.006), (0.360, 0, -0.050), bevel=0.0015))
    metal.append(W.torus_arc('trigger_guard', 0.020, 0.0028, math.radians(185), math.radians(355), (0.355, 0, -0.050), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.018), (0.352, 0, -0.060), bevel=0.0010, rot=(0, math.radians(-12), 0)))
    metal.append(W.box('selector', (0.010, 0.006, 0.006), (0.380, 0, -0.045), bevel=0.0010))
    # Perforated barrel jacket with the compensator: its front sloping down and open on top
    jacket = W.lathe('jacket', [(0.515, 0.0175), (0.515, 0.0205), (0.530, 0.0200), (0.790, 0.0200), (0.790, 0.0175), (0.515, 0.0175)], segs=28, closed=False)
    perforate(jacket, [(0.560 + i * 0.040, a) for i in range(6) for a in (30, 90, 150, 210, 270, 330)], r=0.0050, stretch_x=1.9)
    metal.append(jacket)
    metal.append(W.lathe('barrel', [(0.500, 0), (0.500, 0.0105), (0.800, 0.0090), (0.800, 0)], segs=18))
    metal.append(prism('compensator', [(0.790, -0.020), (0.843, -0.020), (0.843, 0.004), (0.800, 0.020), (0.790, 0.020)], -0.0195, 0.0195, 'Y', bevel=0.0012))
    metal.append(W.cyl('bore', 0.0040, 0.003, (0.8435, 0, 0), segs=14))
    # 71-round drum (the `magazine` node)
    drum = W.lathe('drum', [(-0.030, 0), (-0.030, 0.095), (-0.026, 0.100), (0.026, 0.100), (0.030, 0.095), (0.030, 0)], segs=36)
    drum.rotation_euler = (math.radians(90), 0, 0)
    drum.location = (0.475, 0, -0.130)
    mag.append(drum)
    mag.append(W.box('drum_neck', (0.030, 0.022, 0.040), (0.475, 0, -0.030), bevel=0.0020))
    mag.append(W.cyl('drum_key', 0.012, 0.012, (0.475, 0.036, -0.130), axis='Y', segs=16))
    # Cocking handle on the right (`bolt`)
    bolt = [W.box('cocking_handle', (0.014, 0.014, 0.010), (0.460, -0.022, 0.012), bevel=0.0025)]
    # Sights: the L flip rear sight (100 / 200 m) and the hooded post on the jacket; sight line 38 mm over the bore.
    ZS = 0.038
    xr = 0.462
    sights = [prism('rs_base', [(0.452, 0.0230), (0.478, 0.0230), (0.478, 0.0270), (0.452, 0.0270)], -0.009, 0.009, 'Y', bevel=0.0005)]
    sights.append(notch_plate('rs_leaf', xr, 0.0025, 0.0150, 0.0265, ZS, 'U', half=0.0018, depth=0.0024))
    xf = 0.770
    sights.append(prism('fs_base', [(xf - 0.008, 0.0195), (xf + 0.008, 0.0195), (xf + 0.007, 0.0280), (xf - 0.007, 0.0280)], -0.0050, 0.0050, 'Y', bevel=0.0004))
    sights.append(post('fs_post', xf, 0.0028, 0.0022, 0.0275, ZS))
    sights.append(hood('fs_hood', xf, 0.016, ZS - 0.0035, 0.0072, 0.0009, 0.0240))
    steel = blued('steel', matte=True)
    points = {
        'grip': (0.330, 0, -0.050), 'support': (0.475, 0, -0.070), 'muzzle': (0.843, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.430, 0, 0.024), 'mag': (0.475, 0, -0.110),
    }
    finish('ppsh41', wood, metal, ('bolt', bolt, steel), points, birch(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, blued('drum_steel', wear=1.1, matte=True))])


# ------------------------------------------------------------------------------------------------
# Degtyaryov DP
# ------------------------------------------------------------------------------------------------
def dp28():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, 0.004, -0.120, 0.040), (0.010, 0.005, -0.122, 0.043), (0.100, 0.003, -0.100, 0.044), (0.210, -0.004, -0.066, 0.038),
                                (0.260, -0.008, -0.050, 0.032), (0.300, -0.008, -0.044, 0.030)], ring=24, power=2.7))
    # the "tail" grip below the wrist (a wooden grip behind the trigger guard on the DP)
    wood.append(W.loft_path('tail', [(0.300, -0.044, 0.030, 0.028), (0.296, -0.070, 0.032, 0.030), (0.290, -0.100, 0.030, 0.028)], ring=16, power=2.6))
    metal.append(W.loft('buttplate', [(-0.004, 0.004, -0.121, 0.041), (0.003, 0.004, -0.121, 0.0435)], ring=24, power=2.6))
    metal.append(W.box('receiver', (0.250, 0.034, 0.046), (0.430, 0, -0.004), bevel=0.0030))
    metal.append(W.box('trigger_housing', (0.090, 0.028, 0.024), (0.345, 0, -0.034), bevel=0.0025))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0028, math.radians(185), math.radians(355), (0.340, 0, -0.046), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.020), (0.338, 0, -0.056), bevel=0.0010, rot=(0, math.radians(-12), 0)))
    # Shroud (perforated, the fore-end of the gun), barrel, gas cylinder below and the conical flash hider
    shroud = W.lathe('shroud', [(0.555, 0.0200), (0.555, 0.0240), (0.570, 0.0230), (0.880, 0.0230), (0.900, 0.0210), (0.900, 0.0200), (0.555, 0.0200)], segs=28, closed=False)
    perforate(shroud, [(0.600 + i * 0.045, a) for i in range(6) for a in (0, 60, 120, 180, 240, 300)], r=0.0060, stretch_x=1.8)
    metal.append(shroud)
    metal.append(W.lathe('barrel', [(0.550, 0), (0.550, 0.0140), (0.900, 0.0120), (1.180, 0.0110), (1.180, 0)], segs=22))
    metal.append(W.rod('gas_cyl', (0.700, 0, -0.030), (1.040, 0, -0.026), 0.0080, segs=14))
    metal.append(W.lathe('flash_hider', [(1.175, 0), (1.175, 0.0130), (1.272, 0.0240), (1.272, 0.0200), (1.180, 0.0100), (1.180, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0040, 0.003, (1.176, 0, 0), segs=14))
    # Bipod on the barrel near the muzzle, legs spread forward
    metal.append(W.cyl('bipod_clamp', 0.022, 0.024, (1.030, 0, 0), segs=20))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.030, side * 0.015, -0.018), (1.120, side * 0.140, -0.300), 0.0055, segs=10))
        metal.append(W.box(f'foot{side}', (0.034, 0.012, 0.006), (1.122, side * 0.142, -0.303), bevel=0.0015))
    # The 47-round pan (the `magazine` node) flat on top of the receiver
    pan = W.lathe('pan', [(-0.022, 0), (-0.022, 0.130), (-0.016, 0.133), (0.010, 0.133), (0.022, 0.110), (0.022, 0.020), (0.026, 0)], segs=44)
    pan.rotation_euler = (0, math.radians(-90), 0)
    pan.location = (0.470, 0, 0.040)
    mag.append(pan)
    for k in range(8):
        a = k * math.pi / 4
        mag.append(W.box(f'pan_rib{k}', (0.200, 0.006, 0.004), (0.470 + 0.06 * math.cos(a), 0.06 * math.sin(a), 0.064), bevel=0.0010, rot=(0, 0, a)))
    mag.append(W.cyl('pan_hub', 0.018, 0.010, (0.470, 0, 0.068), axis='Z', segs=18))
    bolt = [W.box('cocking_handle', (0.016, 0.018, 0.012), (0.500, -0.026, -0.010), bevel=0.0025)]
    # Sights: tangent leaf on the rear of the receiver (sight line over the pan: 95 mm), front post between ears
    # on the shroud's front end raised on a tall base (the DP's sight line is high: estimate from photographs).
    ZS = 0.095
    xr = 0.330
    sights = [prism('rs_base', [(0.318, 0.0200), (0.350, 0.0200), (0.350, 0.0300), (0.318, 0.0300)], -0.010, 0.010, 'Y', bevel=0.0005)]
    sights.append(prism('rs_post', [(-0.0060, 0.028), (0.0060, 0.028), (0.0060, ZS - 0.004), (-0.0060, ZS - 0.004)], xr + 0.002, xr + 0.010, 'X', bevel=0.0005))
    sights.append(notch_plate('rs_leaf', xr, 0.0025, 0.0150, ZS - 0.006, ZS, 'V', half=0.0024, depth=0.0022))
    xf = 0.890
    sights.append(prism('fs_stalk', [(xf - 0.010, 0.022), (xf + 0.010, 0.022), (xf + 0.004, ZS - 0.004), (xf - 0.004, ZS - 0.004)], -0.0045, 0.0045, 'Y', bevel=0.0005))
    sights.append(post('fs_post', xf, 0.0028, 0.0022, ZS - 0.005, ZS))
    for side in (-1, 1):
        sights.append(W.box(f'fs_ear{side}', (0.012, 0.0018, 0.016), (xf, side * 0.0058, ZS - 0.004), bevel=0.0004))
    steel = blued('steel')
    points = {
        'grip': (0.300, 0, -0.065), 'support': (0.700, 0, -0.030), 'muzzle': (1.272, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.450, 0, -0.030), 'mag': (0.470, 0, 0.060),
    }
    finish('dp28', wood, metal, ('bolt', bolt, steel), points, birch(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, blued('pan_steel', wear=1.0, matte=True))])


# ------------------------------------------------------------------------------------------------
# PTRD-41
# ------------------------------------------------------------------------------------------------
def ptrd41():
    W.reset()
    wood, metal = [], []
    # Butt: steel tube with the padded cheek and shoulder pad (the pad as `wood`, a dark leather-canvas look)
    metal.append(W.lathe('butt_tube', [(0.060, 0), (0.060, 0.022), (0.330, 0.024), (0.340, 0)], segs=24))
    wood.append(W.box('pad', (0.040, 0.070, 0.160), (0.030, 0, -0.020), bevel=0.012))
    wood.append(W.box('cheek_pad', (0.140, 0.040, 0.040), (0.200, 0.020, 0.030), bevel=0.010))
    wood.append(W.loft_path('grip', [(0.360, -0.030, 0.030, 0.026), (0.352, -0.070, 0.032, 0.028), (0.345, -0.110, 0.030, 0.026)], ring=16, power=2.6))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0030, math.radians(185), math.radians(355), (0.385, 0, -0.035), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.005, 0.022), (0.382, 0, -0.046), bevel=0.0010, rot=(0, math.radians(-12), 0)))
    metal.append(W.lathe('receiver', [(0.340, 0), (0.340, 0.030), (0.560, 0.030), (0.570, 0.026), (0.570, 0)], segs=32))
    metal.append(W.lathe('barrel', [(0.560, 0), (0.560, 0.0230), (0.700, 0.0215), (1.300, 0.0185), (1.850, 0.0170), (1.850, 0)], segs=32))
    # Two-baffle muzzle brake
    metal.append(W.lathe('brake', [(1.840, 0), (1.840, 0.032), (1.880, 0.032), (1.880, 0.022), (1.930, 0.022), (1.930, 0.032), (1.980, 0.032), (1.980, 0.010), (2.000, 0.010), (2.000, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0074, 0.003, (2.0005, 0, 0), segs=16))
    # Carrying handle, bipod (legs down and spread)
    metal.append(W.torus_arc('handle', 0.050, 0.0060, 0, math.pi, (0.900, 0, 0.022), rot=(0, 0, 0), segs=16, tube=8))
    metal.append(W.cyl('bipod_clamp', 0.028, 0.030, (1.120, 0, 0), segs=20))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (1.120, side * 0.020, -0.020), (1.200, side * 0.200, -0.360), 0.0080, segs=10))
        metal.append(W.box(f'foot{side}', (0.050, 0.018, 0.008), (1.202, side * 0.202, -0.364), bevel=0.002))
    # Bolt with its handle on the right (`bolt`)
    bolt = [W.cyl('bolt_body', 0.020, 0.160, (0.450, 0, 0.004), segs=20),
            W.rod('bolt_stem', (0.400, -0.020, 0.004), (0.400, -0.070, -0.020), 0.0070),
            W.sphere('bolt_knob', 0.014, (0.400, -0.075, -0.026), segs=16)]
    # Sights on the left of the barrel (offset sight line; simplified here: above the bore), 55 mm over the bore
    ZS = 0.055
    xr = 0.640
    sights = [prism('rs_base', [(0.620, 0.020), (0.690, 0.020), (0.690, 0.030), (0.620, 0.030)], -0.012, 0.012, 'Y', bevel=0.0006)]
    sights.append(prism('rs_stand', [(-0.0080, 0.028), (0.0080, 0.028), (0.0080, ZS - 0.004), (-0.0080, ZS - 0.004)], xr + 0.002, xr + 0.010, 'X', bevel=0.0005))
    sights.append(notch_plate('rs_leaf', xr, 0.0030, 0.0200, ZS - 0.008, ZS, 'V', half=0.0030, depth=0.0026))
    xf = 1.700
    sights.append(prism('fs_base', [(xf - 0.012, 0.016), (xf + 0.012, 0.016), (xf + 0.006, ZS - 0.005), (xf - 0.006, ZS - 0.005)], -0.0050, 0.0050, 'Y', bevel=0.0005))
    sights.append(post('fs_post', xf, 0.0030, 0.0025, ZS - 0.006, ZS))
    steel = blued('steel', matte=True)
    pad = P.army_paint('pad', (0.06, 0.05, 0.035), rough=0.9, chip=0.2, dirt=0.3, z_ground=-0.6, z_clean=-0.5)
    points = {
        'grip': (0.352, 0, -0.075), 'support': (0.200, 0, -0.050), 'muzzle': (2.000, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.470, -0.030, 0.010),
    }
    finish('ptrd41', wood, metal, ('bolt', bolt, steel), points, pad, steel, baker=P.bake, extra=[('sights', sights, sight_mat())])


# ------------------------------------------------------------------------------------------------
# Tokarev TT-33
# ------------------------------------------------------------------------------------------------
def tt33():
    W.reset()
    grip, metal, mag = [], [], []
    metal.append(W.box('frame', (0.120, 0.026, 0.024), (0.080, 0, -0.012), bevel=0.0025))
    metal.append(W.torus_arc('trigger_guard', 0.018, 0.0026, math.radians(190), math.radians(350), (0.060, 0, -0.026), segs=16, tube=8))
    metal.append(W.box('trigger', (0.004, 0.004, 0.014), (0.058, 0, -0.030), bevel=0.0008))
    metal.append(W.loft_path('grip_frame', [(0.032, -0.020, 0.026, 0.030), (0.022, -0.060, 0.026, 0.031), (0.014, -0.100, 0.026, 0.030), (0.012, -0.115, 0.026, 0.028)], ring=16, power=3.2))
    for side in (-1, 1):
        g = W.loft_path(f'grip_panel{side}', [(0.032, -0.024, 0.006, 0.026), (0.022, -0.062, 0.006, 0.027), (0.015, -0.105, 0.006, 0.025)], ring=12, power=2.6)
        g.location.y = side * 0.0145
        grip.append(g)
    metal.append(W.lathe('barrel', [(0.090, 0), (0.090, 0.0065), (0.196, 0.0062), (0.196, 0)], segs=16))
    mag.append(W.box('mag_floor', (0.030, 0.022, 0.006), (0.012, 0, -0.118), bevel=0.0010))
    slide = [W.box('slide', (0.196, 0.026, 0.026), (0.098, 0, 0.018), bevel=0.0025)]
    for i in range(7):
        slide.append(W.box(f'serration{i}', (0.0018, 0.027, 0.018), (0.012 + i * 0.0045, 0, 0.018), bevel=0.0003))
    slide.append(W.box('hammer', (0.010, 0.008, 0.016), (-0.002, 0, 0.022), bevel=0.0015))
    ZS = 0.0345
    sights = [notch_plate('rs', 0.010, 0.0030, 0.0110, 0.030, ZS, 'U', half=0.0016, depth=0.0020),
              post('fs', 0.188, 0.0030, 0.0022, 0.030, ZS)]
    steel = blued('steel')
    bake = P.army_paint('bakelite', (0.030, 0.018, 0.012), rough=0.45, chip=0.2, dirt=0.15, z_ground=-0.6, z_clean=-0.5)
    points = {
        'grip': (0.025, 0, -0.050), 'support': (0.020, 0, -0.070), 'muzzle': (0.196, 0, 0.0),
        'sight_rear': (0.010, 0, ZS), 'sight_front': (0.188, 0, ZS), 'ejection': (0.090, -0.014, 0.026), 'mag': (0.015, 0, -0.080),
    }
    finish('tt33', grip, metal, ('bolt', slide, steel), points, bake, steel, size=512, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, blued('mag_steel'))])


# ------------------------------------------------------------------------------------------------
# Grenades (like weapons44.mk2: two baked groups, grip and center empties)
# ------------------------------------------------------------------------------------------------
def _grenade(name, groups, empties):
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        P.bake(ob, size=512, name=f'{name}_{label}')
        objs.append(ob)
    em = [W.empty(k, v) for k, v in empties.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, f'{name}.glb'), objs + em)
    print('EXPORTED', name, sum(len(o.data.polygons) for o in objs), 'faces')


def f1():
    """F-1: an ovoid cast-iron body 55 mm across, 8 x 6 segments, the UZRG fuze with lever, pin and ring. 0.6 kg."""
    W.reset()
    body, fuze = [], []
    prof = [(0.000, 0), (0.004, 0.014), (0.014, 0.024), (0.032, 0.0275), (0.050, 0.0265), (0.066, 0.020), (0.074, 0.013), (0.077, 0.010), (0.077, 0)]
    body.append(W.lathe('body', prof, segs=24))
    for row in range(5):
        x = 0.012 + row * 0.0125
        rr = [0.0220, 0.0268, 0.0278, 0.0258, 0.0205][row]
        for col in range(8):
            a = math.radians(col * 45 + (22.5 if row % 2 else 0))
            body.append(W.box(f'seg{row}_{col}', (0.0100, 0.0150, 0.0040), (x, rr * math.cos(a), rr * math.sin(a)), bevel=0.0016, rot=(a - math.pi / 2, 0, 0)))
    fuze.append(W.cyl('fuze_neck', 0.0095, 0.006, (0.080, 0, 0), segs=18))
    fuze.append(W.lathe('fuze', [(0.083, 0), (0.083, 0.0085), (0.100, 0.0080), (0.103, 0.0055), (0.103, 0)], segs=18))
    fuze.append(W.box('lever', (0.075, 0.012, 0.0025), (0.066, 0, 0.0295), bevel=0.0006, rot=(0, math.radians(6), 0)))
    fuze.append(W.cyl('pin', 0.0012, 0.026, (0.094, 0, 0.004), axis='Y', segs=8))
    fuze.append(W.torus_arc('ring', 0.012, 0.0013, 0, 2 * math.pi, (0.094, 0.024, 0.004), segs=20, tube=6))
    groups = [('paint', body, P.army_paint('green', (0.050, 0.065, 0.040), rough=0.8, chip=1.2, dirt=0.25, z_ground=-0.6, z_clean=-0.5)),
              ('metal', fuze, P.blued_steel('fuze_steel', blue=(0.06, 0.06, 0.055), wear=0.8, rough=0.5, matte=True))]
    _grenade('f1', groups, {'grip': (0.050, 0, 0.020), 'center': (0.045, 0, 0)})


def rgd33():
    """RGD-33 with the fragmentation sleeve: a can 54 mm across on a 150 mm handle (total about 0.19 m)."""
    W.reset()
    body, handle = [], []
    body.append(W.lathe('head', [(0.000, 0), (0.000, 0.0250), (0.004, 0.0270), (0.070, 0.0270), (0.074, 0.0240), (0.076, 0)], segs=28))
    # the sleeve's grid of serrations
    for row in range(4):
        for col in range(12):
            a = math.radians(col * 30 + (15 if row % 2 else 0))
            body.append(W.box(f'sq{row}_{col}', (0.012, 0.012, 0.0025), (0.012 + row * 0.016, 0.0278 * math.cos(a), 0.0278 * math.sin(a)), bevel=0.0010, rot=(a - math.pi / 2, 0, 0)))
    handle.append(W.lathe('handle', [(0.076, 0), (0.076, 0.0155), (0.200, 0.0145), (0.205, 0.0120), (0.205, 0)], segs=18))
    handle.append(W.box('slider', (0.030, 0.006, 0.006), (0.120, 0, 0.0155), bevel=0.0010))
    groups = [('paint', body, P.army_paint('green', (0.055, 0.068, 0.042), rough=0.8, chip=1.1, dirt=0.25, z_ground=-0.6, z_clean=-0.5)),
              ('metal', handle, P.army_paint('handle', (0.060, 0.070, 0.045), rough=0.7, chip=0.8, dirt=0.2, z_ground=-0.6, z_clean=-0.5))]
    _grenade('rgd33', groups, {'grip': (0.150, 0, 0.0), 'center': (0.100, 0, 0)})


BUILD = {
    'mosin9130': mosin, 'mosin9130_pu': lambda: mosin(scoped=True), 'ppsh41': ppsh41, 'dp28': dp28, 'ptrd41': ptrd41,
    'tt33': tt33, 'f1': f1, 'rgd33': rgd33,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
