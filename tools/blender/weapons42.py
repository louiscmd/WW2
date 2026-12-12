"""Hand weapons of the British Eighth Army at El Alamein (October 1942), built like tools/blender/weapons44.py and
exported as glTF (.glb) into public/models/weapons/.

Run:  blender -b --factory-startup --python tools/blender/weapons42.py -- [ids...]

Same model contract as weapons.py / weapons44.py: real dimensions in metres, the bore along +X with the muzzle at
the far end, Z up, +Y to the left; meshes `wood` / `metal` and the extra groups (`sights`, `magazine`) with PBR
finishes baked by pbr.py, a moving `bolt` where there is one, a `*_lod1` copy of each group, and the empties `grip`
(right hand), `support` (left hand), `muzzle`, `sight_rear` / `sight_front` (on the aiming references: the centre of
a rear aperture or the bottom of a U notch, the top of the front blade, or the telescope axis), `ejection` and `mag`.

The Bren's and the Boys' sights are offset to the LEFT of the bore (the magazine stands on top of the gun), so their
sight points have +Y: the game lines the sights up on the view axis and the gun sits to the right of it, as it does
for the man firing one.

Sources: the War Office Small Arms Training pamphlets of 1937-42 (Rifle, Light Machine Gun, Anti-Tank Rifle), the
Lists of Changes, Skennerton's The Lee-Enfield Story and The British Service Lee, Dugelby's The Bren Gun Saga and
museum examples (Royal Armouries, IWM); undocumented dimensions are estimates from photographs, marked as such.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
from weapons import OUT, finish, prism, notch_plate, post, ears, muzzle_brake  # noqa: E402
from weapons44 import aperture, cut, sling_swivel  # noqa: E402


# ------------------------------------------------------------------------------------------------
# Finishes
# ------------------------------------------------------------------------------------------------
def blued(name, wear=0.9):
    """British rust-blued steel: blue-black, worn bright on the edges by years of service and sand."""
    return P.blued_steel(name, blue=(0.046, 0.048, 0.056), wear=wear, rough=0.52)


def black_finish(name):
    """The black-enamelled / phosphated finish of the wartime Bren and Boys."""
    return P.blued_steel(name, blue=(0.034, 0.035, 0.036), wear=0.8, rough=0.6, matte=True)


def sight_steel():
    return P.blued_steel('sight_steel', blue=(0.058, 0.058, 0.062), wear=1.3, rough=0.5)


def enfield_wood(name='wood'):
    """Oiled walnut furniture (much wartime SMLE wood was beech, lighter; these are the older walnut ones)."""
    return P.gun_wood(name, light=(0.24, 0.11, 0.045), dark=(0.075, 0.030, 0.010), finish=0.6)


# ------------------------------------------------------------------------------------------------
# Rifle No. 1 Mk III* (the SMLE). 1.13 m, barrel 640 mm (25.2 in), 3.96 kg. Two-piece stock: the butt screwed into
# the socket behind the action, the fore-end running right to the muzzle, where the nose cap carries the bayonet boss
# and the front blade between two tall protecting wings (the "snub nose"). Rear sight: the tangent leaf with its U
# notch on the barrel just ahead of the receiver (sight radius about 0.49 m); charger bridge over the action;
# cock-on-closing bolt with its knob bent down over the trigger; ten-round box magazine under the action.
# The Mk III* dropped the magazine cut-off and the long-range volley sights. Sight line 30 mm over the bore
# (estimate from drawings).
# (T): the Holland & Holland conversion with the 3x Aldis (or PPCo) telescope on a pad on the left of the action.
# ------------------------------------------------------------------------------------------------
def smle(scoped=False):
    W.reset()
    wood, metal, mag = [], [], []
    butt = [
        (0.000, -0.010, -0.149, 0.041), (0.010, -0.009, -0.150, 0.044), (0.090, -0.011, -0.137, 0.045),
        (0.190, -0.015, -0.112, 0.042), (0.270, -0.019, -0.092, 0.037), (0.315, -0.020, -0.083, 0.032),
        (0.345, -0.019, -0.084, 0.031), (0.368, -0.015, -0.090, 0.032), (0.385, -0.012, -0.083, 0.035),
        (0.396, -0.010, -0.068, 0.038),
    ]
    b = W.loft('butt', butt, ring=28, power=2.7)
    W.add_mods(b, subsurf=1)
    wood.append(b)
    # Fore-end: one piece from the socket to the nose cap round the magazine well, with the rear and front handguards
    # on top of the barrel either side of the rear sight
    fore = [
        (0.400, -0.004, -0.060, 0.039), (0.440, -0.003, -0.058, 0.040), (0.520, -0.003, -0.056, 0.038),
        (0.560, 0.006, -0.048, 0.036), (0.640, 0.008, -0.040, 0.034), (0.800, 0.008, -0.035, 0.032),
        (0.960, 0.007, -0.032, 0.031), (1.075, 0.006, -0.029, 0.030), (1.086, 0.006, -0.028, 0.029),
    ]
    f = W.loft('forend', fore, ring=26, power=2.7)
    W.add_mods(f, subsurf=1)
    wood.append(f)
    wood.append(W.loft('hg_rear', [(0.560, 0.0160, -0.004, 0.030), (0.566, 0.0168, -0.004, 0.032), (0.598, 0.0165, -0.004, 0.032), (0.603, 0.0158, -0.004, 0.030)], ring=20, power=2.8))
    wood.append(W.loft('hg_front', [(0.668, 0.0158, -0.004, 0.030), (0.674, 0.0166, -0.004, 0.032), (1.070, 0.0150, -0.004, 0.031), (1.084, 0.0144, -0.004, 0.030)], ring=20, power=2.8))
    # Butt plate (brass on the old ones, steel by 1942) with the trap for the oil bottle, the socket and the marking disc
    metal.append(W.loft('buttplate', [(-0.004, -0.009, -0.150, 0.042), (0.004, -0.009, -0.151, 0.0445)], ring=28, power=2.7))
    metal.append(W.loft('socket', [(0.392, -0.006, -0.070, 0.040), (0.402, -0.005, -0.066, 0.041)], ring=24, power=2.7))
    metal.append(W.cyl('disc', 0.016, 0.003, (0.240, -0.020, -0.070), axis='Y', segs=24))
    # Action body: the receiver with its bridge and the charger guide, the receiver ring, the barrel
    metal.append(W.box('receiver', (0.150, 0.030, 0.034), (0.475, 0, -0.004), bevel=0.003))
    metal.append(prism('bridge', [(-0.0150, 0.010), (0.0150, 0.010), (0.0150, 0.020), (0.0110, 0.0245), (-0.0110, 0.0245), (-0.0150, 0.020)], 0.462, 0.480, 'X', bevel=0.001))
    metal.append(prism('charger_guide', [(-0.0112, 0.0230), (-0.0055, 0.0230), (-0.0055, 0.0270), (-0.0112, 0.0270)], 0.464, 0.478, 'X', bevel=0.0004))
    metal.append(prism('charger_guide2', [(0.0055, 0.0230), (0.0112, 0.0230), (0.0112, 0.0270), (0.0055, 0.0270)], 0.464, 0.478, 'X', bevel=0.0004))
    metal.append(W.lathe('ring', [(0.548, 0), (0.548, 0.0170), (0.565, 0.0170), (0.568, 0.0150), (0.568, 0)], segs=32))
    metal.append(W.lathe('barrel', [(0.565, 0), (0.565, 0.0145), (0.610, 0.0138), (0.700, 0.0128), (0.900, 0.0112), (1.100, 0.0098), (1.128, 0.0094), (1.130, 0.0086), (1.130, 0)], segs=32))
    metal.append(W.cyl('bore', 0.0040, 0.002, (1.1305, 0, 0), segs=14))
    # Nose cap: wraps the end of the fore-end, the bayonet boss under the muzzle, the tall protecting wings on top
    metal.append(W.loft('nose_cap', [(1.082, 0.0170, -0.031, 0.033), (1.088, 0.0180, -0.032, 0.034), (1.118, 0.0160, -0.028, 0.031), (1.122, 0.0145, -0.024, 0.028)], ring=24, power=2.6))
    metal.append(W.lathe('boss', [(1.090, 0), (1.090, 0.0080), (1.124, 0.0080), (1.127, 0.0065), (1.127, 0)], segs=18))
    metal[-1].location = (0, 0, -0.022)
    metal.append(W.box('bayonet_bar', (0.040, 0.008, 0.006), (1.095, 0, -0.033), bevel=0.001))
    # Bands and fittings: the middle band with the sling swivel, the screw-on front band, trigger guard and trigger
    metal.append(W.loft('band', [(0.890, 0.0175, -0.034, 0.034), (0.904, 0.0175, -0.034, 0.034)], ring=24, power=2.6))
    metal.append(sling_swivel('swivel_front', 0.897, -0.040, r=0.010))
    metal.append(sling_swivel('swivel_rear', 0.120, -0.146, r=0.011))
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(190), math.radians(352), (0.408, 0, -0.058), segs=20, tube=8))
    metal.append(W.box('guard_tang', (0.120, 0.016, 0.004), (0.440, 0, -0.058), bevel=0.0012))
    metal.append(W.box('trigger', (0.005, 0.004, 0.022), (0.405, 0, -0.071), bevel=0.0012, rot=(0, math.radians(-14), 0)))
    metal.append(W.box('safety', (0.020, 0.004, 0.008), (0.400, 0.0170, 0.004), bevel=0.0012))
    # Ten-round magazine with its finger groove, below the action in front of the guard
    mag.append(W.box('mag_body', (0.075, 0.023, 0.056), (0.487, 0, -0.077), bevel=0.0025))
    mag.append(W.box('mag_floor', (0.080, 0.025, 0.004), (0.487, 0, -0.105), bevel=0.0012))
    mag.append(W.box('mag_lip', (0.060, 0.024, 0.003), (0.487, 0, -0.050), bevel=0.0008))
    # Bolt: body, the cocking piece with its knurled rear and the bolt head; the handle root and the round knob
    bolt = [
        W.cyl('bolt_body', 0.0088, 0.120, (0.470, 0, 0.004), segs=20),
        W.lathe('cocking_piece', [(0.356, 0), (0.356, 0.0085), (0.362, 0.0110), (0.398, 0.0110), (0.400, 0)], segs=24),
        W.box('cocking_lug', (0.014, 0.006, 0.010), (0.372, 0, 0.012), bevel=0.0015),
        W.rod('bolt_root', (0.404, -0.006, 0.006), (0.402, -0.030, 0.000), 0.0050),
        W.rod('bolt_stem', (0.402, -0.030, 0.000), (0.396, -0.042, -0.012), 0.0045),
        W.sphere('bolt_knob', 0.0108, (0.394, -0.047, -0.016), segs=18),
    ]
    # Sights. Rear: the leaf on its bed on the barrel, with the protecting side walls; front: the barleycorn blade
    # between the nose cap's wings. Sight line 30 mm over the bore.
    ZS = 0.030
    sights = []
    xr = 0.6175
    sights.append(prism('rs_bed', [(0.605, 0.0130), (0.660, 0.0130), (0.660, 0.0172), (0.645, 0.0200), (0.608, 0.0200)], -0.0110, 0.0110, 'Y', bevel=0.0006))
    for side in (-1, 1):
        y0 = side * 0.0100
        sights.append(prism(f'rs_wall{side}', [(0.606, 0.0195), (0.652, 0.0195), (0.630, 0.0240), (0.610, 0.0262)], min(y0, y0 + side * 0.0022), max(y0, y0 + side * 0.0022), 'Y', bevel=0.0003))
    sights.append(prism('rs_leaf_arm', [(-0.0060, 0.0195), (0.0060, 0.0195), (0.0060, 0.0215), (-0.0060, 0.0215)], 0.616, 0.652, 'X', bevel=0.0003))
    sights.append(notch_plate('rs_leaf', xr, 0.0025, 0.0150, 0.0200, ZS, 'U', half=0.0016, depth=0.0024))
    xf = 1.108
    sights.extend(ears('fs_wing', xf, 0.020, 0.0130, 0.0024, 0.0150, ZS + 0.0090))
    sights.append(prism('fs_base', [(xf - 0.006, 0.0150), (xf + 0.006, 0.0150), (xf + 0.004, 0.0200), (xf - 0.004, 0.0200)], -0.0032, 0.0032, 'Y', bevel=0.0003))
    sights.append(post('fs_blade', xf, 0.0024, 0.0020, 0.0195, ZS))
    points = {
        'grip': (0.372, 0, -0.058), 'support': (0.780, 0, -0.024), 'muzzle': (1.130, 0, 0),
        'sight_rear': (xr + 0.0012, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.470, -0.016, 0.012), 'mag': (0.487, 0, -0.077),
    }
    name = 'smle'
    if scoped:
        name = 'smle_t'
        # 3x Aldis telescope offset to the left of the bore over the action (the left pad and its two rings), so that
        # chargers still go in; the eye on its axis. Tube 0.27 m, 25 mm across (estimate from photographs).
        SY, SZ = 0.020, 0.054
        tube = W.lathe('scope', [(0.330, 0), (0.330, 0.0150), (0.362, 0.0150), (0.372, 0.0118), (0.560, 0.0118), (0.574, 0.0152), (0.600, 0.0152), (0.600, 0)], segs=28)
        tube.location = (0, SY, SZ)
        metal.append(tube)
        metal.append(W.cyl('scope_drum', 0.0082, 0.014, (0.455, SY, SZ + 0.0175), axis='Z', segs=16))
        metal.append(W.box('scope_pad', (0.130, 0.006, 0.026), (0.480, 0.0175, 0.000), bevel=0.0012))
        for k, x in enumerate((0.400, 0.530)):
            metal.append(W.box(f'mount{k}', (0.014, 0.012, SZ - 0.012), (x, SY - 0.002, (SZ - 0.012) / 2 + 0.006), bevel=0.0015))
            ring = W.lathe(f'ring{k}', [(x - 0.007, 0.0118), (x - 0.007, 0.0142), (x + 0.007, 0.0142), (x + 0.007, 0.0118), (x - 0.007, 0.0118)], segs=28, closed=False)
            ring.location = (0, SY, SZ)
            metal.append(ring)
        points.update({'sight_rear': (0.340, SY, SZ), 'sight_front': (0.590, SY, SZ)})
    steel = blued('steel')
    finish(name, wood, metal, ('bolt', bolt, steel), points, enfield_wood(), steel, baker=P.bake,
           extra=[('sights', sights, sight_steel()), ('magazine', mag, blued('mag_steel', wear=1.1))])


# ------------------------------------------------------------------------------------------------
# Bren Mk I (.303). 1.156 m, barrel 635 mm, 10.15 kg. The body with the curved 30-round magazine standing on top,
# the barrel with its carrying handle and the conical flash hider, the gas cylinder and regulator under it, the
# bipod (folded here) on the gas cylinder, the pistol grip, the butt with its strap on top and the rear hand grip
# under it. Sights on the LEFT of the body (the magazine is in the way): the Mk I's drum rear sight with the
# aperture leaf at the back of the body, the blade on a bracket on the barrel near the muzzle. Sight line about
# 48 mm left of and 36 mm above the bore (estimate from drawings).
# ------------------------------------------------------------------------------------------------
def bren():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, 0.026, -0.108, 0.040), (0.012, 0.027, -0.110, 0.044), (0.110, 0.022, -0.092, 0.045),
                                (0.220, 0.016, -0.062, 0.040), (0.270, 0.016, -0.046, 0.040), (0.292, 0.016, -0.040, 0.042)], ring=24, power=2.8))
    metal.append(W.loft('buttplate', [(-0.006, 0.026, -0.109, 0.041), (0.002, 0.027, -0.110, 0.044)], ring=24, power=2.8))
    metal.append(W.box('butt_strap', (0.250, 0.016, 0.004), (0.150, 0, 0.026), bevel=0.0012))
    # rear hand grip under the butt (the left hand holds it when firing from the bipod)
    wood.append(W.loft_path('rear_grip', [(0.130, -0.088, 0.030, 0.028), (0.128, -0.110, 0.032, 0.030), (0.124, -0.140, 0.030, 0.028), (0.122, -0.150, 0.024, 0.024)], ring=18, power=2.6))
    # Body: the receiver box with its ribs, the trigger group and the pistol grip
    metal.append(W.box('body', (0.330, 0.046, 0.064), (0.455, 0, -0.002), bevel=0.004))
    for side in (-1, 1):
        metal.append(W.box(f'rib{side}', (0.250, 0.003, 0.010), (0.470, side * 0.0240, 0.010), bevel=0.0008))
    metal.append(W.box('trigger_group', (0.110, 0.034, 0.028), (0.375, 0, -0.046), bevel=0.003))
    wood.append(W.loft_path('pistol_grip', [(0.360, -0.052, 0.034, 0.030), (0.352, -0.080, 0.038, 0.032), (0.340, -0.112, 0.040, 0.032), (0.330, -0.140, 0.036, 0.030), (0.327, -0.148, 0.030, 0.026)], ring=20, power=2.6))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0028, math.radians(185), math.radians(355), (0.392, 0, -0.064), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.020), (0.390, 0, -0.072), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    metal.append(W.box('change_lever', (0.020, 0.004, 0.010), (0.410, 0.0190, -0.044), bevel=0.0012))
    metal.append(W.box('mag_well', (0.090, 0.034, 0.012), (0.520, 0, 0.034), bevel=0.0015))
    metal.append(W.box('ejection_cover', (0.080, 0.030, 0.004), (0.520, 0, -0.035), bevel=0.0008))
    # Barrel nut, carrying handle (upright), barrel and the conical flash hider
    metal.append(W.lathe('barrel_nut', [(0.618, 0), (0.618, 0.0230), (0.660, 0.0230), (0.664, 0.0200), (0.664, 0)], segs=28))
    metal.append(W.lathe('barrel', [(0.660, 0), (0.660, 0.0165), (0.700, 0.0158), (0.900, 0.0140), (1.090, 0.0128), (1.090, 0)], segs=28))
    metal.append(W.lathe('flash_hider', [(1.086, 0), (1.086, 0.0135), (1.100, 0.0140), (1.156, 0.0215), (1.156, 0.0175), (1.110, 0.0080), (1.110, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0040, 0.002, (1.111, 0, 0), segs=14))
    metal.append(W.rod('handle_post', (0.690, 0, 0.016), (0.690, 0, 0.050), 0.0060))
    metal.append(W.rod('handle_bar', (0.690, 0, 0.050), (0.800, 0, 0.050), 0.0055))
    wood.append(W.loft('handle_grip', [(0.715, 0.0610, 0.0390, 0.022), (0.722, 0.0630, 0.0370, 0.024), (0.792, 0.0630, 0.0370, 0.024), (0.800, 0.0610, 0.0390, 0.022)], ring=16, power=2.4))
    # Gas cylinder under the barrel, the regulator with its four ports, the bipod clamped on it and folded back
    metal.append(W.cyl('gas_cyl', 0.0115, 0.300, (0.810, 0, -0.033), segs=18))
    metal.append(W.box('gas_block', (0.040, 0.030, 0.052), (0.975, 0, -0.016), bevel=0.003))
    metal.append(W.cyl('regulator', 0.0110, 0.022, (1.008, 0, -0.033), segs=12, bevel=0.002))
    metal.append(W.cyl('bipod_clamp', 0.0170, 0.030, (0.915, 0, -0.033), segs=20, bevel=0.0008))
    for side in (-1, 1):
        metal.append(W.rod(f'leg{side}', (0.905, side * 0.014, -0.040), (0.690, side * 0.026, -0.052), 0.0055, segs=10))
        metal.append(W.box(f'foot{side}', (0.034, 0.012, 0.008), (0.684, side * 0.027, -0.055), bevel=0.0015))
    metal.append(W.box('cocking_handle', (0.012, 0.024, 0.010), (0.585, -0.034, -0.006), bevel=0.0015))
    # Curved 30-round magazine standing on top, leaning forward
    mag.append(W.loft_path('mag_body', [(0.508, 0.036, 0.086, 0.028), (0.515, 0.080, 0.086, 0.028), (0.532, 0.130, 0.084, 0.028), (0.560, 0.180, 0.080, 0.028), (0.596, 0.222, 0.076, 0.028)], ring=16, power=5.0))
    mag.append(W.box('mag_cap', (0.072, 0.030, 0.010), (0.598, 0, 0.226), bevel=0.0015, rot=(0, math.radians(-38), 0)))
    # Sights on the left: the drum rear sight on its bracket with the aperture leaf; the front blade on its bracket
    SY, ZS = 0.048, 0.036
    sights = []
    xr = 0.336
    sights.append(prism('rs_bracket', [(0.020, -0.004), (SY + 0.008, ZS - 0.024), (SY + 0.008, ZS - 0.014), (0.020, 0.012)], xr - 0.016, xr + 0.016, 'X', bevel=0.0008))
    sights.append(W.cyl('rs_drum', 0.0120, 0.016, (xr + 0.012, SY + 0.010, ZS - 0.016), axis='Y', segs=24, bevel=0.0008))
    for side in (-1, 1):
        sights.append(W.box(f'rs_bar{side}', (0.0030, 0.0024, 0.020), (xr, SY + side * 0.0056, ZS - 0.006), bevel=0.0003))
    sights.append(W.box('rs_top', (0.0030, 0.0136, 0.0026), (xr, SY, ZS + 0.0072), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0013, 0.0058, 0.0030, y=SY))
    xf = 1.070
    sights.append(prism('fs_bracket', [(0.010, 0.006), (0.016, -0.004), (SY + 0.005, ZS - 0.020), (SY - 0.002, ZS - 0.012)], xf - 0.010, xf + 0.010, 'X', bevel=0.0006))
    sights.append(W.cyl('fs_collar', 0.0150, 0.020, (xf, 0, 0), segs=24, bevel=0.0006))
    fs = post('fs_blade', xf, 0.0026, 0.0022, ZS - 0.014, ZS)
    fs.location.y = SY
    sights.append(fs)
    for e in ears('fs_ear', xf, 0.012, 0.0110, 0.0020, ZS - 0.016, ZS + 0.004):
        e.location.y = SY
        sights.append(e)
    steel = black_finish('steel')
    points = {
        'grip': (0.340, 0, -0.084), 'support': (0.640, 0, -0.030), 'muzzle': (1.156, 0, 0),
        'sight_rear': (xr, SY, ZS), 'sight_front': (xf, SY, ZS), 'ejection': (0.520, 0, -0.038), 'mag': (0.545, 0, 0.130),
    }
    finish('bren', wood, metal, None, points, enfield_wood(), steel, baker=P.bake,
           extra=[('sights', sights, sight_steel()), ('magazine', mag, black_finish('mag_steel'))])


# ------------------------------------------------------------------------------------------------
# Thompson M1928A1, as bought by Britain in 1940-41. 851 mm, barrel 267 mm, 4.9 kg. Finned barrel, the Cutts
# compensator on the muzzle, the vertical fore grip, the actuator knob on top of the receiver, the Lyman
# adjustable rear sight (a ladder with an aperture slide between protective ears), the detachable walnut butt;
# the 20-round box magazine the British preferred to the 50-round drum.
# ------------------------------------------------------------------------------------------------
def thompson_1928():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, -0.022, -0.140, 0.040), (0.010, -0.020, -0.141, 0.043), (0.080, -0.017, -0.126, 0.044), (0.200, -0.010, -0.086, 0.040),
                                (0.262, -0.006, -0.060, 0.034), (0.290, -0.006, -0.046, 0.030)], ring=24, power=2.7))
    metal.append(W.loft('buttplate', [(-0.005, -0.021, -0.140, 0.040), (0.002, -0.021, -0.141, 0.0430)], ring=24, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.120, -0.122, side=True, y=0.022))
    metal.append(W.box('receiver', (0.246, 0.031, 0.042), (0.408, 0, 0.000), bevel=0.0030))
    metal.append(W.box('frame', (0.180, 0.028, 0.026), (0.385, 0, -0.033), bevel=0.0025))
    metal.append(W.box('ejection_port', (0.032, 0.0010, 0.010), (0.440, -0.0158, 0.006), bevel=0.0003))
    metal.append(W.box('actuator_slot', (0.090, 0.006, 0.0012), (0.470, 0, 0.0212), bevel=0.0003))
    # Finned barrel: cooling rings from the receiver to two thirds of its length, then plain to the compensator
    prof = [(0.528, 0), (0.528, 0.0150)]
    x = 0.536
    while x < 0.690:
        prof += [(x, 0.0150), (x + 0.0015, 0.0178), (x + 0.0045, 0.0178), (x + 0.0060, 0.0150)]
        x += 0.0085
    prof += [(0.700, 0.0128), (0.780, 0.0115), (0.780, 0)]
    metal.append(W.lathe('barrel', prof, segs=28))
    # Cutts compensator: a block with the slots cut across its top
    comp = W.lathe('compensator', [(0.776, 0), (0.776, 0.0150), (0.851, 0.0150), (0.851, 0.0060), (0.846, 0.0060), (0.846, 0)], segs=28)
    cut(comp, [W.box(f'cslot{k}', (0.0035, 0.040, 0.020), (0.792 + k * 0.0085, 0, 0.014), bevel=0) for k in range(6)])
    metal.append(comp)
    # Vertical fore grip on its mount; pistol grip, trigger guard, levers, magazine housing and catch
    metal.append(W.box('fg_mount', (0.050, 0.022, 0.014), (0.620, 0, -0.020), bevel=0.0015))
    wood.append(W.loft_path('fore_grip', [(0.616, -0.026, 0.036, 0.030), (0.614, -0.050, 0.040, 0.034), (0.612, -0.085, 0.040, 0.034), (0.610, -0.110, 0.036, 0.030), (0.609, -0.118, 0.028, 0.026)], ring=20, power=2.6))
    wood.append(W.loft_path('pistol_grip', [(0.338, -0.044, 0.034, 0.028), (0.332, -0.066, 0.038, 0.031), (0.320, -0.100, 0.040, 0.032), (0.310, -0.132, 0.038, 0.030), (0.306, -0.142, 0.032, 0.027)], ring=20, power=2.6))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0026, math.radians(190), math.radians(350), (0.372, 0, -0.046), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.018), (0.370, 0, -0.056), bevel=0.0010, rot=(0, math.radians(-14), 0)))
    metal.append(W.box('selector', (0.014, 0.004, 0.006), (0.318, 0.0170, -0.016), bevel=0.0010))
    metal.append(W.box('safety', (0.014, 0.004, 0.006), (0.345, 0.0170, -0.016), bevel=0.0010))
    metal.append(W.box('mag_housing', (0.044, 0.032, 0.020), (0.452, 0, -0.050), bevel=0.0020))
    metal.append(W.box('mag_catch', (0.008, 0.010, 0.010), (0.426, 0, -0.050), bevel=0.0010))
    # 20-round box magazine
    mag.append(W.box('mag_body', (0.034, 0.024, 0.150), (0.452, 0, -0.120), bevel=0.0015))
    mag.append(W.box('mag_floor', (0.038, 0.027, 0.006), (0.452, 0, -0.196), bevel=0.0012))
    for side in (-1, 1):
        mag.append(W.box(f'mag_rib{side}', (0.022, 0.0012, 0.120), (0.452, side * 0.0124, -0.125), bevel=0.0004))
    # Actuator knob on top of the receiver (the moving `bolt` node)
    bolt = [W.rod('actuator_stem', (0.500, 0, 0.020), (0.500, 0, 0.028), 0.0030, segs=10),
            W.sphere('actuator_knob', 0.0075, (0.500, 0, 0.033), segs=16)]
    # Sights, line 34 mm over the bore. Rear: the Lyman ladder sight with the aperture slide between its two protecting
    # ears; front: a blade on the barrel behind the compensator.
    ZS = 0.034
    sights = []
    xr = 0.300
    sights.append(W.box('rs_base', (0.030, 0.022, 0.005), (0.308, 0, 0.0230), bevel=0.0010))
    for side in (-1, 1):
        y0 = side * 0.0080
        sights.append(prism(f'rs_ear{side}', [(0.294, 0.0225), (0.322, 0.0225), (0.320, 0.0280), (0.306, ZS + 0.0080), (0.296, ZS + 0.0080), (0.294, ZS + 0.0060)], min(y0, y0 + side * 0.0020), max(y0, y0 + side * 0.0020), 'Y', bevel=0.0003))
    for side in (-1, 1):
        sights.append(W.box(f'rs_ladder{side}', (0.0026, 0.0022, ZS - 0.0220 + 0.006), (xr, side * 0.0050, (ZS + 0.0220 + 0.006) / 2), bevel=0.0003))
    sights.append(W.box('rs_slide', (0.0040, 0.0150, 0.0090), (xr - 0.0005, 0, ZS), bevel=0.0004))
    sights.append(aperture('rs_aperture', xr - 0.0030, ZS, 0.0011, 0.0042, 0.0020))
    xf = 0.770
    sights.append(prism('fs_base', [(xf - 0.006, 0.0105), (xf + 0.006, 0.0105), (xf + 0.004, 0.0210), (xf - 0.003, 0.0215)], -0.0040, 0.0040, 'Y', bevel=0.0004))
    sights.append(post('fs_blade', xf, 0.0028, 0.0022, 0.0205, ZS))
    steel = blued('steel')
    points = {
        'grip': (0.326, 0, -0.082), 'support': (0.612, 0, -0.070), 'muzzle': (0.851, 0, 0),
        'sight_rear': (xr - 0.003, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.440, -0.016, 0.006), 'mag': (0.452, 0, -0.110),
    }
    finish('thompson_1928', wood, metal, ('bolt', bolt, steel), points, P.gun_wood('wood', light=(0.22, 0.095, 0.036), dark=(0.07, 0.027, 0.009), finish=0.62), steel, baker=P.bake,
           extra=[('sights', sights, sight_steel()), ('magazine', mag, blued('mag_steel', wear=1.1))])


# ------------------------------------------------------------------------------------------------
# Pistol, Revolver, No. 2 Mk I* (.38/200). 260 mm overall, 127 mm (5 in) barrel, 0.77 kg, six chambers. A
# top-break revolver: the barrel hinged at the front of the frame, the stirrup latch over the hammer holding the
# top strap; double action only on the Mk I* (no hammer spur, no cocking). The rear sight is the notch in the
# latch, the front a half-moon blade on the barrel rib. Grips of black or brown moulded plastic (wood on early ones).
# Here x = 0 is the back of the frame, the bore along +X 0 mm, the cylinder axis 11 mm below it.
# ------------------------------------------------------------------------------------------------
def enfield_no2():
    W.reset()
    metal, grips = [], []
    CZ = -0.0110  # cylinder axis
    metal.append(W.box('frame', (0.082, 0.022, 0.040), (0.036, 0, -0.012), bevel=0.0030))
    metal.append(W.box('top_strap', (0.090, 0.016, 0.008), (0.040, 0, 0.0115), bevel=0.0020))
    # cylinder with its six chambers and flutes
    cyl = W.lathe('cylinder', [(0.030, 0), (0.030, 0.0185), (0.032, 0.0198), (0.068, 0.0198), (0.070, 0.0185), (0.070, 0)], segs=36)
    cyl.location.z = CZ
    cutters = []
    for k in range(6):
        a = math.radians(60 * k + 30)
        cutters.append(W.cyl(f'flute{k}', 0.0042, 0.024, (0.049, 0.0215 * math.cos(a), CZ + 0.0215 * math.sin(a)), segs=12))
    cut(cyl, cutters)
    holes = []
    for k in range(6):
        a = math.radians(60 * k + 90)
        holes.append(W.cyl(f'chamber{k}', 0.0047, 0.010, (0.070, 0.0110 * math.cos(a), CZ + 0.0110 * math.sin(a)), segs=12))
    cut(cyl, holes)
    metal.append(cyl)
    # Barrel with its top rib and the ejector lug under it; hinge at the front of the frame
    metal.append(W.lathe('barrel', [(0.070, 0), (0.070, 0.0095), (0.080, 0.0088), (0.200, 0.0082), (0.205, 0.0076), (0.205, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0045, 0.002, (0.2055, 0, 0), segs=14))
    metal.append(W.box('rib', (0.130, 0.0080, 0.0050), (0.138, 0, 0.0088), bevel=0.0012))
    metal.append(W.box('lug', (0.045, 0.012, 0.016), (0.094, 0, -0.016), bevel=0.0020))
    metal.append(W.cyl('hinge', 0.0050, 0.022, (0.072, 0, -0.030), axis='Y', segs=16))
    # Stirrup latch over the hammer, the spurless hammer, trigger and guard
    metal.append(prism('latch', [(-0.0100, 0.0060), (0.0100, 0.0060), (0.0100, 0.0175), (0.0028, 0.0175), (0.0028, 0.0145), (-0.0028, 0.0145), (-0.0028, 0.0175), (-0.0100, 0.0175)], 0.000, 0.012, 'X', bevel=0.0004))
    metal.append(W.box('hammer', (0.012, 0.008, 0.016), (-0.004, 0, 0.002), bevel=0.0030))
    metal.append(W.torus_arc('trigger_guard', 0.017, 0.0024, math.radians(190), math.radians(355), (0.040, 0, -0.034), segs=18, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.020), (0.036, 0, -0.038), bevel=0.0015, rot=(0, math.radians(-18), 0)))
    # Bird's-head grip sloping back, with the lanyard ring at its heel
    path = [(0.004, -0.028), (-0.004, -0.050), (-0.016, -0.075), (-0.028, -0.098), (-0.034, -0.108)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.0190) for (x, z), d in zip(path, (0.036, 0.036, 0.034, 0.032, 0.026))], ring=18, power=3.0))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.0300) for (x, z), d in zip(path[1:], (0.034, 0.034, 0.032, 0.026))], ring=18, power=2.6))
    metal.append(W.torus_arc('lanyard', 0.007, 0.0012, 0, 2 * math.pi, (-0.040, 0, -0.112), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    ZS = 0.0145
    xf = 0.196
    sights = [prism('fs', [(xf - 0.010, 0.0112), (xf + 0.004, 0.0112), (xf + 0.002, 0.0135), (xf - 0.002, ZS), (xf - 0.006, 0.0135)], -0.0011, 0.0011, 'Y', bevel=0.0001)]
    steel = blued('steel', wear=1.1)
    points = {
        'grip': (-0.008, 0, -0.052), 'support': (-0.010, 0.012, -0.062), 'muzzle': (0.205, 0, 0.000),
        'sight_rear': (0.006, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.050, 0, 0.000),
    }
    finish('enfield_no2', grips, metal, None, points, P.bakelite('grips', (0.020, 0.012, 0.008), rough=0.5), steel, baker=P.bake,
           extra=[('sights', sights, sight_steel())])


# ------------------------------------------------------------------------------------------------
# Rifle, Anti-Tank, .55 in, Boys Mk I. 1.575 m, barrel 910 mm, 16.3 kg. A long bolt-action rifle: the round barrel
# with the cylindrical muzzle brake, the 5-round box magazine standing on top of the action, the folding T-monopod
# under the barrel, the carrying handle on top, the pistol grip, the steel butt with its rubber recoil pad on a
# spring, the leather-covered cheek rest and the rear hand grip under the butt. Sights on a bracket on the LEFT:
# the aperture drum for 300 and 500 yards, the front blade near the muzzle (offsets estimated from photographs).
# ------------------------------------------------------------------------------------------------
def boys():
    W.reset()
    wood, metal, mag = [], [], []
    # Butt: rubber pad on its spring housing, the steel butt frame and cheek rest, the rear grip underneath
    rubber = [W.box('pad', (0.030, 0.050, 0.150), (0.015, 0, -0.050), bevel=0.010)]
    metal.append(W.loft('butt', [(0.030, 0.020, -0.120, 0.044), (0.060, 0.018, -0.110, 0.042), (0.150, 0.010, -0.060, 0.034), (0.200, 0.010, -0.032, 0.040)], ring=20, power=3.0))
    rubber.append(W.loft('cheek', [(0.070, 0.036, 0.006, 0.040), (0.080, 0.040, 0.004, 0.044), (0.150, 0.036, 0.008, 0.040), (0.160, 0.030, 0.010, 0.032)], ring=18, power=2.6))
    wood.append(W.loft_path('rear_grip', [(0.110, -0.090, 0.032, 0.028), (0.108, -0.115, 0.034, 0.030), (0.104, -0.145, 0.032, 0.028), (0.102, -0.155, 0.026, 0.024)], ring=18, power=2.6))
    # Receiver tube, bolt way, pistol grip, trigger guard
    metal.append(W.lathe('receiver', [(0.190, 0), (0.190, 0.0250), (0.200, 0.0270), (0.600, 0.0270), (0.610, 0.0240), (0.610, 0)], segs=32))
    metal.append(W.box('trigger_housing', (0.090, 0.030, 0.026), (0.300, 0, -0.032), bevel=0.003))
    wood.append(W.loft_path('pistol_grip', [(0.300, -0.045, 0.036, 0.030), (0.293, -0.075, 0.040, 0.032), (0.282, -0.110, 0.040, 0.032), (0.274, -0.138, 0.036, 0.030), (0.272, -0.146, 0.030, 0.026)], ring=20, power=2.6))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0028, math.radians(185), math.radians(355), (0.320, 0, -0.050), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.006, 0.022), (0.318, 0, -0.060), bevel=0.0012, rot=(0, math.radians(-12), 0)))
    # Magazine well and the 5-round box on top
    metal.append(W.box('mag_well', (0.110, 0.050, 0.014), (0.420, 0, 0.030), bevel=0.002))
    mag.append(W.box('mag_body', (0.100, 0.044, 0.100), (0.420, 0, 0.085), bevel=0.003))
    mag.append(W.box('mag_top', (0.106, 0.048, 0.008), (0.420, 0, 0.137), bevel=0.002))
    mag.append(W.box('mag_rib', (0.070, 0.046, 0.006), (0.420, 0, 0.105), bevel=0.0015))
    # Barrel, muzzle brake, monopod and carrying handle
    metal.append(W.lathe('barrel', [(0.600, 0), (0.600, 0.0215), (0.660, 0.0205), (1.000, 0.0185), (1.490, 0.0165), (1.490, 0)], segs=32))
    metal.append(muzzle_brake('brake', 1.480, 1.575, 0.0300, 0.0095, [1.505, 1.530, 1.555], (90, 0), 0.0075))
    metal.append(W.cyl('bore', 0.0072, 0.002, (1.540, 0, 0), segs=14))
    metal.append(W.cyl('monopod_clamp', 0.0270, 0.035, (0.760, 0, 0), segs=24, bevel=0.0008))
    metal.append(W.rod('monopod_leg', (0.760, 0, -0.025), (0.760, 0, -0.200), 0.0090))
    metal.append(W.rod('monopod_foot', (0.760, -0.070, -0.205), (0.760, 0.070, -0.205), 0.0085))
    metal.append(W.rod('handle_post_r', (0.880, 0, 0.018), (0.880, 0, 0.062), 0.0065))
    metal.append(W.rod('handle_post_f', (0.980, 0, 0.016), (0.980, 0, 0.062), 0.0065))
    wood.append(W.loft('handle_grip', [(0.880, 0.0750, 0.0530, 0.024), (0.888, 0.0770, 0.0510, 0.026), (0.972, 0.0770, 0.0510, 0.026), (0.980, 0.0750, 0.0530, 0.024)], ring=16, power=2.4))
    # Bolt: the handle with its big knob on the right, the cocking piece at the back
    bolt = [W.lathe('cocking_piece', [(0.150, 0), (0.150, 0.016), (0.160, 0.020), (0.192, 0.020), (0.192, 0)], segs=24),
            W.rod('bolt_root', (0.250, -0.024, 0.006), (0.250, -0.060, -0.004), 0.0065),
            W.sphere('bolt_knob', 0.0150, (0.250, -0.070, -0.008), segs=18)]
    # Sights on the left
    SY, ZS = 0.050, 0.036
    sights = []
    xr = 0.520
    sights.append(prism('rs_bracket', [(0.020, -0.006), (SY + 0.010, ZS - 0.026), (SY + 0.010, ZS - 0.014), (0.020, 0.014)], xr - 0.020, xr + 0.020, 'X', bevel=0.0008))
    sights.append(W.cyl('rs_drum', 0.0110, 0.016, (xr + 0.010, SY + 0.010, ZS - 0.017), axis='Y', segs=24, bevel=0.0008))
    for side in (-1, 1):
        sights.append(W.box(f'rs_bar{side}', (0.0030, 0.0024, 0.020), (xr, SY + side * 0.0060, ZS - 0.006), bevel=0.0003))
    sights.append(W.box('rs_top', (0.0030, 0.0144, 0.0026), (xr, SY, ZS + 0.0076), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0014, 0.0062, 0.0030, y=SY))
    xf = 1.300
    sights.append(prism('fs_bracket', [(0.012, 0.008), (0.018, -0.004), (SY + 0.005, ZS - 0.020), (SY - 0.002, ZS - 0.012)], xf - 0.012, xf + 0.012, 'X', bevel=0.0006))
    sights.append(W.cyl('fs_collar', 0.0195, 0.024, (xf, 0, 0), segs=24, bevel=0.0006))
    fs = post('fs_blade', xf, 0.0030, 0.0026, ZS - 0.014, ZS)
    fs.location.y = SY
    sights.append(fs)
    for e in ears('fs_ear', xf, 0.014, 0.0120, 0.0022, ZS - 0.016, ZS + 0.005):
        e.location.y = SY
        sights.append(e)
    steel = black_finish('steel')
    points = {
        'grip': (0.290, 0, -0.080), 'support': (0.640, 0, -0.032), 'muzzle': (1.575, 0, 0),
        'sight_rear': (xr, SY, ZS), 'sight_front': (xf, SY, ZS), 'ejection': (0.380, -0.027, 0.010), 'mag': (0.420, 0, 0.085),
    }
    finish('boys', wood, metal, ('bolt', bolt, steel), points, enfield_wood(), steel, baker=P.bake,
           extra=[('sights', sights, sight_steel()), ('magazine', mag, black_finish('mag_steel')),
                  ('rubber', rubber, P.rubber('rubber', (0.030, 0.022, 0.016)))])


# ------------------------------------------------------------------------------------------------
# Grenade, Hand, No. 36M Mk I (the Mills bomb). Oval cast-iron body 95 mm long and 61 mm across, cut into
# segments by grooves, the centre piece on top with the striker lever down one side and the safety pin with its
# ring, the base plug with the detonator underneath and the filling plug on the side. 765 g, about 71 g of Baratol.
# Lacquered dark green-brown; a red ring of crosses showed it was filled (not modelled). Along +X from the base.
# ------------------------------------------------------------------------------------------------
def no36():
    W.reset()
    body, fuze = [], []
    # core, and the segments standing proud of it between the grooves (4 rings of 8, the ends plain)
    prof = [(0.000, 0), (0.000, 0.0125), (0.004, 0.0180), (0.014, 0.0245), (0.030, 0.0275), (0.048, 0.0280), (0.066, 0.0268), (0.080, 0.0230), (0.090, 0.0175), (0.094, 0.0135), (0.094, 0)]
    body.append(W.lathe('body', prof, segs=32))
    for row, (x, rr) in enumerate(((0.024, 0.0268), (0.040, 0.0284), (0.056, 0.0284), (0.072, 0.0262))):
        for col in range(8):
            a = math.radians(col * 45 + (22.5 if row % 2 else 0) * 0)
            body.append(W.box(f'seg{row}_{col}', (0.0140, 0.0172, 0.0050), (x, rr * math.cos(a), rr * math.sin(a)), bevel=0.0016, rot=(a - math.pi / 2, 0, 0)))
    body.append(W.lathe('base_plug', [(-0.006, 0), (-0.006, 0.0110), (0.001, 0.0115), (0.001, 0)], segs=20))
    body.append(W.cyl('filler_plug', 0.0070, 0.006, (0.048, 0, -0.0305), axis='Z', segs=16))
    # Centre piece, lever, pin and ring
    fuze.append(W.lathe('centre', [(0.092, 0), (0.092, 0.0120), (0.104, 0.0112), (0.106, 0.0080), (0.106, 0)], segs=20))
    fuze.append(W.box('lever_top', (0.016, 0.014, 0.003), (0.103, 0, 0.0120), bevel=0.0006))
    fuze.append(W.box('lever', (0.072, 0.013, 0.0025), (0.066, 0, 0.0318), bevel=0.0006, rot=(0, math.radians(14), 0)))
    fuze.append(W.box('lever_hook', (0.008, 0.013, 0.006), (0.098, 0, 0.0160), bevel=0.0006))
    fuze.append(W.cyl('pin', 0.0012, 0.034, (0.099, 0, 0.0060), axis='Y', segs=8))
    fuze.append(W.torus_arc('ring', 0.012, 0.0013, 0, 2 * math.pi, (0.099, 0.030, 0.0060), segs=20, tube=6))
    groups = [('paint', body, P.army_paint('lacquer', (0.085, 0.080, 0.045), rough=0.6, chip=1.4, dirt=0.25, z_ground=-0.6, z_clean=-0.5)),
              ('metal', fuze, P.blued_steel('fuze_steel', blue=(0.06, 0.06, 0.055), wear=0.9, rough=0.55, matte=True))]
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        P.bake(ob, size=512, name=f'no36_{label}')
        objs.append(ob)
    empties = [W.empty(k, v) for k, v in {'grip': (0.055, 0, 0.022), 'center': (0.050, 0, 0)}.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, 'no36.glb'), objs + empties)
    print('EXPORTED no36', sum(len(o.data.polygons) for o in objs), 'faces')


BUILD = {
    'smle': smle, 'smle_t': lambda: smle(scoped=True), 'bren': bren, 'thompson_1928': thompson_1928,
    'enfield_no2': enfield_no2, 'boys': boys, 'no36': no36,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
