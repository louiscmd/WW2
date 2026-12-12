"""Emplaced weapons of the Pacific: the Japanese Type 92 heavy machine gun ("Juki", the Woodpecker) on its tripod,
exported to public/models/emplaced/<id>.glb with the same node contract as tools/blender/emplaced.py (its Rig does
the baking, the LODs and the pivot hierarchy) and added to public/models/emplaced/index.json.

Run:  blender -b --factory-startup --python tools/blender/emplaced_pacific.py -- [ids...]
Ids:  type92_hmg

Type 92 (1932): the Hotchkiss-pattern gas-operated heavy machine gun of the Imperial Army and the Special Naval
Landing Forces, 7.7x58 mm (Type 92 semi-rimmed, later the Type 99 rimless round), about 450 rounds a minute (its slow
knock gave it the nickname), fed from the left by 30-round metal strips, air-cooled by the deep fins on the rear half
of the barrel, a conical flash hider at the muzzle, spade grips with a thumb trigger at the back, a leaf sight on the
receiver (a telescope could be mounted on the left). The tripod: three legs, the front one forward under the barrel,
each with a socket for the carrying poles so the crew could lift it like a stretcher. Gun 27.6 kg, tripod 27.7 kg.
The gunner sat behind the grips, the loader knelt on the left with the strips. The guns of Betio's sea wall.
"""
import json
import math
import os
import sys

sys.path.append(os.path.dirname(__file__))
import bpy  # noqa: E402,F401
from mathutils import Vector  # noqa: E402
import wlib as W  # noqa: E402
import pbr as P  # noqa: E402
import emplaced as E  # noqa: E402

IDS = ['type92_hmg']
# Japanese Army khaki-olive paint of the 1930s (linear RGB), and the blued steel of the gun
OLIVE_JP = (0.070, 0.062, 0.030)

BORE = 0.55  # bore axis above the ground, metres


def type92_hmg():
    W.reset()
    rig = E.Rig('type92_hmg', (0, 0, 0), (0, 0, BORE - 0.085))
    gun, fins, grips, cradle, trav, stand, poles, strip_m, rounds_c, rounds_b, box = [], [], [], [], [], [], [], [], [], [], []
    z = BORE
    # --- the gun (build frame: bore +X, left +Y, up +Z) ---
    # receiver: a long flat-sided box, the feed slot on the left, the gas cylinder below the barrel
    gun.append(W.box('receiver', (0.33, 0.085, 0.105), (-0.105, 0, z - 0.005), bevel=0.006))
    gun.append(W.box('receiver_top', (0.24, 0.060, 0.020), (-0.090, 0, z + 0.055), bevel=0.004))
    gun.append(W.box('back_plate', (0.020, 0.10, 0.12), (-0.278, 0, z - 0.005), bevel=0.004))
    gun.append(W.box('feed_guide', (0.070, 0.050, 0.030), (-0.070, 0.066, z + 0.010), bevel=0.003))
    gun.append(W.box('feed_exit', (0.060, 0.040, 0.026), (-0.070, -0.060, z + 0.010), bevel=0.003))
    gun.append(W.box('cocking_handle', (0.030, 0.035, 0.016), (-0.170, -0.060, z - 0.020), bevel=0.003))
    # barrel: the finned rear half (cooling), the plain front half, the conical flash hider
    gun.append(W.cyl('barrel_core', 0.022, 0.40, (0.265, 0, z), axis='X', segs=16))
    for i in range(22):
        x = 0.080 + i * 0.0155
        fins.append(W.cyl(f'fin{i}', 0.046, 0.0045, (x, 0, z), axis='X', segs=20))
    gun.append(W.cyl('fin_collar_r', 0.040, 0.016, (0.072, 0, z), axis='X', segs=18, bevel=0.002))
    gun.append(W.cyl('fin_collar_f', 0.034, 0.014, (0.425, 0, z), axis='X', segs=18, bevel=0.002))
    gun.append(W.lathe('barrel_fore', [(0.43, 0), (0.43, 0.0145), (0.735, 0.0135), (0.735, 0)], segs=14))
    gun.append(W.lathe('flash_hider', [(0.725, 0), (0.725, 0.017), (0.745, 0.017), (0.86, 0.034), (0.865, 0.034), (0.865, 0.030),
                                       (0.75, 0.012)], segs=18, closed=False))
    for o in gun[-2:]:
        o.location = (0, 0, z)
    # gas cylinder and its regulator under the barrel
    gun.append(W.cyl('gas_cyl', 0.012, 0.46, (0.21, 0, z - 0.058), axis='X', segs=12))
    gun.append(W.box('gas_block', (0.040, 0.030, 0.050), (0.445, 0, z - 0.032), bevel=0.004))
    gun.append(W.box('gas_reg', (0.026, 0.040, 0.024), (0.46, 0, z - 0.062), bevel=0.003))
    # sights: the leaf rear sight on the receiver, the front blade on the fin collar
    gun.append(W.box('rear_sight_base', (0.050, 0.030, 0.012), (-0.150, 0, z + 0.071), bevel=0.002))
    gun.append(W.box('rear_sight_leaf', (0.006, 0.024, 0.040), (-0.150, 0, z + 0.095), bevel=0.001))
    gun.append(W.box('front_sight_post', (0.016, 0.008, 0.050), (0.425, 0, z + 0.058), bevel=0.001))
    gun.append(W.box('front_sight_guard', (0.014, 0.034, 0.008), (0.425, 0, z + 0.080), bevel=0.001))
    # spade grips and the thumb trigger at the back plate
    for s in (-1, 1):
        grips.append(W.cyl(f'grip{s}', 0.016, 0.105, (-0.330, s * 0.068, z - 0.012), axis='Z', segs=14, bevel=0.002))
        gun.append(W.rod(f'grip_arm{s}', (-0.285, s * 0.040, z - 0.050), (-0.330, s * 0.068, z - 0.050), 0.008, segs=8))
        gun.append(W.rod(f'grip_arm_t{s}', (-0.285, s * 0.040, z + 0.030), (-0.330, s * 0.068, z + 0.030), 0.008, segs=8))
    gun.append(W.box('trigger', (0.020, 0.040, 0.012), (-0.300, 0, z - 0.010), bevel=0.002))
    # cradle: trunnion block under the receiver, elevating screw to the traversing head
    cradle.append(W.box('trunnion_block', (0.10, 0.075, 0.040), (0.0, 0, z - 0.080), bevel=0.004))
    cradle.append(W.cyl('trunnion_pin', 0.011, 0.10, (0.0, 0, z - 0.085), axis='Y', segs=12))
    cradle.append(W.box('rear_lug', (0.035, 0.035, 0.030), (-0.210, 0, z - 0.072), bevel=0.003))
    cradle.append(W.cyl('elev_screw', 0.010, 0.13, (-0.210, 0, z - 0.140), axis='Z', segs=12))
    # --- the traversing head ---
    trav.append(W.cyl('head', 0.042, 0.070, (0, 0, z - 0.140), axis='Z', segs=18, bevel=0.003))
    for s in (-1, 1):
        trav.append(W.box(f'yoke{s}', (0.050, 0.010, 0.070), (0.0, s * 0.048, z - 0.100), bevel=0.002))
    trav.append(W.rod('te_arm', (0, 0, z - 0.165), (-0.21, 0, z - 0.205), 0.010, segs=10))
    trav.append(W.box('te_nut', (0.040, 0.040, 0.045), (-0.210, 0, z - 0.205), bevel=0.003))
    trav += E.handwheel('elev_wheel', (-0.210, -0.050, z - 0.205), 0.034, spokes=3, r=0.004)
    # --- the tripod (fixed): a cast head, three legs with feet, the carrying-pole sockets ---
    head_z = z - 0.19
    stand.append(W.cyl('tripod_head', 0.055, 0.060, (0, 0, head_z - 0.015), axis='Z', segs=18, bevel=0.004))
    stand.append(W.box('trav_arc', (0.06, 0.24, 0.016), (-0.07, 0, head_z + 0.012), bevel=0.003))
    legs = [((0.05, 0, head_z - 0.03), (0.66, 0, 0.012)), ((-0.04, 0.04, head_z - 0.03), (-0.46, 0.50, 0.012)),
            ((-0.04, -0.04, head_z - 0.03), (-0.46, -0.50, 0.012))]
    for i, (a, b) in enumerate(legs):
        a, b = Vector(a), Vector(b)
        stand.append(W.rod(f'leg{i}', a, b, 0.016, segs=12))
        stand.append(W.rod(f'leg_brace{i}', a.lerp(b, 0.15), a.lerp(b, 0.42), 0.020, segs=12))
        stand += E.foot(f'foot{i}', tuple(b), size=(0.08, 0.06, 0.010))
        # socket ring for the carrying pole near the top of the leg
        sp = a.lerp(b, 0.30)
        stand.append(W.cyl(f'pole_socket{i}', 0.024, 0.050, tuple(sp), axis='Z', segs=14, bevel=0.002))
    # one carrying pole lying along the rear legs (the other was stowed): wood
    poles.append(W.rod('carry_pole', (-0.55, 0.62, 0.02), (0.45, 0.48, 0.02), 0.016, segs=10))
    # --- ammunition: a 30-round strip in the feed, the next strips in the open wooden box on the left ---
    def strip(prefix, x0, y, zz, n, axis_y=True, step=0.0135):
        for i in range(n):
            x = x0 - i * step
            rounds_c.append(W.cyl(f'{prefix}_c{i}', 0.0062, 0.058, (x, y, zz), axis='Y' if axis_y else 'X', segs=8))
            off = (0, -0.044, 0) if axis_y else (0.044, 0, 0)
            rounds_b.append(W.lathe(f'{prefix}_b{i}', [(0, 0.0040), (0.022, 0.0035), (0.030, 0)], segs=8, axis='Y' if axis_y else 'X'))
            rounds_b[-1].location = (x + off[0], y + off[1] - (0.004 if axis_y else 0), zz + off[2])
            if axis_y:
                rounds_b[-1].rotation_euler = (0, 0, math.pi)
        strip_m.append(W.box(f'{prefix}_strip', (n * step, 0.024, 0.003), (x0 - (n - 1) * step / 2, y, zz - 0.0075), bevel=0.0006))
    # the strip in the gun, half fed in from the left: the rounds lie along the bore, the strip runs across it
    for i in range(14):
        y = 0.095 + i * 0.0135
        rounds_c.append(W.cyl(f'feed_c{i}', 0.0062, 0.058, (-0.085, y, z + 0.012), axis='X', segs=8))
        rounds_b.append(W.lathe(f'feed_b{i}', [(0, 0.0040), (0.022, 0.0035), (0.030, 0)], segs=8, axis='X'))
        rounds_b[-1].location = (-0.056, y, z + 0.012)
    strip_m.append(W.box('feed_strip', (0.024, 14 * 0.0135, 0.003), (-0.085, 0.095 + 6.5 * 0.0135, z + 0.0045), bevel=0.0006))
    # the ammunition box on the ground left of the gun, lid open, strips standing in it
    bx, by = -0.25, 0.62
    box.append(W.box('box_floor', (0.36, 0.20, 0.012), (bx, by, 0.006), bevel=0.002))
    for s in (-1, 1):
        box.append(W.box(f'box_side{s}', (0.36, 0.012, 0.15), (bx, by + s * 0.094, 0.075), bevel=0.002))
        box.append(W.box(f'box_end{s}', (0.012, 0.20, 0.15), (bx + s * 0.174, by, 0.075), bevel=0.002))
    box.append(W.box('box_lid', (0.36, 0.20, 0.012), (bx, by + 0.19, 0.14), bevel=0.002, rot=(math.radians(-70), 0, 0)))
    for k in range(5):
        strip(f'bs{k}', bx + 0.09, by - 0.07 + k * 0.035, 0.12, 14, axis_y=True)
    rig.mat('steel', P.blued_steel('t92_steel', blue=(0.040, 0.040, 0.040), wear=1.0, rough=0.6), 1024)
    rig.mat('fins', P.blued_steel('t92_fins', blue=(0.030, 0.028, 0.026), wear=0.7, rough=0.7), 512)
    rig.mat('wood', P.gun_wood('t92_wood', light=(0.26, 0.15, 0.07), dark=(0.10, 0.05, 0.02)), 256)
    rig.mat('paint', P.army_paint('t92_paint', OLIVE_JP, dirt=0.7), 1024)
    rig.mat('brass', P.brass('t92_brass'), 256)
    rig.mat('strip', P.blued_steel('t92_strip', blue=(0.08, 0.08, 0.07), wear=0.5, rough=0.6), 128)
    rig.add('elevate', 'steel', gun)
    rig.add('elevate', 'fins', fins)
    rig.add('elevate', 'wood', grips)
    rig.add('elevate', 'paint', cradle)
    rig.add('traverse', 'paint', trav)
    rig.add('base', 'paint', stand)
    rig.add('base', 'wood', poles + box)
    rig.add('base', 'brass', rounds_c + rounds_b)
    rig.add('base', 'strip', strip_m)
    rig.point('MUZZLE', 'elevate', (0.865, 0, z))
    rig.point('SIGHT_EYE', 'elevate', (-0.42, 0, z + 0.105))
    rig.point('SIGHT_FRONT', 'elevate', (0.425, 0, z + 0.083))
    rig.point('FEED', 'elevate', (-0.085, 0.08, z + 0.012))
    rig.point('GRIP_R', 'elevate', (-0.330, -0.068, z - 0.012))
    rig.point('GRIP_L', 'elevate', (-0.330, 0.068, z - 0.012))
    rig.point('GUNNER', 'traverse', (-0.95, 0, 0.0), pose='sit', role='gunner')
    rig.point('CREW_1', 'traverse', (-0.20, 0.72, 0.0), pose='kneel', role='loader')
    rig.extras = {'traverseMin': -35.0, 'traverseMax': 35.0, 'elevMin': -15.0, 'elevMax': 15.0, 'name': 'Type 92 heavy machine gun'}
    rig.build()


BUILD = {'type92_hmg': type92_hmg}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or IDS):
        BUILD[k]()
    idx = os.path.join(E.OUT, 'index.json')
    with open(idx) as f:
        ids = json.load(f).get('ids', [])
    for i in IDS:
        if i not in ids and os.path.exists(os.path.join(E.OUT, f'{i}.glb')):
            ids.append(i)
    with open(idx, 'w') as f:
        json.dump({'ids': ids}, f)
