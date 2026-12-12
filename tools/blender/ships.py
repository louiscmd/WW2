"""The ships off Omaha Beach, 6 June 1944, seen from the beach 1-3 km out in the haze: the attack transport that
lowered the LCVPs, the battleship that shelled the bluffs, the destroyer that closed the beach.

Run headless:
    blender -b --factory-startup --python tools/blender/ships.py

Ships (simplified, for distance; plain materials, no texture bake):
  apa         attack transport of the Arthur Middleton / Bayfield type (C3 hull, e.g. USS Samuel Chase APA-26, USS
              Henrico APA-45): 149 m, beam 21 m. Six LCVPs on davits along each side, kingposts and cargo booms
              fore and aft, the bridge and the funnel amidships, 5"/38 aft and 3"/50 guns. Measure 22: navy blue hull,
              haze grey above the main deck.
  battleship  USS Texas (BB-35) / USS Arkansas (BB-33) type: 174 m, beam 32 m, five twin 14" turrets (Texas), tripod
              masts, one funnel. Measure 22.
  destroyer   Gleaves-class destroyer (USS McCook, Carmick, Doyle, Thompson, Harding... closed the beach that
              morning): 106 m, beam 11 m, two funnels, four 5"/38 mounts. Measure 22.

Modelling frame: bow toward +Y, right +X, up +Z, origin on the waterline at mid-length. The glTF export turns that into
the game frame (bow toward -Z, up +Y).

Exported nodes:
  ship_*            static meshes per material
  ship_lod1         decimated copy (one mesh) for distance
  DAVIT_L1..6, DAVIT_R1..6   (apa) where an LCVP hangs (keel, mid-length of the boat), its HANG_L1.. mesh beside
  HANG_L1..         (apa) the LCVPs hanging in the davits (hidden by the game while that boat is lowered or away)
  GUN_1..n          (warships) muzzle of each turret's guns, for the flashes
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'boats')

NAVY = (0.028, 0.034, 0.050)    # Measure 22: navy blue 5-N (linear)
HAZE = (0.20, 0.215, 0.235)     # haze grey 5-H
DECK = (0.06, 0.065, 0.075)     # deck blue 20-B
DARK = (0.012, 0.012, 0.013)
OLIVE = (0.05, 0.06, 0.045)     # the LCVPs

parts = {}


def put(group, ob):
    parts.setdefault(group, []).append(ob)
    return ob


def B(group, name, along, width, height, y, x=0.0, z0=0.0, rot=(0, 0, 0)):
    """A box `along` long (Y), `width` wide (X), `height` high from z0."""
    return put(group, W.box(name, (width, along, height), (x, y, z0 + height / 2), bevel=0, rot=rot))


def C(group, name, r, length, loc, axis='Z', segs=10):
    return put(group, W.cyl(name, r, length, loc, axis=axis, segs=segs))


def R(group, name, p0, p1, r, segs=6):
    return put(group, W.rod(name, p0, p1, r, segs=segs))


def hull(name, L, beam, free_mid, free_bow, free_stern, bow_len, stern_w, depth=4.0, group='hull'):
    """Hull above and a little below the waterline: lofted along X then turned so the bow faces +Y."""
    secs = []
    n = 14
    for i in range(n + 1):
        t = i / n
        x = -L / 2 + L * t
        # sheer: higher at the bow, a little at the stern
        top = free_mid + (free_bow - free_mid) * max(0.0, (t - 0.6) / 0.4) ** 2 + (free_stern - free_mid) * max(0.0, (0.25 - t) / 0.25) ** 2
        # beam: fine at the bow, a cruiser stern
        if x > L / 2 - bow_len:
            k = (x - (L / 2 - bow_len)) / bow_len
            w = beam * max(0.04, 1 - k ** 1.6)
        elif t < 0.12:
            k = (0.12 - t) / 0.12
            w = beam - (beam - stern_w) * k ** 1.5
        else:
            w = beam
        bot = -depth * (1 - 0.6 * max(0.0, (t - 0.9) / 0.1))
        secs.append((x, top, bot, w))
    ob = W.loft(name, secs, ring=16, power=5.0)
    ob.rotation_euler = (0, 0, math.pi / 2)
    return put(group, ob)


def lcvp_hanging(name, x, y, z):
    """A simple LCVP for the davits: hull, ramp, coxswain's box (keel at z)."""
    objs = [
        W.box(name + '_h', (3.2, 10.0, 1.3), (x, y - 0.3, z + 0.75), bevel=0),
        W.box(name + '_r', (3.0, 0.15, 2.0), (x, y + 4.9, z + 1.0), bevel=0),
        W.box(name + '_s', (3.0, 3.0, 0.6), (x, y - 3.6, z + 1.5), bevel=0),
    ]
    ob = W.join(name, objs)
    return ob


def davit(x, y, z_deck, side):
    """A gravity davit: two arms leaning out over the side and the falls."""
    for dy in (-4.2, 4.2):
        R('haze', 'davit', (x * 0.86, y + dy, z_deck), (x + side * 0.5, y + dy, z_deck + 4.2), 0.16)
        R('dark', 'fall', (x + side * 0.5, y + dy, z_deck + 4.1), (x + side * 0.3, y + dy, z_deck + 2.2), 0.03, segs=4)


def kingpost(y, z_deck, h, boom_to):
    for sx in (-3.2, 3.2):
        C('haze', 'kingpost', 0.35, h, (sx, y, z_deck + h / 2), segs=8)
    B('haze', 'crosstree', 0.8, 7.0, 0.6, y, z0=z_deck + h - 1.2)
    for sx in (-3.2, 3.2):
        R('haze', 'boom', (sx, y, z_deck + 2.5), (sx * 0.6, boom_to, z_deck + h * 0.75), 0.18)


def build_apa():
    L, BM = 149.0, 21.2
    hull('ship_hull', L, BM, 8.5, 12.0, 9.5, 34, 12)
    deck = 8.5
    B('deck', 'deck', L * 0.78, BM - 1.0, 0.3, -2, z0=deck - 0.2)
    # the bridge house amidships: three decks and the wheelhouse, bridge wings
    B('haze', 'house1', 34, 17, 3.0, 4, z0=deck)
    B('haze', 'house2', 26, 15, 3.0, 6, z0=deck + 3)
    B('haze', 'house3', 12, 12, 2.8, 12, z0=deck + 6)
    B('haze', 'wheel', 6, 10, 2.6, 15, z0=deck + 8.8)
    B('haze', 'wings', 2.2, 19, 0.4, 16.5, z0=deck + 8.6)
    # the funnel (raked), the mast on the bridge
    put('haze', W.box('funnel', (5.0, 7.5, 9.5), (0, -3, deck + 6 + 4.5), bevel=0, rot=(math.radians(-8), 0, 0)))
    B('dark', 'funnel_cap', 7.0, 5.0, 0.6, -3.7, z0=deck + 15.2)
    C('haze', 'mast', 0.35, 14, (0, 13, deck + 11.4 + 7), segs=6)
    # kingposts and cargo booms at the holds
    kingpost(48, deck, 13, 58)
    kingpost(30, deck, 14, 22)
    kingpost(-30, deck, 14, -22)
    kingpost(-52, deck, 12, -60)
    B('haze', 'hatch1', 9, 8, 0.9, 40, z0=deck)
    B('haze', 'hatch2', 9, 8, 0.9, -40, z0=deck)
    # guns: 5"/38 on the stern, 3"/50 on the bow
    C('haze', 'gun_aft_tub', 2.2, 1.4, (0, -66, deck + 1.6), segs=12)
    B('haze', 'gun_aft', 3.5, 3.0, 2.0, -66, z0=deck + 2.2)
    R('dark', 'gun_aft_barrel', (0, -67, deck + 3.0), (0, -72.5, deck + 3.4), 0.08)
    C('haze', 'gun_fwd_tub', 1.8, 1.2, (0, 66, deck + 4.6), segs=12)
    R('dark', 'gun_fwd_barrel', (0, 66, deck + 5.6), (0, 70.5, deck + 6.0), 0.06)
    # life rafts on the house
    for y in (-8, 0, 8):
        for sx in (-8.7, 8.7):
            B('olive', 'raft', 3.5, 0.6, 1.2, y + 6, x=sx, z0=deck + 3.4)
    # davits and the LCVPs in them: six a side between the holds
    hang = []
    empties = []
    ys = [-26, -17, -8, 1, 10, 19]
    z_boat = deck + 1.2
    for side, tag in ((-1, 'L'), (1, 'R')):
        xb = side * (BM / 2 + 2.0)
        for i, y in enumerate(ys):
            davit(side * BM / 2, y, deck, side)
            hb = lcvp_hanging(f'HANG_{tag}{i + 1}', xb, y, z_boat)
            hang.append(hb)
            empties.append(W.empty(f'DAVIT_{tag}{i + 1}', (xb, y, z_boat)))
    return hang, empties


def turret(name, y, z, r, barrels, gun_len, facing=1, idx=0):
    C('haze', name + '_base', r * 0.95, 1.2, (0, y, z + 0.6), segs=14)
    B('haze', name, r * 1.7, r * 1.9, 2.4, y, z0=z + 1.0)
    out = []
    for k in range(barrels):
        sx = (k - (barrels - 1) / 2) * 1.1
        p0 = (sx, y + facing * r * 0.8, z + 2.0)
        p1 = (sx, y + facing * (r * 0.8 + gun_len), z + 2.3)
        R('dark', name + '_gun', p0, p1, 0.22, segs=6)
        out.append(p1)
    mx = sum(p[0] for p in out) / len(out)
    return W.empty(f'GUN_{idx}', (mx, out[0][1], out[0][2]))


def build_battleship():
    L, BM = 174.0, 32.0
    hull('ship_hull', L, BM, 7.5, 10.5, 7.0, 40, 14)
    deck = 7.4
    B('deck', 'deck', L * 0.84, BM - 2, 0.3, 0, z0=deck - 0.2)
    g = []
    # turrets 1-2 forward (2 superfiring), 3 amidships, 4-5 aft (4 superfiring); twin 14"
    g.append(turret('t1', 56, deck, 5.2, 2, 16, 1, 1))
    B('haze', 'barbette2', 9, 9, 2.6, 44, z0=deck)
    g.append(turret('t2', 44, deck + 2.6, 5.2, 2, 16, 1, 2))
    g.append(turret('t3', -12, deck, 5.2, 2, 16, 1, 3))
    B('haze', 'barbette4', 9, 9, 2.6, -46, z0=deck)
    g.append(turret('t4', -46, deck + 2.6, 5.2, 2, 16, -1, 4))
    g.append(turret('t5', -60, deck, 5.2, 2, 16, -1, 5))
    # superstructure, the funnel, the tripod masts with their tops
    B('haze', 'casemate', 60, 26, 3.0, 12, z0=deck)
    B('haze', 'bridge1', 14, 14, 6, 30, z0=deck + 3)
    B('haze', 'bridge2', 7, 10, 3, 31, z0=deck + 9)
    put('haze', W.box('funnel', (6.5, 8.5, 12), (0, 8, deck + 3 + 6), bevel=0))
    B('dark', 'funnel_cap', 8.5, 6.5, 0.5, 8, z0=deck + 15)
    for y, h in ((26, 34), (-24, 28)):
        for sx, sy in ((0, 3.5), (-3.0, -2.5), (3.0, -2.5)):
            R('haze', 'tripod', (sx, y + sy, deck + 3), (0, y, deck + h), 0.45, segs=6)
        C('haze', 'top', 2.8, 3.0, (0, y, deck + h + 1.2), segs=10)
    # secondary 5" casemates along the sides (a few) and AA tubs
    for y in (22, 10, -2):
        for sx in (-13.5, 13.5):
            C('haze', 'aa_tub', 1.4, 1.0, (sx, y, deck + 3.5), segs=8)
    return g


def build_destroyer():
    L, BM = 106.0, 11.0
    hull('ship_hull', L, BM, 4.8, 7.4, 4.0, 28, 8, depth=3.2)
    deck = 4.8
    B('deck', 'deck', L * 0.8, BM - 0.8, 0.25, -6, z0=deck - 0.15)
    # the forecastle deck break, the bridge, two funnels, the torpedo tubes
    B('haze', 'bridge1', 12, 8.5, 3.0, 22, z0=deck + 0.8)
    B('haze', 'bridge2', 6, 7.0, 2.6, 24, z0=deck + 3.8)
    C('haze', 'mast', 0.25, 12, (0, 19, deck + 6.4 + 6), segs=6)
    for y in (6, -6):
        put('haze', W.box('funnel', (3.0, 4.2, 7.5), (0, y, deck + 3.7), bevel=0, rot=(math.radians(-6), 0, 0)))
    B('haze', 'tubes', 6, 2.2, 1.1, -14, z0=deck)
    g = []
    # four single 5"/38 mounts: two forward, two aft
    for i, (y, z, f) in enumerate(((38, deck + 0.8, 1), (30, deck + 2.4, 1), (-30, deck + 1.4, -1), (-40, deck, -1))):
        C('haze', f'mount{i}', 1.6, 0.6, (0, y, z + 0.3), segs=10)
        B('haze', f'shield{i}', 3.6, 3.0, 2.3, y, z0=z + 0.6)
        p1 = (0, y + f * 6.8, z + 1.8)
        R('dark', f'gun{i}', (0, y + f * 1.6, z + 1.6), p1, 0.09, segs=6)
        g.append(W.empty(f'GUN_{i + 1}', p1))
    return g


def finish(name, extra=()):
    mats = {
        'hull': W.plain_material(name + '_navy', NAVY, rough=0.75),
        'haze': W.plain_material(name + '_haze', HAZE, rough=0.7),
        'deck': W.plain_material(name + '_deck', DECK, rough=0.85),
        'dark': W.plain_material(name + '_dark', DARK, rough=0.6, metal=0.3),
        'olive': W.plain_material(name + '_olive', OLIVE, rough=0.85),
    }
    out = []
    for g, lst in parts.items():
        ob = W.join(f'ship_{g}', lst)
        W.assign(ob, mats[g])
        W.shade_smooth(ob, 30)
        out.append(ob)
    # LOD1: one decimated mesh (materials kept as slots)
    copies = []
    for o in out:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    lod = W.join('ship_lod1', copies)
    W.decimate(lod, 0.3)
    hang = [o for o in extra if o.type == 'MESH']
    for h in hang:
        W.assign(h, mats['olive'])
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in out + hang)
    tl = sum(len(p.vertices) - 2 for p in lod.data.polygons)
    path = os.path.join(OUT, f'{name}.glb')
    W.export_glb(path, out + [lod] + list(extra))
    print(f'{name} exported to {path}: {tris} triangles, LOD1 {tl}')


def main():
    os.makedirs(OUT, exist_ok=True)
    W.reset()
    parts.clear()
    hang, empties = build_apa()
    finish('apa', hang + empties)
    W.reset()
    parts.clear()
    g = build_battleship()
    finish('battleship', g)
    W.reset()
    parts.clear()
    g = build_destroyer()
    finish('destroyer', g)


main()
