"""Wheeled vehicles of 1939 for the game, built in Blender from approximate real dimensions.

Run headless:
    Blender -b --factory-startup --python tools/blender/vehicles.py -- [ids...]

Modelling frame: +X forward (front of the vehicle), +Y left, +Z up, ground at Z = 0. At export every
part is turned 90 degrees about Z so that the glTF has the front toward -Z and the right side toward +X,
the game's vehicle frame. Exported objects:
  paint, dark, canvas, wood  - baked PBR groups (painted body, black chassis, tilt, lorry bed)
  trim                       - plain materials: tyres-free rubber parts, glass, chrome, leather
  wheel_fl, wheel_fr, wheel_rl, wheel_rr (wheel_rl2/rr2 for a tandem), wheel_f, wheel_r, wheel_s
                             - each wheel with its origin at the hub, spinning about its local X
  steer                      - handlebars and fork of two-wheelers (turns with the front wheel)
  crank                      - bicycle cranks and pedals (origin at the bottom bracket)
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402
import wlib as W  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'vehicles')
BAKED = ('paint', 'dark', 'canvas', 'wood')
PLAIN = ('leather', 'glass', 'chrome', 'rubber')


def lin(h):
    """sRGB hex -> linear RGB."""
    def c(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))


class Veh:
    """The parts of one vehicle, sorted by material group."""

    def __init__(self, name, color, canvas=0x6f6a4a):
        W.reset()
        self.name = name
        self.color = lin(color)
        self.canvas = lin(canvas)
        self.groups = {g: [] for g in BAKED + PLAIN}
        self.wheels = []
        self.moving = {}
        self.mats = {
            'rubber': W.plain_material('rubber', (0.018, 0.018, 0.017), rough=0.88),
            'chrome': W.plain_material('chrome', (0.55, 0.55, 0.53), rough=0.22, metal=1.0),
            'leather': W.plain_material('leather', (0.075, 0.042, 0.022), rough=0.55),
            'rim': W.plain_material('rim', self.color, rough=0.6),
            'blackmetal': W.plain_material('blackmetal', (0.03, 0.03, 0.03), rough=0.5, metal=0.6),
        }
        g = W.plain_material('glass', (0.06, 0.08, 0.09), rough=0.04)
        bsdf = next(n for n in g.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bsdf.inputs['Alpha'].default_value = 0.28
        try:
            g.surface_render_method = 'BLENDED'
        except Exception:  # noqa: BLE001
            g.blend_method = 'BLEND'
        self.mats['glass'] = g

    def add(self, group, ob):
        self.groups[group].append(ob)
        return ob

    def part(self, name, ob, mat):
        """A moving part (steer, crank) built from several pieces with their own materials."""
        W.assign(ob, self.mats[mat] if mat in self.mats else mat)
        self.moving.setdefault(name, []).append(ob)
        return ob


# ------------------------------------------------------------------------------------------------
# Shared parts
# ------------------------------------------------------------------------------------------------
def wheel(v, name, x, y, z, r, w, style='disc', twin=0.0, tread=True, spokes=36, tyre=0.72):
    """Tyre (rubber) on a pressed-steel disc rim, or on a wire-spoked rim for two-wheelers.
    twin > 0: a pair of tyres (lorry rear axle) at +-twin/2 on one hub."""
    rubber, rim = [], []
    offs = [0.0] if not twin else [-twin / 2, twin / 2]
    for k, oy in enumerate(offs):
        mid = (1 + tyre) / 2
        rubber.append(W.lathe(f'{name}_t{k}', [(oy - w / 2, r * tyre), (oy - w / 2, r * mid), (oy - w * 0.4, r), (oy + w * 0.4, r),
                                                (oy + w / 2, r * mid), (oy + w / 2, r * tyre), (oy - w / 2, r * tyre)], segs=40, axis='Y', closed=False))
        if tread:
            n = int(2 * math.pi * r / 0.07)
            for i in range(n):
                a = 2 * math.pi * i / n
                dy = (w * 0.2) * (1 if i % 2 else -1)
                rubber.append(W.box(f'{name}_tr{k}_{i}', (0.02, w * 0.5, 0.032), (r * math.cos(a), oy + dy, r * math.sin(a)), bevel=0, rot=(0, -a, 0)))
        if style == 'disc':
            rim.append(W.lathe(f'{name}_r{k}', [(oy - w * 0.36, r * 0.0), (oy - w * 0.36, r * 0.64), (oy - w * 0.46, r * 0.72), (oy + w * 0.46, r * 0.72),
                                                (oy + w * 0.36, r * 0.64), (oy + w * 0.18, r * 0.36), (oy + w * 0.34, r * 0.2), (oy + w * 0.34, 0.0)], segs=32, axis='Y'))
            for i in range(6):
                a = 2 * math.pi * i / 6
                rim.append(W.cyl(f'{name}_n{k}{i}', 0.012, 0.03, (r * 0.27 * math.cos(a), oy + w * 0.36, r * 0.27 * math.sin(a)), axis='Y', segs=8))
        else:
            r0, r1 = r * (tyre + 0.08 - 0.06), r * (tyre + 0.14 - 0.06)
            rim.append(W.lathe(f'{name}_r{k}', [(oy - w * 0.36, r0), (oy - w * 0.36, r1), (oy + w * 0.36, r1), (oy + w * 0.36, r0),
                                                (oy - w * 0.36, r0)], segs=40, axis='Y', closed=False))
            rim.append(W.cyl(f'{name}_hub{k}', 0.035 if r > 0.3 else 0.022, w * 1.6, (0, oy, 0), axis='Y', segs=14))
            for i in range(spokes):
                a = 2 * math.pi * i / spokes
                side = 1 if i % 2 else -1
                b = a + side * 0.25
                rim.append(W.rod(f'{name}_s{k}_{i}', (0.03 * math.cos(b), oy + side * w * 0.5, 0.03 * math.sin(b)),
                                 (r0 * math.cos(a), oy + side * w * 0.08, r0 * math.sin(a)), 0.0016 if w < 0.06 else 0.0022, segs=4))
    for o in rubber:
        W.assign(o, v.mats['rubber'])
    for o in rim:
        W.assign(o, v.mats['rim'] if style == 'disc' else v.mats['chrome'])
    ob = W.join(name, rubber + rim)
    W.shade_smooth(ob, 40)
    ob.location = (x, y, z)
    v.wheels.append(ob)
    return ob


def mudguard(v, name, cx, cz, rr, y, width, a0=12, a1=168, thick=0.012, tail=None, head=None, group='paint'):
    """Curved mudguard over a wheel (loft along an arc), optionally running on into a step."""
    pts = list(head or [])
    for i in range(15):
        a = math.radians(a0 + (a1 - a0) * i / 14)
        pts.append((cx + rr * math.cos(a), cz + rr * math.sin(a)))
    pts += tail or []
    ob = W.loft_path(name, [(x, z, thick, width) for x, z in pts], ring=12, power=10)
    ob.location.y = y
    return v.add(group, ob)


def headlight(v, name, x, y, z, r=0.1, group='paint'):
    v.add(group, W.lathe(name, [(x - r * 1.2, 0), (x - r * 1.2, r * 0.45), (x - r * 0.55, r * 0.95), (x, r), (x + 0.012, r * 1.02), (x + 0.012, 0)], segs=24, axis='X'))
    v.groups[group][-1].location = (0, y, z)
    v.add('chrome', W.cyl(name + '_ring', r * 1.02, 0.012, (x + 0.008, y, z), axis='X', segs=24))
    v.add('glass', W.cyl(name + '_lens', r * 0.9, 0.012, (x + 0.016, y, z), axis='X', segs=24))


def steering_wheel(v, x, y, z, r=0.2, tilt=40, column=0.45):
    v.add('dark', W.torus_arc('sw', r, 0.012, 0, 2 * math.pi, (x, y, z), rot=(math.radians(tilt), 0, math.pi / 2), segs=28, tube=8))
    v.add('dark', W.rod('sw_spoke1', (x, y - r, z), (x, y + r, z), 0.008, segs=6))
    t = math.radians(tilt)
    v.add('dark', W.rod('sw_col', (x, y, z), (x + column * math.cos(t), y, z - column * math.sin(t)), 0.022, segs=10))


def jerrycan(v, x, y, z, rot=0):
    v.add('paint', W.box('can', (0.165, 0.345, 0.47), (x, y, z), bevel=0.012, rot=(0, 0, rot)))
    v.add('paint', W.box('can_handles', (0.05, 0.3, 0.04), (x, y, z + 0.25), bevel=0.006, rot=(0, 0, rot)))


# ------------------------------------------------------------------------------------------------
# Lorries
# ------------------------------------------------------------------------------------------------
def lorry(v, c):
    """A 1930s army lorry: ladder frame, bonnet and radiator, steel cab with glazed windows (built from
    panels so the cab is hollow), sweeping front mudguards into running boards, a wooden dropside bed
    with benches, canopy hoops and the canvas rolled up at the front."""
    L, Wd, R = c['L'], c['W'], c['R']
    xf, xr = c['xf'], c['xr']
    fx = L / 2
    # Ladder frame and cross members
    for s in (-1, 1):
        v.add('dark', W.box(f'rail{s}', (L - 0.35, 0.075, 0.2), (0, s * 0.44, R + 0.25), bevel=0.006))
    for x in (fx - 0.3, xf - 0.4, 0.0, -fx + 0.5):
        v.add('dark', W.box('xmember', (0.08, 0.9, 0.12), (x, 0, R + 0.25), bevel=0.004))
    v.add('dark', W.box('bumper', (0.12, Wd * 0.92, 0.13), (fx - 0.06, 0, R + 0.2), bevel=0.01))
    for s in (-1, 1):
        v.add('dark', W.box(f'hook{s}', (0.12, 0.04, 0.08), (fx - 0.02, s * 0.36, R + 0.08), bevel=0.006))
    # Radiator and bonnet
    bx0, bx1, bt, bb, bw = c['bonnet']
    rh = bt - bb + 0.05
    if c.get('round_nose'):
        v.add('paint', W.loft('grille_shell', [(bx1 - 0.02, bt, bb - 0.02, bw), (bx1 + 0.05, bt - 0.02, bb, bw * 0.98), (bx1 + 0.1, bt - 0.08, bb + 0.03, bw * 0.9)], ring=28, power=2.6))
        for i in range(-6, 7):
            v.add('chrome', W.box(f'bar{i}', (0.02, 0.012, rh * 0.78), (bx1 + 0.105, i * bw * 0.065, (bt + bb) / 2 - 0.02), bevel=0.002))
    else:
        v.add('paint', W.box('radiator', (0.09, bw + 0.04, rh), (bx1 + 0.02, 0, (bt + bb) / 2), bevel=0.02))
        v.add('dark', W.box('grille', (0.02, bw * 0.84, rh * 0.82), (bx1 + 0.07, 0, (bt + bb) / 2 - 0.01), bevel=0.004))
        for i in range(-7, 8):
            v.add('dark', W.box(f'slat{i}', (0.025, 0.012, rh * 0.8), (bx1 + 0.08, i * bw * 0.055, (bt + bb) / 2 - 0.01), bevel=0.002))
        v.add('chrome', W.cyl('filler', 0.035, 0.05, (bx1 + 0.01, 0, bt + 0.04), axis='Z', segs=14))
    v.add('paint', W.loft('bonnet', [(bx0, bt + 0.02, bb, bw + 0.04), (bx0 + 0.05, bt, bb, bw), (bx1, bt - (0.02 if c.get('round_nose') else 0.0), bb, bw)], ring=32, power=c.get('bonnet_power', 4.0)))
    for s in (-1, 1):  # side louvres
        for i in range(5):
            v.add('dark', W.box(f'louvre{s}{i}', (0.09, 0.006, 0.018), (bx0 + 0.25 + i * 0.12, s * (bw / 2 + 0.002), (bt + bb) / 2 + 0.02), bevel=0.002))
    v.add('dark', W.box('hinge', (bx1 - bx0, 0.02, 0.012), ((bx0 + bx1) / 2, 0, bt + 0.006), bevel=0.003))
    # Cab built from panels
    cx0, cx1, croof, cw = c['cab']
    floor = bb - 0.02
    sill = floor + 0.62
    hw = cw / 2
    v.add('dark', W.box('cab_floor', (cx1 - cx0, cw, 0.04), ((cx0 + cx1) / 2, 0, floor), bevel=0.004))
    v.add('paint', W.box('dash', (0.06, cw, sill - floor + 0.08), (cx1 - 0.03, 0, (floor + sill + 0.08) / 2), bevel=0.01))
    v.add('paint', W.box('roof', (cx1 - cx0 + 0.08, cw + 0.04, 0.05), ((cx0 + cx1) / 2 + 0.03, 0, croof), bevel=0.02))
    v.add('paint', W.box('back', (0.04, cw, croof - floor), (cx0, 0, (croof + floor) / 2), bevel=0.008))
    for s in (-1, 1):
        v.add('paint', W.box(f'door{s}', (cx1 - cx0, 0.04, sill - floor), ((cx0 + cx1) / 2, s * hw, (sill + floor) / 2), bevel=0.01))
        v.add('paint', W.box(f'apillar{s}', (0.05, 0.05, croof - sill), (cx1 - 0.02, s * (hw - 0.02), (croof + sill) / 2), bevel=0.008))
        v.add('paint', W.box(f'bpillar{s}', (0.06, 0.05, croof - sill), (cx0 + 0.03, s * (hw - 0.02), (croof + sill) / 2), bevel=0.008))
        v.add('glass', W.box(f'sidewin{s}', (cx1 - cx0 - 0.12, 0.01, croof - sill - 0.08), ((cx0 + cx1) / 2, s * hw, (croof + sill) / 2), bevel=0))
        v.add('dark', W.box(f'doorseam{s}', (0.008, 0.044, sill - floor - 0.06), (cx0 + 0.08, s * hw, (sill + floor) / 2), bevel=0))
        v.add('chrome', W.box(f'handle{s}', (0.09, 0.02, 0.018), (cx0 + 0.2, s * (hw + 0.025), sill - 0.07), bevel=0.004))
        v.add('chrome', W.rod(f'mirror_arm{s}', (cx1 - 0.02, s * hw, sill + 0.1), (cx1 + 0.05, s * (hw + 0.22), sill + 0.25), 0.007, segs=6))
        v.add('chrome', W.cyl(f'mirror{s}', 0.065, 0.012, (cx1 + 0.05, s * (hw + 0.24), sill + 0.27), axis='X', segs=16))
    v.add('glass', W.box('windscreen', (0.012, cw - 0.1, croof - sill - 0.06), (cx1 - 0.005, 0, (croof + sill) / 2), bevel=0))
    v.add('dark', W.box('screen_bar', (0.02, 0.03, croof - sill), (cx1, 0, (croof + sill) / 2), bevel=0.004))
    v.add('glass', W.box('rearwin', (0.012, cw * 0.4, 0.22), (cx0 - 0.022, 0, croof - 0.22), bevel=0))
    v.add('leather', W.box('bench_cab', (0.42, cw - 0.12, 0.12), (cx0 + 0.32, 0, floor + 0.36), bevel=0.03))
    v.add('leather', W.box('back_cab', (0.1, cw - 0.12, 0.42), (cx0 + 0.1, 0, floor + 0.62), bevel=0.03))
    steering_wheel(v, cx0 + 0.62, c['drive_y'], sill + 0.12, r=0.21, tilt=55)
    # Front mudguards sweeping into the running boards, rear arches
    track = Wd / 2 - 0.2
    step_z = floor - 0.06
    for s in (-1, 1):
        mudguard(v, f'fguard{s}', xf, R, R + 0.09, s * (track + 0.02), 0.36, a0=10, a1=150,
                 tail=[(xf - R - 0.2, R + 0.22), (xf - R - 0.42, step_z)])
        v.add('dark', W.box(f'step{s}', (cx1 - cx0 - 0.15 + (xf - R - 0.42 - cx1 if xf - R - 0.42 > cx1 else 0), 0.34, 0.03), ((cx0 + min(cx1, xf - R - 0.4)) / 2, s * (track + 0.04), step_z), bevel=0.004))
        headlight(v, f'lamp{s}', bx1 - 0.08, s * (bw / 2 + 0.2), bt - 0.05, r=0.105)
        v.add('dark', W.rod(f'lampbar{s}', (bx1 - 0.1, s * (bw / 2), bt - 0.1), (bx1 - 0.1, s * (bw / 2 + 0.2), bt - 0.1), 0.012, segs=6))
    # Fuel tank and exhaust
    v.add('paint', W.cyl('tank', 0.2, 0.75, (cx0 + 0.35, -(0.66), floor - 0.18), axis='X', segs=20))
    v.add('dark', W.rod('exhaust', (bx0, -0.3, R + 0.1), (-fx + 0.3, -0.62, R + 0.05), 0.035, segs=10))
    v.add('dark', W.cyl('silencer', 0.07, 0.55, (0.3, -0.55, R + 0.08), axis='X', segs=14))
    # Bed: floor, plank sides, front board, tailgate, stakes, benches, hoops, rolled canvas
    ex0, ex1, bfloor, side_h, bedw = c['bed']
    bhw = bedw / 2
    v.add('wood', W.box('bed_floor', (ex1 - ex0, bedw, 0.07), ((ex0 + ex1) / 2, 0, bfloor), bevel=0.004))
    for s in (-1, 1):
        for k in range(3):
            v.add('wood', W.box(f'plank{s}{k}', (ex1 - ex0, 0.035, side_h / 3 - 0.015), ((ex0 + ex1) / 2, s * bhw, bfloor + 0.04 + (k + 0.5) * side_h / 3), bevel=0.003))
        n = int((ex1 - ex0) / 0.9) + 1
        for i in range(n):
            x = ex0 + 0.05 + i * (ex1 - ex0 - 0.1) / max(1, n - 1)
            v.add('dark', W.box(f'stake{s}{i}', (0.05, 0.03, side_h + 0.04), (x, s * (bhw + 0.03), bfloor + side_h / 2 + 0.02), bevel=0.003))
        v.add('wood', W.box(f'bench{s}', (ex1 - ex0 - 0.3, 0.3, 0.05), ((ex0 + ex1) / 2, s * (bhw - 0.2), c['bench_z']), bevel=0.006))
        for i in range(4):
            x = ex0 + 0.3 + i * (ex1 - ex0 - 0.6) / 3
            v.add('dark', W.box(f'benchleg{s}{i}', (0.04, 0.04, c['bench_z'] - bfloor), (x, s * (bhw - 0.2), (c['bench_z'] + bfloor) / 2), bevel=0))
    for k in range(3):
        v.add('wood', W.box(f'front{k}', (0.035, bedw, side_h / 3 - 0.015), (ex1, 0, bfloor + 0.04 + (k + 0.5) * side_h / 3), bevel=0.003))
        v.add('wood', W.box(f'tail{k}', (0.035, bedw, side_h / 3 - 0.015), (ex0, 0, bfloor + 0.04 + (k + 0.5) * side_h / 3), bevel=0.003))
    v.add('dark', W.box('tail_hinge', (0.04, bedw, 0.03), (ex0 - 0.02, 0, bfloor + 0.02), bevel=0.004))
    top = c['tilt_top']
    hoops = c.get('hoops', 4)
    for i in range(hoops):
        x = ex1 - 0.15 - i * (ex1 - ex0 - 0.3) / (hoops - 1)
        for s in (-1, 1):
            v.add('dark', W.rod(f'hoop{i}{s}', (x, s * (bhw + 0.01), bfloor + side_h), (x, s * (bhw + 0.01), top - 0.18), 0.016, segs=8))
            v.add('dark', W.rod(f'hoopc{i}{s}', (x, s * (bhw + 0.01), top - 0.18), (x, s * (bhw - 0.17), top), 0.016, segs=8))
        v.add('dark', W.rod(f'hoopt{i}', (x, -(bhw - 0.17), top), (x, bhw - 0.17, top), 0.016, segs=8))
    v.add('dark', W.rod('ridge', (ex0 + 0.15, 0, top), (ex1 - 0.15, 0, top), 0.014, segs=8))
    v.add('canvas', W.cyl('tilt_roll', 0.13, bedw - 0.2, (ex1 - 0.32, 0, top - 0.02), axis='Y', segs=20))
    for s in (-1, 0, 1):
        v.add('dark', W.torus_arc(f'strap{s}', 0.14, 0.006, 0, 2 * math.pi, (ex1 - 0.32, s * bhw * 0.6, top - 0.02), segs=16, tube=4))
    # Tail lights, mud flaps, tool box, spare wheel under the bed
    for s in (-1, 1):
        v.add('chrome', W.cyl(f'taillight{s}', 0.045, 0.04, (ex0 - 0.03, s * (bhw - 0.15), bfloor - 0.12), axis='X', segs=12))
        v.add('rubber', W.box(f'flap{s}', (0.01, 0.3, 0.32), (xr[-1] - R - 0.12, s * (Wd / 2 - 0.2), R * 0.55), bevel=0))
    v.add('paint', W.box('toolbox', (0.7, 0.3, 0.28), ((xr[0] + cx0) / 2, Wd / 2 - 0.25, bfloor - 0.22), bevel=0.01))
    if c.get('jerrycans'):
        for i in range(2):
            jerrycan(v, cx0 + 0.15 + i * 0.2, -(track + 0.06), step_z + 0.25)
    # Wheels
    wf = c.get('wf', 0.22)
    wheel(v, 'wheel_fl', xf, track, R, R, wf)
    wheel(v, 'wheel_fr', xf, -track, R, R, wf)
    tw = c.get('twin', 0.0)
    for i, x in enumerate(xr):
        suf = '' if i == 0 else '2'
        wheel(v, f'wheel_rl{suf}', x, track - (tw / 2 if tw else 0), R, R, c.get('wr', wf), twin=tw)
        wheel(v, f'wheel_rr{suf}', x, -(track - (tw / 2 if tw else 0)), R, R, c.get('wr', wf), twin=tw)
    for x in xr:
        v.add('dark', W.cyl('axle', 0.05, Wd - 0.5, (x, 0, R), axis='Y', segs=12))
        if len(xr) == 1:
            v.add('dark', W.box('diff', (0.3, 0.3, 0.26), (x, 0, R), bevel=0.04))
    v.add('dark', W.cyl('faxle', 0.04, Wd - 0.5, (xf, 0, R), axis='Y', segs=12))
    if len(xr) == 2:
        for s in (-1, 1):
            v.add('dark', W.box(f'bogie{s}', (xr[0] - xr[1] + 0.3, 0.08, 0.12), ((xr[0] + xr[1]) / 2, s * 0.5, R + 0.05), bevel=0.01))


def pf621():
    v = Veh('pf621', 0x55573c, canvas=0x6f6a4a)
    lorry(v, dict(L=6.0, W=2.1, R=0.45, xf=2.25, xr=[-1.35], twin=0.24, wf=0.22, wr=0.2,
                  bonnet=(1.95, 2.92, 1.58, 0.95, 0.92), cab=(0.95, 1.95, 2.17, 1.86), drive_y=0.45,
                  bed=(-3.0, 0.85, 1.05, 0.48, 2.06), bench_z=1.38, tilt_top=2.62, hoops=4))
    return v


def opelblitz():
    v = Veh('opelblitz', 0x4b4f4c, canvas=0x5d5f56)
    lorry(v, dict(L=6.0, W=2.25, R=0.48, xf=2.25, xr=[-1.35], twin=0.26, wf=0.24, wr=0.22,
                  bonnet=(1.95, 2.86, 1.62, 1.0, 0.98), cab=(0.95, 1.95, 2.22, 1.96), drive_y=0.45,
                  bed=(-3.0, 0.85, 1.12, 0.45, 2.2), bench_z=1.44, tilt_top=2.68, hoops=4,
                  round_nose=True, bonnet_power=2.8, jerrycans=True))
    return v


def henschel33():
    v = Veh('henschel33', 0x4b4f4c, canvas=0x5d5f56)
    lorry(v, dict(L=7.4, W=2.25, R=0.5, xf=2.3, xr=[-0.85, -1.95], twin=0.0, wf=0.26, wr=0.3,
                  bonnet=(2.45, 3.58, 1.78, 1.1, 1.02), cab=(1.35, 2.45, 2.42, 2.0), drive_y=0.45,
                  bed=(-3.7, 1.25, 1.25, 0.5, 2.2), bench_z=1.55, tilt_top=2.85, hoops=5, jerrycans=True))
    return v


# ------------------------------------------------------------------------------------------------
# Cars (open bodies)
# ------------------------------------------------------------------------------------------------
def car(v, c):
    """Open-bodied army car: bonnet and radiator shell, scuttle with a folding windscreen, an open tub
    with cut-down doors, front and rear mudguards with running boards, spare wheel(s) and the hood
    folded at the back."""
    L, Wd, R, xf, xr = c['L'], c['W'], c['R'], c['xf'], c['xr']
    fx = L / 2
    track = Wd / 2 - 0.14
    bx0, bx1, bt, bb, bw = c['bonnet']
    floor = c['floor']
    top = c['body_top']
    tx0, tx1 = c['tub']
    hw = c['tub_w'] / 2
    # chassis
    for s in (-1, 1):
        v.add('dark', W.box(f'rail{s}', (L - 0.4, 0.06, 0.12), (0, s * 0.36, floor - 0.08), bevel=0.004))
    v.add('dark', W.box('bumper', (0.08, Wd * 0.85, 0.08), (fx - 0.04, 0, R + 0.05), bevel=0.01))
    # radiator shell (rounded top), grille and bonnet
    v.add('paint', W.loft('shell', [(bx1 - 0.02, bt + 0.02, bb, bw + 0.05), (bx1 + 0.06, bt, bb, bw + 0.02)], ring=28, power=3.2))
    for i in range(-5, 6):
        v.add('chrome', W.box(f'bar{i}', (0.015, 0.01, (bt - bb) * 0.75), (bx1 + 0.065, i * bw * 0.075, (bt + bb) / 2), bevel=0.002))
    v.add('paint', W.loft('bonnet', [(bx0, bt + 0.01, bb, bw + 0.02), (bx1, bt, bb, bw)], ring=28, power=c.get('bonnet_power', 3.2)))
    for s in (-1, 1):
        for i in range(4):
            v.add('dark', W.box(f'louvre{s}{i}', (0.07, 0.006, 0.014), (bx0 + 0.15 + i * 0.1, s * (bw / 2 + 0.002), (bt + bb) / 2 + 0.03), bevel=0.002))
    # scuttle and windscreen
    v.add('paint', W.loft('scuttle', [(tx1, top, bb, c['tub_w'] - 0.02), (bx0 + 0.02, bt + 0.02, bb, bw + 0.05)], ring=28, power=3.5))
    wz0, wz1 = top + 0.02, top + c.get('screen_h', 0.36)
    for s in (-1, 1):
        v.add('dark', W.rod(f'screen_post{s}', (tx1 - 0.02, s * (hw - 0.05), top), (tx1 - 0.02, s * (hw - 0.05), wz1), 0.012, segs=8))
    v.add('dark', W.rod('screen_top', (tx1 - 0.02, -(hw - 0.05), wz1), (tx1 - 0.02, hw - 0.05, wz1), 0.012, segs=8))
    v.add('glass', W.box('screen', (0.01, 2 * hw - 0.14, wz1 - wz0 - 0.02), (tx1 - 0.02, 0, (wz0 + wz1) / 2), bevel=0))
    # tub: floor, sides with door cut-outs, rear panel, seats
    v.add('dark', W.box('floor', (tx1 - tx0, 2 * hw, 0.03), ((tx0 + tx1) / 2, 0, floor), bevel=0.003))
    door_lo = top - c.get('door_cut', 0.18)
    for s in (-1, 1):
        v.add('paint', W.box(f'side{s}', (tx1 - tx0, 0.035, door_lo - floor), ((tx0 + tx1) / 2, s * hw, (door_lo + floor) / 2), bevel=0.008))
        for (a, b) in c['side_full']:
            v.add('paint', W.box(f'sidehi{s}{a}', (b - a, 0.035, top - door_lo), ((a + b) / 2, s * hw, (top + door_lo) / 2), bevel=0.008))
        v.add('leather', W.box(f'roll{s}', (tx1 - tx0, 0.05, 0.03), ((tx0 + tx1) / 2, s * hw, top), bevel=0.012))
    v.add('paint', W.loft('rear', [(tx0 - 0.02, top, floor - 0.05, 2 * hw + 0.03), (tx0 - 0.16, top - 0.08, floor + 0.02, 2 * hw - 0.08)], ring=28, power=4.0))
    for x in c['seat_x']:
        v.add('leather', W.box('seat', (0.42, 2 * hw - 0.12, 0.12), (x, 0, floor + c['seat_h']), bevel=0.035))
        v.add('leather', W.box('seat_back', (0.1, 2 * hw - 0.12, 0.38), (x - 0.24, 0, floor + c['seat_h'] + 0.22), bevel=0.035))
    steering_wheel(v, c['seat_x'][0] + 0.38, c['drive_y'], top + 0.08, r=0.18, tilt=50, column=0.5)
    # mudguards: front ones run into the running boards, rear arches
    step_z = floor - 0.02
    for s in (-1, 1):
        mudguard(v, f'fguard{s}', xf, R, R + 0.06, s * track, 0.26, a0=8, a1=150, tail=[(xf - R - 0.15, R + 0.15), (xf - R - 0.3, step_z)])
        mudguard(v, f'rguard{s}', xr, R, R + 0.06, s * track, 0.26, a0=25, a1=172, head=[(xr + R + 0.3, step_z), (xr + R + 0.15, R + 0.12)])
        v.add('dark', W.box(f'step{s}', (xf - xr - 2 * R - 0.55, 0.26, 0.025), ((xf + xr) / 2, s * track, step_z), bevel=0.004))
        headlight(v, f'lamp{s}', bx1 - 0.05, s * (bw / 2 + 0.17), bt - 0.02, r=0.085)
        v.add('dark', W.rod(f'lampbar{s}', (bx1 - 0.08, s * (bw / 2), bt - 0.06), (bx1 - 0.08, s * (bw / 2 + 0.17), bt - 0.06), 0.01, segs=6))
    # hood folded at the back
    v.add('canvas', W.loft('hood', [(tx0 - 0.05, top + 0.18, top - 0.02, 2 * hw - 0.05), (tx0 + 0.25, top + 0.14, top - 0.02, 2 * hw - 0.08)], ring=20, power=2.4))
    for s in (-1, 1):
        v.add('dark', W.rod(f'hoodbow{s}', (tx0 + 0.25, s * (hw - 0.03), top - 0.05), (tx0 + 0.05, s * (hw - 0.03), top + 0.16), 0.01, segs=6))
    # spare wheels and jerrycans
    for (x, y, z, rz) in c['spares']:
        sp = wheel(v, 'spare', 0, 0, 0, R, 0.18)
        v.wheels.remove(sp)
        sp.location = (x, y, z)
        sp.rotation_euler = (0, 0, rz)
        W.select_only(sp)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        v.add('rubber', sp)
    if c.get('jerrycan'):
        jerrycan(v, tx0 + 0.25, -(track + 0.04), step_z + 0.25)
    wheel(v, 'wheel_fl', xf, track, R, R, 0.18)
    wheel(v, 'wheel_fr', xf, -track, R, R, 0.18)
    wheel(v, 'wheel_rl', xr, track, R, R, 0.18)
    wheel(v, 'wheel_rr', xr, -track, R, R, 0.18)
    for x in (xf, xr):
        v.add('dark', W.cyl('axle', 0.035, 2 * track - 0.2, (x, 0, R), axis='Y', segs=10))


def pf508():
    v = Veh('pf508', 0x5a5c40, canvas=0x6f6a4a)
    car(v, dict(L=3.6, W=1.45, R=0.32, xf=1.25, xr=-1.05, bonnet=(0.62, 1.6, 0.98, 0.58, 0.6), floor=0.42, body_top=1.0,
                tub=(-1.55, 0.6), tub_w=1.3, side_full=[(-1.55, -0.95), (0.35, 0.6)], seat_x=[0.25, -0.62], seat_h=0.28, drive_y=0.32,
                spares=[(-1.72, 0, 0.62, math.pi / 2)]))
    return v


def horch901():
    v = Veh('horch901', 0x4b4f4c, canvas=0x5d5f56)
    car(v, dict(L=4.8, W=1.85, R=0.4, xf=1.65, xr=-1.45, bonnet=(1.0, 2.32, 1.28, 0.72, 0.78), floor=0.6, body_top=1.28,
                tub=(-2.25, 0.98), tub_w=1.7, side_full=[(-2.25, -1.55), (-0.25, 0.1), (0.75, 0.98)], seat_x=[0.45, -0.72], seat_h=0.3, drive_y=0.38,
                door_cut=0.22, screen_h=0.4, bonnet_power=4.0, jerrycan=True,
                spares=[(0.1, 0.95, 0.95, 0.0), (0.1, -0.95, 0.95, 0.0)]))
    return v


def stoewer():
    v = Veh('stoewer_r180', 0x4b4f4c, canvas=0x5d5f56)
    car(v, dict(L=3.6, W=1.57, R=0.36, xf=1.3, xr=-1.1, bonnet=(0.6, 1.65, 1.05, 0.6, 0.66), floor=0.5, body_top=1.08,
                tub=(-1.6, 0.58), tub_w=1.45, side_full=[(-1.6, -1.05), (0.35, 0.58)], seat_x=[0.22, -0.65], seat_h=0.28, drive_y=0.33,
                door_cut=0.26, bonnet_power=5.0, spares=[(-0.1, 0.8, 0.75, 0.0)]))
    return v


# ------------------------------------------------------------------------------------------------
# Motorcycles and bicycles
# ------------------------------------------------------------------------------------------------
def motorcycle(v, c):
    """Solo or sidecar motorcycle. The bike runs along y = c['y']."""
    y = c['y']
    R, wb = c['R'], c['wb']
    xf, xr = wb / 2, -wb / 2
    head = (xf - 0.18, y, R + 0.5)
    # frame tubes (cradle frame)
    seat = (xr + 0.58, y, R + 0.36)
    for (a, b) in [((head[0], y, head[2]), (seat[0], y, seat[2] + 0.02)), ((head[0] - 0.02, y, head[2] - 0.12), (xr + 0.75, y, R - 0.05)),
                   ((xr + 0.75, y, R - 0.05), (xr + 0.25, y, R - 0.04)), ((seat[0], y, seat[2]), (xr + 0.62, y, R - 0.05))]:
        v.add('dark', W.rod('tube', a, b, 0.017, segs=8))
    for s in (-1, 1):
        v.add('dark', W.rod(f'stay{s}', (seat[0] + 0.05, y + s * 0.07, seat[2]), (xr, y + s * 0.07, R), 0.013, segs=8))
        v.add('dark', W.rod(f'chain{s}', (xr + 0.62, y + s * 0.07, R - 0.03), (xr, y + s * 0.07, R), 0.013, segs=8))
    # fuel tank (saddle tank), knee pads, filler cap
    v.add('paint', W.loft('tank', [(seat[0] + 0.1, R + 0.48, R + 0.38, 0.18, y), (seat[0] + 0.3, R + 0.57, R + 0.39, 0.26, y), (head[0] - 0.02, R + 0.6, R + 0.46, 0.2, y)], ring=24, power=2.4))
    v.add('chrome', W.cyl('cap', 0.03, 0.02, (seat[0] + 0.35, y, R + 0.585), axis='Z', segs=12))
    for s in (-1, 1):
        v.add('rubber', W.box(f'kneepad{s}', (0.12, 0.01, 0.07), (seat[0] + 0.25, y + s * 0.13, R + 0.48), bevel=0.01))
    # engine
    eng = c['engine']
    ex = xr + 0.68
    if eng == 'boxer':
        v.add('dark', W.box('crankcase', (0.3, 0.22, 0.22), (ex, y, R + 0.05), bevel=0.04))
        for s in (-1, 1):
            cyl = W.lathe(f'cyl{s}', [(0, 0)] + [(0.01 + 0.014 * i, 0.06 if i % 2 else 0.052) for i in range(9)] + [(0.14, 0.05), (0.14, 0)], segs=18, axis='Y')
            cyl.scale.y = s
            cyl.location = (ex + 0.04, y + s * 0.1, R + 0.08)
            v.add('dark', cyl)
            v.add('chrome', W.rod(f'pipe{s}', (ex + 0.12, y + s * 0.22, R + 0.08), (xr - 0.05, y + s * 0.18, R - 0.02), 0.022, segs=8))
            v.add('chrome', W.cyl(f'muffler{s}', 0.045, 0.4, (xr + 0.05, y + s * 0.18, R - 0.02), axis='X', segs=14))
    elif eng == 'vtwin':
        v.add('dark', W.box('crankcase', (0.32, 0.14, 0.2), (ex, y, R + 0.02), bevel=0.04))
        for k, ang in enumerate((-0.45, 0.45)):
            cyl = W.lathe(f'cyl{k}', [(0, 0)] + [(0.01 + 0.014 * i, 0.055 if i % 2 else 0.047) for i in range(11)] + [(0.17, 0.045), (0.17, 0)], segs=18, axis='Z')
            cyl.location = (ex + (0.06 if ang > 0 else -0.06), y, R + 0.1)
            cyl.rotation_euler = (0, ang, 0)
            v.add('dark', cyl)
        v.add('chrome', W.rod('pipe', (ex + 0.14, y - 0.05, R + 0.2), (xr - 0.05, y - 0.12, R - 0.05), 0.022, segs=8))
        v.add('chrome', W.cyl('muffler', 0.045, 0.45, (xr + 0.08, y - 0.12, R - 0.05), axis='X', segs=14))
    else:  # single cylinder (two- or four-stroke)
        v.add('dark', W.box('crankcase', (0.26, 0.13, 0.18), (ex, y, R + 0.02), bevel=0.035))
        cyl = W.lathe('cyl', [(0, 0)] + [(0.01 + 0.013 * i, 0.06 if i % 2 else 0.05) for i in range(15)] + [(0.21, 0.05), (0.21, 0)], segs=18, axis='Z')
        cyl.location = (ex + 0.04, y, R + 0.1)
        cyl.rotation_euler = (0, 0.2, 0)
        v.add('dark', cyl)
        pipes = (-1, 1) if eng == 'twoport' else (-1,)
        for s in pipes:
            v.add('chrome', W.rod(f'pipe{s}', (ex + 0.12, y + s * 0.04, R + 0.18), (xr - 0.05, y + s * 0.12, R - 0.04), 0.02, segs=8))
            v.add('chrome', W.cyl(f'muffler{s}', 0.04, 0.42, (xr + 0.06, y + s * 0.12, R - 0.04), axis='X', segs=14))
    v.add('dark', W.box('gearbox', (0.16, 0.12, 0.14), (ex - 0.22, y, R + 0.08), bevel=0.02))
    # saddle(s), footrests, toolbox, rear mudguard with number plate, tail lamp
    v.add('leather', W.loft('saddle', [(seat[0] - 0.12, seat[2] + 0.1, seat[2] + 0.04, 0.24, y), (seat[0] + 0.05, seat[2] + 0.08, seat[2] + 0.03, 0.2, y), (seat[0] + 0.18, seat[2] + 0.06, seat[2] + 0.04, 0.08, y)], ring=16, power=2.2))
    for s in (-1, 1):
        v.add('chrome', W.rod(f'spring{s}', (seat[0] - 0.1, y + s * 0.06, seat[2] + 0.04), (seat[0] - 0.1, y + s * 0.06, seat[2] - 0.08), 0.012, segs=6))
        v.add('rubber', W.box(f'footrest{s}', (0.12, 0.08, 0.025), (ex + 0.05, y + s * 0.2, R - 0.12), bevel=0.006))
    if c.get('pillion'):
        v.add('leather', W.box('pillion', (0.24, 0.18, 0.06), (xr + 0.18, y, R + 0.44), bevel=0.02))
    v.add('paint', W.box('toolbox', (0.18, 0.06, 0.12), (xr + 0.3, y - 0.12, R + 0.25), bevel=0.01))
    mudguard(v, 'rguard', xr, R, R + 0.05, y, 0.12, a0=-10, a1=150, thick=0.008)
    v.add('dark', W.box('plate', (0.012, 0.18, 0.12), (xr - R - 0.03, y, R + 0.2), bevel=0.003))
    # steering assembly: forks, handlebars, headlamp, front mudguard (turns with the front wheel)
    fork_top = (head[0] + 0.02, head[2] + 0.06)
    for s in (-1, 1):
        v.part('steer', W.rod(f'fork{s}', (fork_top[0] - xf, s * 0.075, fork_top[1] - R), (0.0, s * 0.075, 0.0), 0.016 if c.get('tele') else 0.012, segs=8), 'chrome' if c.get('tele') else 'blackmetal')
    v.part('steer', W.rod('bar', (fork_top[0] - xf - 0.05, -0.33, fork_top[1] - R + 0.16), (fork_top[0] - xf - 0.05, 0.33, fork_top[1] - R + 0.16), 0.011, segs=8), 'chrome')
    v.part('steer', W.rod('stem', (fork_top[0] - xf, 0, fork_top[1] - R), (fork_top[0] - xf - 0.05, 0, fork_top[1] - R + 0.16), 0.014, segs=8), 'chrome')
    for s in (-1, 1):
        v.part('steer', W.cyl(f'grip{s}', 0.016, 0.1, (fork_top[0] - xf - 0.05, s * 0.3, fork_top[1] - R + 0.16), axis='Y', segs=10), 'rubber')
    lamp = W.lathe('lamp', [(-0.08, 0), (-0.08, 0.05), (-0.02, 0.085), (0.02, 0.09), (0.03, 0)], segs=20, axis='X')
    lamp.location = (fork_top[0] - xf + 0.1, 0, fork_top[1] - R - 0.02)
    v.part('steer', lamp, 'blackmetal')
    v.part('steer', W.cyl('lamp_lens', 0.08, 0.01, (fork_top[0] - xf + 0.135, 0, fork_top[1] - R - 0.02), axis='X', segs=20), 'glass')
    fg = W.loft_path('fguard', [(R * 1.08 * math.cos(math.radians(a)), R * 1.08 * math.sin(math.radians(a)), 0.008, 0.12) for a in range(20, 165, 10)], ring=10, power=8)
    v.part('steer', fg, v.mats['rim'])
    spoked = c.get('spoked', True)
    wheel(v, 'wheel_f', xf, y, R, R, 0.09, style='spoke' if spoked else 'disc', tread=True, spokes=40)
    wheel(v, 'wheel_r', xr, y, R, R, 0.09, style='spoke' if spoked else 'disc', tread=True, spokes=40)
    # sidecar on the right
    if c.get('sidecar') is not None:
        sy = c['sidecar']
        v.add('paint', W.loft('tub', [(-0.85, 0.68, 0.36, 0.42, sy), (-0.7, 0.78, 0.3, 0.58, sy), (0.05, 0.8, 0.3, 0.6, sy), (0.5, 0.72, 0.36, 0.42, sy), (0.78, 0.6, 0.48, 0.14, sy)], ring=28, power=2.4))
        v.add('leather', W.loft('cockpit', [(-0.62, 0.81, 0.76, 0.42, sy), (-0.1, 0.83, 0.77, 0.44, sy), (0.08, 0.82, 0.77, 0.36, sy)], ring=20, power=2.2))
        v.add('leather', W.box('sc_seat', (0.3, 0.38, 0.22), (-0.42, sy, 0.78), bevel=0.04))
        v.add('chrome', W.rod('sc_grab', (0.1, sy - 0.22, 0.86), (0.1, sy + 0.22, 0.86), 0.01, segs=6))
        for (a, b) in [((-0.4, y, R - 0.04), (-0.4, sy, 0.3)), ((0.4, y, R - 0.04), (0.35, sy, 0.32)), ((-0.25, sy, 0.3), (-0.25, sy - 0.32, R * 0.95))]:
            v.add('dark', W.rod('sc_frame', a, b, 0.018, segs=8))
        mudguard(v, 'sguard', -0.25, R * 0.95, R + 0.04, sy - 0.32, 0.11, a0=20, a1=160, thick=0.008)
        wheel(v, 'wheel_s', -0.25, sy - 0.32, R * 0.95, R * 0.95, 0.09, style='spoke' if spoked else 'disc', tread=True, spokes=40)


def sokol1000():
    v = Veh('sokol1000', 0x4f5238)
    motorcycle(v, dict(y=0.25, R=0.33, wb=1.45, engine='vtwin', sidecar=-0.3))
    return v


def bmwr12():
    v = Veh('bmwr12', 0x4b4f4c)
    motorcycle(v, dict(y=0.25, R=0.33, wb=1.4, engine='boxer', sidecar=-0.3, tele=True))
    return v


def sokol600():
    v = Veh('sokol600', 0x4f5238)
    motorcycle(v, dict(y=0.0, R=0.33, wb=1.4, engine='single', pillion=True))
    return v


def dkwnz350():
    v = Veh('dkwnz350', 0x4b4f4c)
    motorcycle(v, dict(y=0.0, R=0.33, wb=1.37, engine='twoport', pillion=True, tele=False))
    return v


def bicycle(v, c):
    """Army bicycle: diamond frame, 28-inch wire wheels, mudguards, rear carrier, chain drive."""
    R = c['R']
    xf, xr = 0.56, -0.56
    bb = (-0.05, 0.0, 0.3)
    st = (-0.17, 0.0, 0.92)
    ht0, ht1 = (0.43, 0.0, 0.7), (0.4, 0.0, 0.92)
    for (a, b, r) in [(bb, st, 0.016), (st, ht1, 0.015), (bb, ht0, 0.018), (ht0, ht1, 0.019), (bb, (xr, 0.06, R), 0.01), (bb, (xr, -0.06, R), 0.01),
                      (st, (xr, 0.06, R), 0.009), (st, (xr, -0.06, R), 0.009)]:
        v.add('paint', W.rod('tube', a, b, r, segs=10))
    v.add('leather', W.loft('saddle', [(-0.32, 1.0, 0.95, 0.2), (-0.2, 1.0, 0.96, 0.16), (-0.06, 0.985, 0.96, 0.05)], ring=14, power=2.2))
    v.add('chrome', W.rod('seatpost', st, (-0.2, 0, 0.96), 0.012, segs=8))
    # rear carrier with a strapped bag (army bicycles carried the soldier's pack)
    for s in (-1, 1):
        v.add('dark', W.rod(f'rack{s}', (xr - 0.12, s * 0.07, R + 0.35), (-0.12, s * 0.07, R + 0.42), 0.006, segs=6))
        v.add('dark', W.rod(f'rackleg{s}', (xr - 0.08, s * 0.07, R + 0.36), (xr, s * 0.06, R), 0.006, segs=6))
    v.add('canvas', W.box('bag', (0.32, 0.2, 0.14), (xr + 0.05, 0, R + 0.5), bevel=0.03))
    mudguard(v, 'rguard', xr, R, R + 0.04, 0, 0.06, a0=-5, a1=150, thick=0.006)
    # chain ring side (right, -Y): chain runs and rear sprocket
    v.add('dark', W.torus_arc('sprocket', 0.04, 0.005, 0, 2 * math.pi, (xr, -0.07, R), segs=14, tube=4))
    v.add('dark', W.rod('chain_t', (bb[0], -0.07, bb[2] + 0.1), (xr, -0.07, R + 0.04), 0.004, segs=4))
    v.add('dark', W.rod('chain_b', (bb[0], -0.07, bb[2] - 0.1), (xr, -0.07, R - 0.04), 0.004, segs=4))
    # cranks (rotate with the pedalling): chain ring, arms, pedals; origin at the bottom bracket
    v.part('crank', W.torus_arc('ring', 0.1, 0.006, 0, 2 * math.pi, (0, -0.07, 0), segs=24, tube=4), 'chrome')
    for s, sgn in ((-1, 1), (1, -1)):
        v.part('crank', W.rod(f'arm{s}', (0, s * 0.08, 0), (0, s * 0.08, sgn * 0.17), 0.009, segs=6), 'chrome')
        v.part('crank', W.box(f'pedal{s}', (0.1, 0.09, 0.025), (0, s * 0.13, sgn * 0.17), bevel=0.005), 'rubber')
    # steering: fork, handlebars, front mudguard, front carrier lamp
    for s in (-1, 1):
        v.part('steer', W.rod(f'fork{s}', (ht0[0] - xf, s * 0.04, ht0[2] - R), (0, s * 0.045, 0), 0.01, segs=8), v.mats['rim'])
    v.part('steer', W.rod('stem', (ht1[0] - xf, 0, ht1[2] - R), (ht1[0] - xf - 0.03, 0, ht1[2] - R + 0.12), 0.012, segs=8), 'chrome')
    v.part('steer', W.rod('bar', (ht1[0] - xf - 0.1, -0.29, ht1[2] - R + 0.12), (ht1[0] - xf - 0.03, 0, ht1[2] - R + 0.12), 0.01, segs=8), 'chrome')
    v.part('steer', W.rod('bar2', (ht1[0] - xf - 0.03, 0, ht1[2] - R + 0.12), (ht1[0] - xf - 0.1, 0.29, ht1[2] - R + 0.12), 0.01, segs=8), 'chrome')
    for s in (-1, 1):
        v.part('steer', W.cyl(f'grip{s}', 0.014, 0.1, (ht1[0] - xf - 0.1, s * 0.27, ht1[2] - R + 0.12), axis='Y', segs=10), 'leather')
    lamp = W.lathe('lamp', [(-0.04, 0), (-0.04, 0.03), (0.0, 0.045), (0.01, 0)], segs=16, axis='X')
    lamp.location = (ht0[0] - xf + 0.07, 0, ht0[2] - R + 0.05)
    v.part('steer', lamp, 'blackmetal')
    fg = W.loft_path('fguard', [(( R + 0.04) * math.cos(math.radians(a)), (R + 0.04) * math.sin(math.radians(a)), 0.006, 0.06) for a in range(25, 170, 10)], ring=10, power=8)
    v.part('steer', fg, v.mats['rim'])
    wheel(v, 'wheel_f', xf, 0, R, R, 0.042, style='spoke', tread=False, spokes=32, tyre=0.9)
    wheel(v, 'wheel_r', xr, 0, R, R, 0.042, style='spoke', tread=False, spokes=36, tyre=0.9)
    v.crank_origin = bb


def rower_pl():
    v = Veh('rower_pl', 0x3d3f2c, canvas=0x6f6a4a)
    bicycle(v, dict(R=0.35))
    return v


def fahrrad_de():
    v = Veh('fahrrad_de', 0x2f3230, canvas=0x5d5f56)
    bicycle(v, dict(R=0.35))
    return v


# ------------------------------------------------------------------------------------------------
# Finish: join, bake, orient, export
# ------------------------------------------------------------------------------------------------
def orient(objs):
    """Front from +X to +Y (glTF -Z after export), keeping each object's origin."""
    R = Matrix.Rotation(math.pi / 2, 4, 'Z')
    for o in objs:
        o.matrix_world = R @ o.matrix_world
        W.select_only(o)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def finish(v):
    out = []
    mats = {
        'paint': W.paint_material('paint', v.color),
        'dark': W.steel_material('dark', color=(0.03, 0.03, 0.03), rough=0.55, wear=0.3),
        'canvas': W.canvas_material('canvas', v.canvas),
        'wood': W.wood_material('wood', base=(0.2, 0.15, 0.09), dark=(0.09, 0.065, 0.04), scale=3.0, finish=0.75),
    }
    sizes = {'paint': 1024, 'dark': 512, 'canvas': 512, 'wood': 512}
    for g in BAKED:
        parts = v.groups[g]
        if not parts:
            continue
        ob = W.join(g, parts)
        W.shade_smooth(ob, 38)
        W.assign(ob, mats[g])
        W.unwrap(ob, margin=0.004)
        W.bake_material(ob, size=sizes[g], name=f'{v.name}_{g}')
        out.append(ob)
    trim = []
    for g in PLAIN:
        for o in v.groups[g]:
            if not o.data.materials:  # spare wheels keep their tyre and rim materials
                W.assign(o, v.mats[g])
            trim.append(o)
    if trim:
        ob = W.join('trim', trim)
        W.shade_smooth(ob, 38)
        out.append(ob)
    for name, parts in v.moving.items():
        ob = W.join(name, parts)
        W.shade_smooth(ob, 38)
        if name == 'crank':
            ob.location = v.crank_origin
        elif name == 'steer':
            fw = next(w for w in v.wheels if w.name == 'wheel_f')
            ob.location = fw.location.copy()
        out.append(ob)
    out += v.wheels
    orient(out)
    os.makedirs(OUT, exist_ok=True)
    W.export_glb(os.path.join(OUT, f'{v.name}.glb'), out)
    print('EXPORTED', v.name, sum(len(o.data.polygons) for o in out), 'faces')


BUILD = {f.__name__: f for f in (pf621, opelblitz, henschel33, pf508, horch901, stoewer, sokol1000, bmwr12, sokol600, dkwnz350, rower_pl, fahrrad_de)}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for k in (argv or list(BUILD)):
        finish(BUILD[k]())
