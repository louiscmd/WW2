"""Hand weapons of Tarawa (Betio, 20-23 November 1943): the Imperial Japanese Navy's Special Naval Landing Force
(the Sasebo 7th SNLF and the 3rd Special Base Force under Rear Admiral Shibasaki) and the US Marines of the 2nd
Marine Division. Built like tools/blender/weapons44.py and exported as glTF (.glb) into public/models/weapons/.

Run:  blender -b --factory-startup --python tools/blender/weapons_pacific.py -- [ids...]

Same model contract as weapons.py: real dimensions in metres, the bore along +X with the muzzle at the far end,
Z up, +Y to the left; meshes `wood`/`metal` and the extra groups (`sights`, `magazine`, ...) with PBR finishes
baked by pbr.py, a moving `bolt` where there is one, a `*_lod1` copy of each group, and the empties `grip`,
`support`, `muzzle`, `sight_rear` / `sight_front` (on the aiming references) and `ejection` (and `mag`).

Japan: Arisaka Type 99 short rifle (7.7 mm), Type 38 rifle (6.5 mm), Type 97 sniper rifle (the Type 38 with the
2.5x Type 97 telescope offset to the left), Type 96 light machine gun (6.5 mm, top magazine, sights offset to the
left), Type 14 Nambu pistol (8 mm), Type 97 hand grenade, Type 89 grenade discharger ("knee mortar", 50 mm).
US Marines 1943: the M1 Carbine (the Garand, Thompson, BAR and M1911 are the Omaha models).

Sources: the US War Department's TM-E 30-480 Handbook on Japanese Military Forces (1944) and its Japanese
Infantry Weapons (Special Series 19, 1943), TM 9-1276 (carbine), museum references for dimensions. Where a
dimension is not documented it is an estimate, marked in a comment.
"""
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402,F401
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
from weapons import OUT, finish, prism, notch_plate, barleycorn, post, ears  # noqa: E402
from weapons44 import parkerized, walnut, aperture, sling_swivel, sight_mat  # noqa: E402


# ------------------------------------------------------------------------------------------------
# Finishes: Japanese arsenal bluing (a deep blue-black, worn bright on the edges by salt air), the stocks of
# Japanese chestnut or zelkova in a reddish-brown lacquer finish.
# ------------------------------------------------------------------------------------------------
def jp_steel(name='steel', wear=0.9):
    return P.blued_steel(name, blue=(0.030, 0.034, 0.046), wear=wear, rough=0.5, bright=(0.50, 0.50, 0.48), grime=0.9)


def jp_wood(name='wood'):
    return P.gun_wood(name, light=(0.30, 0.13, 0.045), dark=(0.10, 0.038, 0.012), finish=0.7)


def jp_sight():
    return P.blued_steel('sight_steel', blue=(0.040, 0.044, 0.052), wear=1.3, rough=0.48)


# ------------------------------------------------------------------------------------------------
# Arisaka rifles. Mauser-type turn-bolt actions with the Arisaka's own features: the big round knurled safety knob
# at the rear of the bolt, a sheet-steel dust cover over the receiver that slides with the bolt, a handguard over
# the whole barrel to the upper band, a two-piece butt, the cleaning rod under the muzzle.
#   type38: Rifle Type 38 (1905), 6.5 x 50 mm SR, 1.275 m, barrel 797 mm, 3.95 kg; ladder rear sight on the barrel,
#           open barleycorn front sight. The rifle of most of the SNLF on Betio.
#   type99: Short Rifle Type 99 (1939), 7.7 x 58 mm, 1.118 m, barrel 657 mm, 3.8 kg; folding leaf rear sight with the
#           anti-aircraft lead arms, front sight between protective ears, the wire monopod under the fore-end
#           (early rifles), an oval bolt knob.
#   type97: Sniper Rifle Type 97 (1937): a Type 38 with the bolt handle turned down and the 2.5x Type 97
#           telescope (10 degree field) offset to the left so the rifle can still be loaded with chargers; a monopod.
# Sight-line heights over the bore are estimates from photographs.
# ------------------------------------------------------------------------------------------------
def arisaka(kind):
    W.reset()
    wood, metal = [], []
    L = {'type38': 1.275, 'type97': 1.275, 'type99': 1.118}[kind]
    fe = L - 0.105  # end of the fore-end at the upper band (nose cap)
    long = kind != 'type99'
    stock = [
        (0.000, -0.020, -0.134, 0.040), (0.010, -0.019, -0.135, 0.043), (0.080, -0.017, -0.123, 0.044),
        (0.170, -0.017, -0.100, 0.041), (0.250, -0.019, -0.074, 0.036), (0.300, -0.019, -0.062, 0.032),
        (0.340, -0.016, -0.061, 0.031), (0.372, -0.012, -0.064, 0.034), (0.398, -0.008, -0.060, 0.037),
        (0.440, -0.006, -0.062, 0.038), (0.565, -0.006, -0.060, 0.038), (0.595, -0.006, -0.046, 0.036),
        (0.650, -0.004, -0.038, 0.034), (0.760, -0.003, -0.034, 0.032), (fe - 0.15, -0.002, -0.030, 0.030),
        (fe - 0.01, -0.002, -0.028, 0.028), (fe, -0.002, -0.026, 0.026),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    # the full-length handguard from the receiver ring to the upper band
    wood.append(W.loft('handguard', [(0.612, 0.0150, 0.004, 0.026), (0.624, 0.0156, 0.004, 0.028), (fe - 0.02, 0.0132, 0.004, 0.026), (fe - 0.004, 0.0126, 0.004, 0.025)], ring=20, power=2.2))
    # two-piece butt: the joint of the lower piece glued on, a dark line along the underside of the butt
    metal.append(W.box('butt_joint', (0.20, 0.034, 0.0012), (0.10, 0, -0.112), bevel=0.0004, rot=(0, math.radians(-14), 0)))
    # Barrel and receiver (round, with the chrysanthemum on the ring)
    br = 0.0150 if kind == 'type99' else 0.0138
    metal.append(W.lathe('barrel', [(0.595, 0), (0.595, br), (0.630, br), (0.640, br - 0.0016), (0.760, br - 0.0024), (0.950, br - 0.0034),
                                    (L - 0.03, br - 0.0045), (L, br - 0.0048), (L, 0)], segs=40))
    metal.append(W.cyl('bore', 0.0036 if long else 0.0042, 0.003, (L + 0.0005, 0, 0), segs=16))
    metal.append(W.lathe('receiver', [(0.400, 0), (0.400, 0.0148), (0.430, 0.0156), (0.436, 0.0148), (0.548, 0.0148),
                                      (0.552, 0.0170), (0.594, 0.0170), (0.596, 0)], segs=44))
    metal.append(W.cyl('mum', 0.0060, 0.0012, (0.574, 0, 0.0172), axis='Z', segs=16))  # the chrysanthemum (ground off on surrendered rifles)
    # Bands: the lower band with the sling swivel on the left, the upper band with the bayonet lug below it
    xl = 0.80 if not long else 0.86
    metal.append(W.loft('band_lower', [(xl, 0.0165, -0.034, 0.034), (xl + 0.004, 0.017, -0.0345, 0.0345), (xl + 0.016, 0.017, -0.0345, 0.0345), (xl + 0.020, 0.0165, -0.034, 0.034)], ring=24, power=2.4))
    metal.append(sling_swivel('swivel_front', xl + 0.010, 0.0, r=0.010, y=0.020, side=True))
    metal.append(W.loft('band_upper', [(fe, 0.0145, -0.028, 0.030), (fe + 0.004, 0.0150, -0.029, 0.0305), (fe + 0.040, 0.0130, -0.027, 0.026), (fe + 0.046, 0.0115, -0.022, 0.022)], ring=24, power=2.4))
    metal.append(W.box('bayonet_lug', (0.034, 0.010, 0.012), (fe + 0.030, 0, -0.026), bevel=0.0015))
    metal.append(W.rod('cleaning_rod', (fe - 0.10, 0, -0.019), (fe + 0.062, 0, -0.019), 0.0030, segs=10))
    metal.append(W.sphere('rod_tip', 0.0042, (fe + 0.064, 0, -0.019), segs=12))
    # Trigger guard with the floor plate, trigger, butt plate, rear sling swivel on the left of the butt
    metal.append(W.torus_arc('trigger_guard', 0.026, 0.0028, math.radians(185), math.radians(355), (0.430, 0, -0.060), segs=22, tube=8))
    metal.append(W.box('floorplate', (0.090, 0.022, 0.004), (0.505, 0, -0.0600), bevel=0.0012))
    metal.append(W.box('trigger', (0.005, 0.004, 0.024), (0.427, 0, -0.074), bevel=0.0012, rot=(0, math.radians(-16), 0)))
    metal.append(W.loft('buttplate', [(-0.004, -0.020, -0.135, 0.041), (0.003, -0.020, -0.135, 0.0435)], ring=28, power=2.7))
    metal.append(sling_swivel('swivel_rear', 0.200, -0.060, r=0.010, y=0.021, side=True))
    # Bolt (the moving `bolt` node): body, the round knurled safety knob at the rear, the handle with its knob,
    # and the dust cover riding on the receiver above it
    knob_r = 0.0105 if kind == 'type38' else 0.0095
    bolt = [
        W.cyl('bolt_body', 0.0090, 0.120, (0.466, 0, 0.0030), segs=20),
        W.lathe('safety_knob', [(0.368, 0), (0.368, 0.0120), (0.372, 0.0160), (0.392, 0.0160), (0.398, 0.0130), (0.404, 0.0090), (0.404, 0)], segs=36),
    ]
    for k in range(12):  # the knurling round the knob
        a = k * math.tau / 12
        bolt.append(W.box(f'knurl{k}', (0.018, 0.0030, 0.0018), (0.382, 0.0160 * math.sin(a), 0.0160 * math.cos(a)), bevel=0.0004, rot=(a, 0, 0)))
    bolt.append(W.rod('bolt_root', (0.418, -0.004, 0.006), (0.418, -0.026, 0.004), 0.0050))
    if kind == 'type97':  # turned down to clear the telescope
        bolt.append(W.rod('bolt_stem', (0.418, -0.026, 0.004), (0.410, -0.040, -0.024), 0.0042))
        bolt.append(W.sphere('bolt_knob', knob_r, (0.408, -0.043, -0.030), segs=18))
    else:
        bolt.append(W.rod('bolt_stem', (0.418, -0.026, 0.004), (0.418, -0.050, 0.002), 0.0042))
        kn = W.sphere('bolt_knob', knob_r, (0.418, -0.056, 0.002), segs=18)
        if kind == 'type99':
            kn.scale = (1.0, 0.9, 1.35)  # the oval knob of the Type 99
        bolt.append(kn)
    bolt.append(W.box('dust_cover', (0.108, 0.026, 0.0016), (0.495, 0, 0.0178), bevel=0.0005))
    for side in (-1, 1):
        bolt.append(W.box(f'dust_cover_side{side}', (0.108, 0.0014, 0.010), (0.495, side * 0.0146, 0.0110), bevel=0.0004))
    bolt.append(W.box('dust_cover_ridges', (0.090, 0.010, 0.0010), (0.495, 0, 0.0190), bevel=0.0003))
    # Monopod folded under the fore-end (Type 99 early rifles, the Type 97 sniper)
    if kind in ('type99', 'type97'):
        px = xl + 0.024
        metal.append(W.cyl('monopod_pivot', 0.0045, 0.020, (px, 0, -0.036), axis='Y', segs=12))
        metal.append(W.rod('monopod_leg_l', (px, 0.006, -0.038), (px + 0.200, 0.006, -0.034), 0.0018, segs=8))
        metal.append(W.rod('monopod_leg_r', (px, -0.006, -0.038), (px + 0.200, -0.006, -0.034), 0.0018, segs=8))
        metal.append(W.rod('monopod_foot', (px + 0.200, 0.008, -0.034), (px + 0.200, -0.008, -0.034), 0.0022, segs=8))
    sights = []
    if kind == 'type99':
        # Leaf rear sight on the barrel ahead of the receiver: battle notch on the leaf frame (folded down, 300 m),
        # the folding anti-aircraft lead arms either side (stowed flat)
        ZS = 0.0255
        xr = 0.655
        sights.append(prism('rs_base', [(xr - 0.004, br - 0.002), (xr + 0.060, br - 0.003), (xr + 0.058, br + 0.004), (xr - 0.002, br + 0.006)], -0.0090, 0.0090, 'Y', bevel=0.0005))
        sights.append(notch_plate('rs', xr, 0.0030, 0.0160, br + 0.005, ZS, 'V', half=0.0022, depth=0.0024))
        for side in (-1, 1):
            sights.append(W.box(f'aa_arm{side}', (0.004, 0.034, 0.0022), (xr + 0.010, side * 0.026, br + 0.004), bevel=0.0005))
        xf = L - 0.012
        sights.append(prism('fs_base', [(xf - 0.010, br - 0.006), (xf + 0.008, br - 0.006), (xf + 0.006, br - 0.0005), (xf - 0.008, br - 0.0005)], -0.0062, 0.0062, 'Y', bevel=0.0005))
        sights.append(barleycorn('fs', xf, 0.0024, 0.0034, br - 0.001, ZS, tip=0.0003, shoulder=ZS - 0.0026))
        sights.extend(ears('fs_ear', xf, 0.0100, 0.0110, 0.0016, br - 0.001, ZS + 0.0020))
    else:
        ZS = 0.0235
        xr = 0.662
        # Ladder rear sight: the base on the barrel with its curved cheeks, the leaf lying forward, the V notch on
        # the slider at its rear end (battle sight)
        sights.append(prism('rs_base', [(xr - 0.004, br - 0.002), (xr + 0.074, br - 0.0035), (xr + 0.072, br + 0.0035), (xr + 0.010, br + 0.0055), (xr - 0.002, br + 0.0055)], -0.0085, 0.0085, 'Y', bevel=0.0005))
        sights.append(W.box('rs_leaf', (0.070, 0.0140, 0.0022), (xr + 0.036, 0, br + 0.0068), bevel=0.0004))
        sights.append(notch_plate('rs', xr, 0.0032, 0.0150, br + 0.0060, ZS, 'V', half=0.0020, depth=0.0022))
        xf = L - 0.014
        sights.append(prism('fs_base', [(xf - 0.010, br - 0.0065), (xf + 0.008, br - 0.0065), (xf + 0.006, br - 0.001), (xf - 0.008, br - 0.001)], -0.0058, 0.0058, 'Y', bevel=0.0005))
        sights.append(barleycorn('fs', xf, 0.0024, 0.0034, br - 0.0015, ZS, tip=0.0003, shoulder=ZS - 0.0024))
    points = {
        'grip': (0.392, 0, -0.050), 'support': (0.760, 0, -0.020), 'muzzle': (L, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.50, -0.016, 0.012),
    }
    if kind == 'type97':
        # Type 97 telescope: 2.5x, 10 degrees, a short tube on a dovetail base screwed to the left of the receiver,
        # its axis about 32 mm left of and 30 mm above the bore (estimates from photographs)
        ys, zc, r = 0.032, 0.030, 0.0095
        x0, x1 = 0.395, 0.640
        tube = W.lathe('scope', [(x0, 0), (x0, 0.0140), (x0 + 0.036, 0.0140), (x0 + 0.050, r), (x1 - 0.040, r), (x1 - 0.026, 0.0130), (x1, 0.0130), (x1, 0)], segs=32)
        tube.location = (0, ys, zc)
        metal.append(tube)
        metal.append(W.cyl('scope_turret', 0.0068, 0.010, (0.520, ys, zc + r + 0.004), axis='Z', segs=16))
        metal.append(W.box('scope_base', (0.140, 0.008, 0.030), (0.505, 0.019, 0.010), bevel=0.0015))
        for k, x in enumerate((0.462, 0.560)):
            ring = W.lathe(f'scope_ring{k}', [(x - 0.006, r - 0.0002), (x - 0.006, r + 0.0022), (x + 0.006, r + 0.0022), (x + 0.006, r - 0.0002), (x - 0.006, r - 0.0002)], segs=32, closed=False)
            ring.location = (0, ys, zc)
            metal.append(ring)
            metal.append(W.box(f'scope_arm{k}', (0.012, 0.016, 0.016), (x, 0.022, zc - 0.010), bevel=0.0010))
        points.update({'sight_rear': (x0 + 0.004, ys, zc), 'sight_front': (x1 - 0.004, ys, zc)})
    finish('type97_sniper' if kind == 'type97' else kind, wood, metal, ('bolt', bolt, jp_steel()), points, jp_wood(), jp_steel(), baker=P.bake,
           extra=[('sights', sights, jp_sight())])


# ------------------------------------------------------------------------------------------------
# Light Machine Gun Type 96 (1936). 6.5 x 50 mm SR (the reduced-charge round), 1.070 m, barrel 550 mm, 9.0 kg,
# a curved 30-round box magazine on top, about 550 rounds a minute, gas-operated. The finned barrel changes
# quickly by its carrying handle; conical flash hider; folding bipod at the gas block; the butt with its pistol
# grip under the wrist. The sights are offset to the left of the magazine: a drum rear sight on the left of the
# receiver and the front blade on a bracket left of the barrel (offset about 35 mm, estimate). Many had a 2.5x
# telescope; this one has the iron sights. The bayonet lug under the gas cylinder.
# ------------------------------------------------------------------------------------------------
def type96():
    W.reset()
    wood, metal, mag = [], [], []
    wood.append(W.loft('butt', [(0.000, -0.010, -0.118, 0.038), (0.010, -0.009, -0.120, 0.041), (0.090, -0.008, -0.100, 0.040),
                                (0.200, -0.008, -0.060, 0.034), (0.262, -0.008, -0.040, 0.030), (0.300, -0.010, -0.034, 0.030)], ring=24, power=2.8))
    wood.append(W.loft_path('pistol_grip', [(0.268, -0.034, 0.032, 0.028), (0.258, -0.060, 0.036, 0.031), (0.244, -0.092, 0.038, 0.032), (0.236, -0.112, 0.034, 0.029)], ring=20, power=2.6))
    metal.append(W.loft('buttplate', [(-0.004, -0.010, -0.118, 0.038), (0.003, -0.010, -0.119, 0.040)], ring=24, power=2.8))
    # Receiver: the long box with its rear cap, the magazine well on top, the cocking handle on the right
    metal.append(W.box('receiver', (0.250, 0.040, 0.054), (0.425, 0, -0.004), bevel=0.0030))
    metal.append(W.box('rear_cap', (0.030, 0.036, 0.046), (0.300, 0, -0.006), bevel=0.0040))
    metal.append(W.box('mag_well', (0.072, 0.030, 0.014), (0.450, -0.004, 0.028), bevel=0.0015))
    metal.append(W.box('trigger_housing', (0.100, 0.026, 0.020), (0.330, 0, -0.038), bevel=0.0020))
    metal.append(W.torus_arc('trigger_guard', 0.022, 0.0028, math.radians(190), math.radians(350), (0.300, 0, -0.050), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.005, 0.020), (0.298, 0, -0.058), bevel=0.0010, rot=(0, math.radians(-12), 0)))
    # Barrel: the finned cooling sleeve, the plain barrel, the gas cylinder below with the regulator, the flash hider
    metal.append(W.lathe('barrel', [(0.548, 0), (0.548, 0.0140), (0.900, 0.0115), (0.985, 0.0105), (0.985, 0)], segs=32))
    for k in range(22):
        x = 0.560 + k * 0.0115
        metal.append(W.lathe(f'fin{k}', [(x, 0.0100), (x, 0.0215), (x + 0.0045, 0.0215), (x + 0.0045, 0.0100)], segs=28, closed=False))
    metal.append(W.cyl('fin_core', 0.0170, 0.255, (0.687, 0, 0), segs=28))
    metal.append(W.lathe('flash_hider', [(0.975, 0.0110), (0.975, 0.0150), (1.070, 0.0255), (1.070, 0.0225), (0.985, 0.0105)], segs=32, closed=False))
    metal.append(W.cyl('gas_cyl', 0.0095, 0.300, (0.790, 0, -0.030), segs=18))
    metal.append(W.box('gas_block', (0.040, 0.024, 0.050), (0.910, 0, -0.016), bevel=0.0025))
    metal.append(W.box('bayonet_lug', (0.032, 0.010, 0.010), (0.935, 0, -0.045), bevel=0.0012))
    # Carrying handle over the barrel (folded down on the right)
    metal.append(W.box('handle_clamp', (0.030, 0.030, 0.012), (0.835, 0, 0.018), bevel=0.0020))
    metal.append(W.rod('handle_arm', (0.835, -0.012, 0.022), (0.835, -0.050, 0.018), 0.0040, segs=10))
    metal.append(W.rod('handle_grip', (0.800, -0.052, 0.018), (0.880, -0.052, 0.018), 0.0090, segs=14))
    # Bipod folded forward under the barrel from the gas block
    for side in (-1, 1):
        metal.append(W.rod(f'bipod{side}', (0.905, side * 0.012, -0.040), (1.050, side * 0.022, -0.052), 0.0048, segs=10))
        metal.append(W.box(f'bipod_foot{side}', (0.020, 0.012, 0.004), (1.056, side * 0.022, -0.054), bevel=0.0010))
    metal.append(W.box('bipod_yoke', (0.030, 0.034, 0.012), (0.902, 0, -0.040), bevel=0.0015))
    # Bolt (the cocking handle on the right)
    bolt = [W.box('cocking_slide', (0.030, 0.006, 0.012), (0.470, -0.022, -0.010), bevel=0.0010),
            W.rod('cocking_stem', (0.470, -0.024, -0.010), (0.470, -0.040, -0.010), 0.0032, segs=10),
            W.cyl('cocking_knob', 0.0068, 0.012, (0.470, -0.045, -0.010), axis='Y', segs=16, bevel=0.0012)]
    # 30-round magazine on top: curved forward, leaning to the right (built from short straight pieces along the
    # curve), the `magazine` node
    for k in range(9):
        t = k / 8
        ang = math.radians(8 + 26 * t)
        x = 0.450 + 0.090 * t * t + 0.010 * t
        z = 0.044 + 0.145 * t - 0.020 * t * t
        mag.append(W.box(f'mag{k}', (0.068 - 0.010 * t, 0.020, 0.022), (x, -0.006 - 0.006 * t, z), bevel=0.0018, rot=(0, -ang, 0)))
    for side in (-1, 1):
        mag.append(W.box(f'mag_rib{side}', (0.044, 0.0012, 0.12), (0.488, side * 0.0108 - 0.008, 0.112), bevel=0.0004, rot=(0, math.radians(-22), 0)))
    mag.append(W.box('mag_top', (0.060, 0.023, 0.006), (0.553, -0.012, 0.183), bevel=0.0015, rot=(0, math.radians(-34), 0)))
    # Sights offset to the left (+Y): drum rear sight with its aperture on the left of the receiver, the front blade
    # on a bracket clamped to the barrel ahead of the fins
    YS, ZS = 0.034, 0.044
    sights = []
    xr = 0.342
    sights.append(W.box('rs_bracket', (0.040, YS - 0.012, 0.012), (xr + 0.012, (YS + 0.020) / 2, 0.022), bevel=0.0012))
    sights.append(W.cyl('rs_drum', 0.0110, 0.010, (xr + 0.018, YS, ZS - 0.016), axis='Y', segs=24, bevel=0.0006))
    sights.append(W.box('rs_post', (0.006, 0.008, ZS - 0.024), (xr + 0.003, YS, (ZS + 0.024) / 2 - 0.004), bevel=0.0008))
    sights.append(notch_plate('rs', xr, 0.0030, 0.0140, ZS - 0.010, ZS, 'V', half=0.0020, depth=0.0022))
    sights[-1].location.y = YS
    xf = 0.950
    sights.append(W.box('fs_bracket', (0.016, YS, 0.010), (xf, YS / 2, 0.012), bevel=0.0012))
    blade = post('fs', xf, 0.0026, 0.0022, 0.016, ZS)
    blade.location.y = YS
    sights.append(blade)
    for e in ears('fs_ear', xf, 0.010, 0.0100, 0.0016, 0.016, ZS + 0.0020):
        e.location.y = YS
        sights.append(e)
    points = {
        'grip': (0.252, 0, -0.072), 'support': (0.600, 0, -0.030), 'muzzle': (1.070, 0, 0),
        'sight_rear': (xr, YS, ZS), 'sight_front': (xf, YS, ZS), 'ejection': (0.430, 0, -0.030), 'mag': (0.500, -0.010, 0.120),
    }
    finish('type96', wood, metal, ('bolt', bolt, jp_steel()), points, jp_wood(), jp_steel(), baker=P.bake,
           extra=[('sights', sights, jp_sight()), ('magazine', mag, jp_steel('mag_steel', wear=1.2))])


# ------------------------------------------------------------------------------------------------
# Pistol Type 14 ("Nambu", 1925). 8 x 22 mm Nambu, 8-round magazine, 229 mm, barrel 121 mm, 0.9 kg. A slim barrel
# on a long receiver, the bolt cocked by the knurled knob at the rear (the moving `bolt` node), the grip raked well
# back with grooved wooden panels, the enlarged "winter" trigger guard of the later pistols, the safety lever on
# the left above the trigger. Fixed V notch at the rear of the receiver, blade front sight.
# ------------------------------------------------------------------------------------------------
def nambu14():
    W.reset()
    metal, grips = [], []
    metal.append(W.box('receiver', (0.100, 0.0210, 0.0250), (0.068, 0, 0.0005), bevel=0.0025))
    metal.append(W.lathe('barrel', [(0.116, 0), (0.116, 0.0105), (0.126, 0.0092), (0.225, 0.0082), (0.229, 0.0078), (0.229, 0)], segs=28))
    metal.append(W.cyl('bore', 0.0042, 0.002, (0.2295, 0, 0), segs=14))
    metal.append(W.box('frame', (0.090, 0.0190, 0.014), (0.070, 0, -0.016), bevel=0.0015))
    path = [(0.044, -0.018), (0.034, -0.048), (0.020, -0.084), (0.008, -0.116), (0.004, -0.126)]
    metal.append(W.loft_path('grip_frame', [(x, z, d, 0.0200) for (x, z), d in zip(path, (0.040, 0.040, 0.039, 0.038, 0.034))], ring=20, power=3.2))
    grips.append(W.loft_path('grip_panels', [(x, z, d, 0.0285) for (x, z), d in zip(path[1:-1], (0.034, 0.034, 0.033))], ring=20, power=3.0))
    for k in range(9):  # grooves across the grip panels
        x, z = path[1][0] + (path[3][0] - path[1][0]) * k / 8, path[1][1] + (path[3][1] - path[1][1]) * k / 8
        for side in (-1, 1):
            metal.append(W.box(f'groove{k}{side}', (0.030, 0.0010, 0.0016), (x + 0.002, side * 0.0143, z), bevel=0.0002, rot=(0, math.radians(-22), 0)))
    metal.append(W.torus_arc('trigger_guard', 0.024, 0.0026, math.radians(190), math.radians(352), (0.078, 0, -0.026), segs=20, tube=8))
    metal.append(W.box('trigger', (0.006, 0.008, 0.014), (0.074, 0, -0.030), bevel=0.0012))
    metal.append(W.box('safety', (0.020, 0.004, 0.006), (0.072, 0.0115, -0.012), bevel=0.0008))
    metal.append(W.box('mag_base', (0.030, 0.020, 0.008), (0.004, 0, -0.128), bevel=0.0018, rot=(0, math.radians(22), 0)))
    metal.append(W.torus_arc('lanyard', 0.006, 0.0012, 0, 2 * math.pi, (0.004, 0, -0.118), rot=(math.radians(90), 0, 0), segs=14, tube=6))
    bolt = [W.lathe('cocking_knob', [(-0.004, 0), (-0.004, 0.0085), (0.000, 0.0105), (0.012, 0.0105), (0.016, 0.0085), (0.018, 0)], segs=28)]
    for k in range(14):
        a = k * math.tau / 14
        bolt.append(W.box(f'kn{k}', (0.012, 0.0022, 0.0016), (0.006, 0.0105 * math.sin(a), 0.0105 * math.cos(a)), bevel=0.0003, rot=(a, 0, 0)))
    ZS = 0.0200
    sights = [notch_plate('rs', 0.024, 0.0050, 0.0110, 0.0125, ZS, 'V', half=0.0016, depth=0.0020)]
    xf = 0.220
    sights.append(prism('fs', [(xf - 0.008, 0.0070), (xf + 0.006, 0.0070), (xf + 0.003, ZS), (xf - 0.002, ZS), (xf - 0.006, 0.0140)], -0.0011, 0.0011, 'Y', bevel=0.0001))
    points = {
        'grip': (0.026, 0, -0.062), 'support': (0.022, 0.012, -0.070), 'muzzle': (0.229, 0, 0.000),
        'sight_rear': (0.024, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.090, -0.011, 0.010),
    }
    finish('nambu14', grips, metal, ('bolt', bolt, jp_steel()), points, jp_wood('grips'), jp_steel(), baker=P.bake,
           extra=[('sights', sights, jp_sight())])


# ------------------------------------------------------------------------------------------------
# Hand Grenade Type 97 (1937). A cast-iron cylinder 50 mm across, segmented by grooves into rows of blocks, about
# 450 g with 65 g of TNT; the brass percussion fuze on top under a cap, with its safety pin and cord. The pin was
# pulled and the cap struck on a hard surface (a helmet, a rock) to light the 4-5 s delay. Painted black.
# ------------------------------------------------------------------------------------------------
def type97_grenade():
    W.reset()
    body, fuze = [], []
    body.append(W.lathe('body', [(0.000, 0), (0.000, 0.0200), (0.003, 0.0235), (0.072, 0.0235), (0.075, 0.0190), (0.077, 0.0150), (0.077, 0)], segs=24))
    for row in range(5):
        x = 0.010 + row * 0.0140
        for col in range(8):
            a = math.radians(col * 45 + (22.5 if row % 2 else 0))
            body.append(W.box(f'seg{row}_{col}', (0.0115, 0.0150, 0.0040), (x, 0.0242 * math.cos(a), 0.0242 * math.sin(a)), bevel=0.0014, rot=(a - math.pi / 2, 0, 0)))
    fuze.append(W.lathe('fuze', [(0.077, 0), (0.077, 0.0110), (0.094, 0.0105), (0.096, 0.0080), (0.096, 0)], segs=20))
    fuze.append(W.lathe('cap', [(0.096, 0), (0.096, 0.0098), (0.106, 0.0098), (0.108, 0.0080), (0.108, 0)], segs=20))
    fuze.append(W.cyl('pin', 0.0011, 0.028, (0.090, 0, 0), axis='Y', segs=8))
    fuze.append(W.torus_arc('pin_ring', 0.008, 0.0010, 0, 2 * math.pi, (0.090, 0.022, 0), segs=16, tube=6))
    fuze.append(W.rod('cord', (0.090, 0.030, 0.0), (0.060, 0.034, -0.010), 0.0012, segs=6))
    groups = [('paint', body, P.army_paint('black', (0.020, 0.020, 0.019), rough=0.75, chip=1.0, dirt=0.25, z_ground=-0.6, z_clean=-0.5)),
              ('metal', fuze, P.brass('fuze_brass', rough=0.5))]
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        P.bake(ob, size=512, name=f'type97_{label}')
        objs.append(ob)
    empties = [W.empty(k, v) for k, v in {'grip': (0.045, 0, 0.020), 'center': (0.050, 0, 0)}.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, 'type97.glb'), objs + empties)
    print('EXPORTED type97', sum(len(o.data.polygons) for o in objs), 'faces')


# ------------------------------------------------------------------------------------------------
# Grenade Discharger Type 89 (1929), the "knee mortar" (it was fired from the ground, never from the knee). 50 mm,
# 610 mm long, 4.7 kg; a rifled barrel 254 mm long on the trigger housing, the threaded range-setting column with
# its knob and scale, the curved base plate. Fired at 45 degrees, the range set by moving the firing pin in the
# barrel; the Type 89 shell (800 g) reached 650 m, the Type 91 hand grenade 190 m. Laid along +X here as held
# for firing: base plate at the origin, muzzle at the far end. No sights: aimed by the line on the barrel.
# ------------------------------------------------------------------------------------------------
def type89():
    W.reset()
    metal, plate = [], []
    plate.append(W.box('base_plate', (0.010, 0.070, 0.120), (0.004, 0, 0), bevel=0.0030))
    plate.append(W.box('plate_curve', (0.014, 0.068, 0.040), (0.012, 0, -0.058), bevel=0.0030, rot=(0, math.radians(-25), 0)))
    plate.append(W.box('plate_curve2', (0.014, 0.068, 0.040), (0.012, 0, 0.058), bevel=0.0030, rot=(0, math.radians(25), 0)))
    plate.append(W.box('plate_rib', (0.020, 0.012, 0.100), (0.014, 0, 0), bevel=0.0020))
    metal.append(W.cyl('column', 0.0120, 0.250, (0.140, 0, 0), segs=20))
    for k in range(24):  # the screw thread of the range column
        metal.append(W.lathe(f'thread{k}', [(0.040 + k * 0.008, 0.0120), (0.040 + k * 0.008, 0.0135), (0.043 + k * 0.008, 0.0135), (0.043 + k * 0.008, 0.0120)], segs=18, closed=False))
    metal.append(W.lathe('range_knob', [(0.236, 0), (0.236, 0.0175), (0.256, 0.0175), (0.256, 0)], segs=24))
    for k in range(12):
        a = k * math.tau / 12
        metal.append(W.box(f'knob_kn{k}', (0.018, 0.0025, 0.0018), (0.246, 0.0175 * math.sin(a), 0.0175 * math.cos(a)), bevel=0.0003, rot=(a, 0, 0)))
    metal.append(W.lathe('housing', [(0.256, 0), (0.256, 0.0250), (0.262, 0.0300), (0.340, 0.0300), (0.348, 0.0320), (0.356, 0.0320), (0.356, 0)], segs=32))
    metal.append(W.box('trigger_lever', (0.050, 0.008, 0.010), (0.300, 0, -0.036), bevel=0.0015))
    metal.append(W.box('scale_plate', (0.090, 0.002, 0.012), (0.300, 0.031, 0.0), bevel=0.0004))
    # Barrel: the rifled tube open at the muzzle (50 mm bore), the sighting line along its top
    metal.append(W.lathe('barrel', [(0.356, 0.0250), (0.356, 0.0300), (0.610, 0.0295), (0.610, 0.0255), (0.356, 0.0250)], segs=36, closed=False))
    metal.append(W.cyl('bore_back', 0.0250, 0.004, (0.360, 0, 0), segs=28))
    metal.append(W.box('sight_line', (0.250, 0.0020, 0.0012), (0.484, 0, 0.0302), bevel=0.0003))
    ZS = 0.0310
    points = {
        'grip': (0.300, 0, -0.040), 'support': (0.470, 0, -0.030), 'muzzle': (0.610, 0, 0),
        'sight_rear': (0.360, 0, ZS), 'sight_front': (0.605, 0, ZS), 'ejection': (0.0, 0, 0),
    }
    steel = jp_steel()
    finish('type89', [], metal, None, points, None, steel, baker=P.bake,
           extra=[('plate', plate, jp_steel('plate_steel', wear=1.3))])


# ------------------------------------------------------------------------------------------------
# US Carbine, Caliber .30, M1 (1942), as carried by Marine officers, NCOs and weapons crews on Betio. 904 mm,
# barrel 458 mm, 2.36 kg empty, 15-round box magazine, the short .30 Carbine round at 600 m/s. Gas-operated
# (short-stroke piston), semi-automatic. The 1943 carbine: the flip "L" rear aperture sight (150 and 300 yards),
# the narrow barrel band without the bayonet lug, the push-button safety, the sling through the stock with the
# oiler. The front sight a blade between protective ears. Sight line 26 mm over the bore (estimate).
# ------------------------------------------------------------------------------------------------
def m1carbine():
    W.reset()
    wood, metal, mag = [], [], []
    stock = [
        (0.000, -0.020, -0.128, 0.038), (0.010, -0.019, -0.129, 0.041), (0.080, -0.016, -0.115, 0.041),
        (0.170, -0.016, -0.088, 0.038), (0.235, -0.017, -0.070, 0.033), (0.262, -0.016, -0.076, 0.030),
        (0.288, -0.013, -0.082, 0.031), (0.310, -0.010, -0.070, 0.034), (0.330, -0.007, -0.050, 0.036),
        (0.470, -0.006, -0.050, 0.036), (0.500, -0.006, -0.040, 0.034), (0.600, -0.004, -0.032, 0.031),
        (0.700, -0.003, -0.028, 0.029), (0.714, -0.003, -0.026, 0.027),
    ]
    s = W.loft('stock', stock, ring=28, power=2.7)
    W.add_mods(s, subsurf=1)
    wood.append(s)
    wood.append(W.loft('handguard', [(0.462, 0.0148, 0.003, 0.025), (0.470, 0.0152, 0.003, 0.027), (0.690, 0.0132, 0.003, 0.025), (0.698, 0.0128, 0.003, 0.024)], ring=20, power=2.2))
    metal.append(W.lathe('barrel', [(0.450, 0), (0.450, 0.0118), (0.480, 0.0112), (0.700, 0.0100), (0.904, 0.0090), (0.904, 0)], segs=32))
    metal.append(W.cyl('bore', 0.0038, 0.002, (0.9045, 0, 0), segs=14))
    metal.append(W.box('receiver', (0.135, 0.027, 0.034), (0.390, 0, 0.000), bevel=0.0025))
    metal.append(W.box('trigger_housing', (0.090, 0.022, 0.016), (0.300, 0, -0.030), bevel=0.0015))
    metal.append(W.torus_arc('trigger_guard', 0.021, 0.0026, math.radians(190), math.radians(350), (0.298, 0, -0.042), segs=18, tube=8))
    metal.append(W.box('trigger', (0.005, 0.004, 0.018), (0.296, 0, -0.050), bevel=0.0010, rot=(0, math.radians(-14), 0)))
    metal.append(W.cyl('safety', 0.0028, 0.030, (0.318, 0, -0.036), axis='Y', segs=10))
    metal.append(W.box('mag_catch', (0.008, 0.030, 0.008), (0.333, 0, -0.036), bevel=0.0010))
    metal.append(W.loft('band', [(0.700, 0.0150, -0.028, 0.030), (0.704, 0.0155, -0.029, 0.031), (0.724, 0.0155, -0.029, 0.031), (0.728, 0.0150, -0.028, 0.030)], ring=24, power=2.4))
    metal.append(sling_swivel('band_swivel', 0.714, -0.032, r=0.008, side=True, y=0.018))
    metal.append(W.loft('buttplate', [(-0.004, -0.019, -0.128, 0.038), (0.003, -0.019, -0.129, 0.0405)], ring=28, power=2.7))
    metal.append(W.box('oiler', (0.006, 0.018, 0.022), (0.150, 0, -0.090), bevel=0.0010))
    # Operating slide along the right side with its handle (the moving `bolt` node)
    bolt = [W.box('op_slide', (0.200, 0.0050, 0.010), (0.520, -0.0145, -0.004), bevel=0.0012),
            W.box('op_handle', (0.016, 0.014, 0.012), (0.440, -0.020, 0.002), bevel=0.0020)]
    # 15-round magazine (the `magazine` node), the ribbed box under the receiver
    mag.append(W.box('mag_body', (0.038, 0.020, 0.090), (0.382, 0, -0.055), bevel=0.0015))
    mag.append(W.box('mag_floor', (0.042, 0.023, 0.005), (0.382, 0, -0.100), bevel=0.0010))
    for side in (-1, 1):
        mag.append(W.box(f'mag_rib{side}', (0.026, 0.0010, 0.070), (0.382, side * 0.0104, -0.058), bevel=0.0003))
    ZS = 0.026
    sights = []
    xr = 0.338
    sights.append(W.box('rs_base', (0.022, 0.018, 0.006), (0.346, 0, 0.0185), bevel=0.0010))
    sights.append(W.box('rs_leaf', (0.0026, 0.012, ZS - 0.0035 - 0.019), (xr, 0, (ZS - 0.0035 + 0.019) / 2), bevel=0.0003))
    sights.append(aperture('rs_aperture', xr, ZS, 0.0010, 0.0042, 0.0026))
    xf = 0.893
    sights.append(prism('fs_base', [(xf - 0.010, 0.0080), (xf + 0.008, 0.0080), (xf + 0.006, 0.0140), (xf - 0.008, 0.0140)], -0.0060, 0.0060, 'Y', bevel=0.0005))
    sights.append(post('fs_post', xf, 0.0026, 0.0020, 0.0135, ZS))
    sights.extend(ears('fs_ear', xf, 0.0100, 0.0090, 0.0016, 0.0130, ZS + 0.0022))
    steel = parkerized('steel')
    points = {
        'grip': (0.286, 0, -0.060), 'support': (0.580, 0, -0.024), 'muzzle': (0.904, 0, 0),
        'sight_rear': (xr, 0, ZS), 'sight_front': (xf, 0, ZS), 'ejection': (0.395, -0.014, 0.012), 'mag': (0.382, 0, -0.050),
    }
    finish('m1carbine', wood, metal, ('bolt', bolt, steel), points, walnut(), steel, baker=P.bake,
           extra=[('sights', sights, sight_mat()), ('magazine', mag, parkerized('mag_steel', wear=1.1))])


# ------------------------------------------------------------------------------------------------
# Type 99 magnetic armour-piercing mine ("hakobakurai", 1939): a disc about 120 mm across and 40 mm thick, the
# explosive blocks sewn in a khaki canvas cover, four horseshoe magnets round the rim and the fuze well in the middle
# of one face. Laid with its axis along +X (the face with the fuze at +X), centred on the origin.
# ------------------------------------------------------------------------------------------------
def type99_mine():
    W.reset()
    cloth, metal = [], []
    cloth.append(W.lathe('pad', [(-0.020, 0), (-0.020, 0.052), (-0.016, 0.058), (0.016, 0.058), (0.020, 0.052), (0.020, 0)], segs=28))
    for k in range(6):  # the stitched seams between the blocks
        a = k * math.pi / 3
        cloth.append(W.box(f'seam{k}', (0.004, 0.003, 0.100), (0.021, 0.0, 0.0), bevel=0.001, rot=(a, 0, 0)))
    for k in range(4):  # horseshoe magnets on the rim
        a = math.radians(45 + k * 90)
        y, z = 0.060 * math.cos(a), 0.060 * math.sin(a)
        metal.append(W.box(f'magnet{k}', (0.030, 0.014, 0.022), (0, y, z), bevel=0.003, rot=(a, 0, 0)))
    metal.append(W.lathe('fuze', [(0.020, 0), (0.020, 0.010), (0.032, 0.0095), (0.034, 0.007), (0.034, 0)], segs=18))
    metal.append(W.cyl('fuze_cap', 0.0065, 0.006, (0.037, 0, 0), segs=14))
    groups = [('cloth', cloth, P.army_paint('khaki_canvas', (0.30, 0.26, 0.15), rough=0.95, chip=0.0, dirt=0.4, z_ground=-0.6, z_clean=-0.5)),
              ('metal', metal, P.army_paint('magnet', (0.05, 0.05, 0.05), rough=0.6, chip=0.6, dirt=0.2, z_ground=-0.6, z_clean=-0.5))]
    objs = []
    for label, parts, mat in groups:
        ob = W.join(label, parts)
        W.shade_smooth(ob, 40)
        W.assign(ob, mat)
        W.unwrap(ob)
        P.bake(ob, size=512, name=f'type99_mine_{label}')
        objs.append(ob)
    empties = [W.empty(k, v) for k, v in {'grip': (0.0, 0, 0.0), 'center': (0.0, 0, 0)}.items()]
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, 'type99_mine.glb'), objs + empties)
    print('EXPORTED type99_mine', sum(len(o.data.polygons) for o in objs), 'faces')


BUILD = {
    'type99': lambda: arisaka('type99'), 'type38': lambda: arisaka('type38'), 'type97_sniper': lambda: arisaka('type97'),
    'type96': type96, 'nambu14': nambu14, 'type97_grenade': type97_grenade, 'type89': type89, 'm1carbine': m1carbine, 'type99_mine': type99_mine,
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        BUILD[k]()
