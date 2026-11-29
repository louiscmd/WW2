"""Reusable kit for WW2 tanks, built headless in Blender. The asset contract is docs/ASSET_PIPELINE.md.

Frame (Blender): the tank faces +Y, right is +X, up is +Z, ground at z = 0, origin in the middle of the hull
footprint. The exporter turns that into the game's glTF frame (+Y up, forward -Z, right +X).

A tank script (tools/blender/tanks/<id>.py) makes a `Kit`, adds parts to its groups and calls `finish()`:

    k = Kit('7tp', SPEC)
    k.add(prism(...), 'paint')                 # hull part (LOD0); add(..., lod=1) for the _lod1 copy
    k.add(plate(...), 'paint', group='turret')  # turret part (child of the 'turret' pivot)
    k.rivets.line(p0, p1, n, 0.1)               # instanced rivet heads (hull; k.rivets_turret for the turret)
    k.running_gear(...)                         # wheels, sprockets, idlers, rollers, tracks, LOD1 belts
    k.finish()                                  # join, UVs, LOD1, export the glb, print size + triangles

Exported objects (names are the game's contract):
  hull                    every part fixed to the hull, joined, several materials
  wheel_L_<n>, wheel_R_<n>, sprocket_L/R, idler_L/R, roller_L_<n>/R_<n>
                          spinning parts, origin at the axle, spin about local X, custom property `radius`
  track_L, track_R        modelled links at rest; custom properties `path` (closed pitch-line polyline,
                          flat [y, z, ...] in the GAME frame), `x`, `pitch`, `links`
  track_link              one link (template for the game's animated tracks), local Y = pitch direction,
                          local Z = inner side (guide horn), origin at the link centre
  turret (empty)          ring centre; children turret_body, turret_lod1, gun
  gun (empty)             trunnion axis; children mantlet, barrel, barrel_lod1, muzzle, mg_muzzle (empties)
  hull_lod1               the hull, running gear and track belts in one low-detail mesh
Materials: paint (plain, UVs in metres; the game puts the camouflage scheme on it), steel, rubber, glass,
dark, wood, decal_* (textured).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import wlib as W  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.environ.get('TANK_OUT') or os.path.join(ROOT, 'public', 'models', 'tanks')  # TANK_OUT: export elsewhere (tests)
TAU = 2 * math.pi


def lin(h):
    """sRGB hex -> linear RGB."""
    def c(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))


V = Vector


# ------------------------------------------------------------------------------------------------
# Materials
# ------------------------------------------------------------------------------------------------
def make_materials(paint=0x55593a):
    m = {
        'paint': W.plain_material('paint', lin(paint), rough=0.74),
        'steel': W.plain_material('steel', (0.062, 0.056, 0.05), rough=0.78, metal=0.35),
        'rubber': W.plain_material('rubber', (0.022, 0.021, 0.02), rough=0.92),
        'dark': W.plain_material('dark', (0.01, 0.01, 0.009), rough=0.85),
        'wood': W.plain_material('wood', lin(0x6e5236), rough=0.82),
        'brass': W.plain_material('brass', lin(0x8c6d3a), rough=0.45, metal=0.8),
    }
    g = W.plain_material('glass', (0.05, 0.07, 0.08), rough=0.05)
    bsdf = next(n for n in g.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Alpha'].default_value = 0.35
    try:
        g.surface_render_method = 'BLENDED'
    except Exception:  # noqa: BLE001
        pass
    m['glass'] = g
    for mat in m.values():
        single_sided(mat)
    return m


def single_sided(mat, on=True):
    """Every tank part is a closed solid (or an open surface seen only from outside, like a tyre tread over its
    disc), so the materials cull back faces: the glTF exporter then writes doubleSided false and the game draws
    them single-sided. Only a genuinely thin sheet seen from both sides would need on=False."""
    mat.use_backface_culling = on
    return mat


# Digit strokes on a 1 x 1.6 cell (polylines), for registration numbers and tactical numbers.
DIGITS = {
    '0': [[(0, .2), (0, 1.4), (.2, 1.6), (.8, 1.6), (1, 1.4), (1, .2), (.8, 0), (.2, 0), (0, .2)]],
    '1': [[(.25, 1.3), (.6, 1.6), (.6, 0)], [(.25, 0), (.95, 0)]],
    '2': [[(0, 1.35), (.2, 1.6), (.8, 1.6), (1, 1.38), (1, 1.0), (0, 0), (1, 0)]],
    '3': [[(0, 1.6), (1, 1.6), (.45, .95), (.8, .95), (1, .72), (1, .2), (.8, 0), (.2, 0), (0, .2)]],
    '4': [[(.75, 0), (.75, 1.6), (0, .5), (1, .5)]],
    '5': [[(1, 1.6), (.08, 1.6), (0, .9), (.72, .95), (1, .7), (1, .2), (.8, 0), (.2, 0), (0, .2)]],
    '6': [[(.9, 1.6), (.35, 1.6), (0, 1.2), (0, .2), (.2, 0), (.8, 0), (1, .2), (1, .7), (.8, .92), (0, .92)]],
    '7': [[(0, 1.6), (1, 1.6), (.35, 0)]],
    '8': [[(.2, .86), (.05, 1.05), (.05, 1.4), (.25, 1.6), (.75, 1.6), (.95, 1.4), (.95, 1.05), (.8, .86), (.2, .86),
           (0, .65), (0, .2), (.2, 0), (.8, 0), (1, .2), (1, .65), (.8, .86)]],
    '9': [[(.1, 0), (.65, 0), (1, .4), (1, 1.4), (.8, 1.6), (.2, 1.6), (0, 1.4), (0, .9), (.2, .68), (1, .68)]],
}


def text_image(name, text, w=256, h=96, fg=(0.86, 0.85, 0.8), bg=(0.02, 0.02, 0.02), stroke=0.15, border=True):
    """A plate image with stencil-like digits drawn from distance fields (anti-aliased)."""
    import numpy as np
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    n = len(text)
    ch = h * 0.62
    cw = ch / 1.6
    gap = cw * 0.45
    total = n * cw + (n - 1) * gap
    x0 = (w - total) / 2
    y0 = (h - ch) / 2
    dist = np.full((h, w), 1e9, np.float32)
    for i, c in enumerate(text):
        for line in DIGITS.get(c, []):
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                pax = x0 + i * (cw + gap) + ax * cw
                pay = y0 + ay * cw
                pbx = x0 + i * (cw + gap) + bx * cw
                pby = y0 + by * cw
                dx, dy = pbx - pax, pby - pay
                ll = max(dx * dx + dy * dy, 1e-6)
                t = np.clip(((xs - pax) * dx + (ys - pay) * dy) / ll, 0, 1)
                d = np.hypot(xs - (pax + t * dx), ys - (pay + t * dy))
                dist = np.minimum(dist, d)
    rad = stroke * cw
    a = np.clip(rad + 0.75 - dist, 0, 1)
    if border:
        bd = np.minimum(np.minimum(xs, w - 1 - xs), np.minimum(ys, h - 1 - ys))
        a = np.maximum(a, np.clip(3.5 - np.abs(bd - 4.0), 0, 1) * 0.85)
    img = np.zeros((h, w, 4), np.float32)
    for k in range(3):
        img[..., k] = bg[k] + (fg[k] - bg[k]) * a
    img[..., 3] = 1
    im = bpy.data.images.new(name, w, h, alpha=False)
    im.pixels.foreach_set(img.ravel())
    im.pack()
    return im


def image_material(name, image, rough=0.7):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    return single_sided(mat)


# ------------------------------------------------------------------------------------------------
# Geometry primitives (all return objects in world coordinates; materials are assigned by Kit.add)
# ------------------------------------------------------------------------------------------------
def _obj(name, bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def bevel(ob, width, segments=1, angle=40):
    if width <= 0:
        return ob
    m = ob.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    return ob


def _ccw(pts):
    a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1]))
    return pts if a > 0 else list(reversed(pts))


def prism(name, pts, a0, a1, axis='X', bev=0.0):
    """Extrude a closed polygon between two planes. axis 'X': points are (y, z), extruded along X from a0 to a1
    (side profiles); 'Y': points (x, z) along Y; 'Z': points (x, y) along Z."""
    pts = _ccw(list(pts))
    bm = bmesh.new()

    def co(p, a):
        if axis == 'X':
            return (a, p[0], p[1])
        if axis == 'Y':
            return (p[0], a, p[1])
        return (p[0], p[1], a)
    r0 = [bm.verts.new(co(p, a0)) for p in pts]
    r1 = [bm.verts.new(co(p, a1)) for p in pts]
    n = len(pts)
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    return bevel(_obj(name, bm), bev)


def plate(name, outline, origin, u, v, t, bev=0.0):
    """Flat plate: `outline` in plate coordinates (metres along u and v from origin). The outer face lies on the
    outline, the thickness t goes inward along -(u x v)."""
    o, u, v = V(origin), V(u).normalized(), V(v).normalized()
    n = u.cross(v)
    pts = _ccw(list(outline))
    bm = bmesh.new()
    r0 = [bm.verts.new(o + u * a + v * b) for a, b in pts]
    r1 = [bm.verts.new(o + u * a + v * b - n * t) for a, b in pts]
    k = len(pts)
    bm.faces.new(r0)
    bm.faces.new(list(reversed(r1)))
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((r0[j], r0[i], r1[i], r1[j]))
    return bevel(_obj(name, bm), bev)


def rect(w, h, cx=0.0, cy=0.0, chamfer=0.0):
    """Rectangle outline (optionally with cut corners) for plate()/prism()."""
    x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2
    c = chamfer
    if c <= 0:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


def offset_poly(pts, d):
    """Offset a simple polygon by d (positive outward): edges moved along their normals and re-intersected."""
    pts = _ccw(list(pts))
    n = len(pts)
    lines = []
    for i in range(n):
        a, b = V(pts[i]), V(pts[(i + 1) % n])
        e = (b - a).normalized()
        lines.append((a + V((e.y, -e.x)) * d, e))
    out = []
    for i in range(n):
        (p1, e1), (p2, e2) = lines[i - 1], lines[i]
        den = e1.x * e2.y - e1.y * e2.x
        if abs(den) < 1e-9:
            out.append(p2)
            continue
        t = ((p2.x - p1.x) * e2.y - (p2.y - p1.y) * e2.x) / den
        out.append(p1 + e1 * t)
    return [(p.x, p.y) for p in out]


class Frame:
    """A plate frame: origin o, in-plane axes u, v, outward normal n = u x v. p(a, b, h) is a point."""

    def __init__(self, o, u, v):
        self.o, self.u = V(o), V(u).normalized()
        v = V(v)
        self.v = (v - self.u * v.dot(self.u)).normalized()
        self.n = self.u.cross(self.v)

    def p(self, a, b, h=0.0):
        return self.o + self.u * a + self.v * b + self.n * h

    def plate(self, name, outline, t, h=0.0, bev=0.0):
        """Plate whose outer face lies h above the frame plane, thickness t inward."""
        return plate(name, outline, self.o + self.n * h, self.u, self.v, t, bev)


def edge_frame(a, b, off=0.0):
    """Frame on the face of an X-extruded prism over the profile edge a -> b (profile counter-clockwise in
    y-z): u = -X, v along the edge, n outward; origin at a (x = 0) lifted `off` along n. Returns (frame, length)."""
    a3, b3 = V((0, a[0], a[1])), V((0, b[0], b[1]))
    f = Frame(a3, (-1, 0, 0), b3 - a3)
    f.o = f.o + f.n * off
    return f, (b3 - a3).length


def edge_plate(name, a, b, x0, x1, t=0.014, off=0.006, ext=(0.0, 0.0), bev=0.004):
    """Armour plate over a profile edge from x0 to x1, standing `off` proud of the core, extended along the
    edge by ext = (before a, after b). Returns (object, frame, edge length)."""
    f, L = edge_frame(a, b, off)
    ob = f.plate(name, [(-x1, -ext[0]), (-x0, -ext[0]), (-x0, L + ext[1]), (-x1, L + ext[1])], t, bev=bev)
    return ob, f, L


def side_frame(side, x):
    """Frame on the side face x = side * x: u along +Y on the right (-Y on the left), v = +Z, n = side * X."""
    return Frame((side * x, 0, 0), (0, side, 0), (0, 0, 1))


def decal_quad(name, f, a, b, w, h, lift=0.003):
    """Textured decal quad centred at frame coordinates (a, b), lifted along n, UVs 0..1 (u reads along f.u)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    cs = [(-w / 2, -h / 2, 0, 0), (w / 2, -h / 2, 1, 0), (w / 2, h / 2, 1, 1), (-w / 2, h / 2, 0, 1)]
    vs = [bm.verts.new(f.p(a + x, b + y, lift)) for x, y, _, _ in cs]
    face = bm.faces.new(vs)
    for loop, c in zip(face.loops, cs):
        loop[uvl].uv = (c[2], c[3])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def loft_rings(name, rings, cap=True, bev=0.0):
    """Skin consecutive rings of 3D points (same count) into a solid, e.g. a faceted turret."""
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for a, b in zip(vr, vr[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(list(reversed(vr[0])))
        bm.faces.new(vr[-1])
    return bevel(_obj(name, bm), bev)


def box(name, size, loc, rot=(0, 0, 0), bev=0.0):
    ob = W.box(name, size, loc, bevel=0, rot=rot)
    return bevel(ob, bev)


def revolve(name, profile, segs=24, axis='X', closed=True):
    """Surface of revolution of (pos, radius) pairs about the X, Y or Z axis (same arguments as wlib.lathe, which
    tank scripts must not use: its axis 'Y' rings turn about -Y, so every Y-axis part came out inside-out).

    Winding: each ring turns counter-clockwise about +axis (basis u x v = axis for every axis), so a profile traced
    clockwise in the (pos, radius) plane, i.e. along the outside toward +pos and back along the axis or a bore,
    faces outward. A closed profile (both ends on the axis, or capped with closed=True) traced the other way is
    flipped, from the sign of the area it encloses, so the direction it was written in does not matter. An open
    profile (a tube, a tyre tread, a dished sheet) keeps the plain rule: the face normal is the profile direction
    turned +90 degrees in the (pos, radius) plane, e.g. [(x, 0), (x, r)] faces -pos and [(x, r), (x, 0)] faces
    +pos. Radius-0 points close the ends (merged into one vertex)."""
    basis = {'X': (V((0, 1, 0)), V((0, 0, 1)), V((1, 0, 0))),
             'Y': (V((1, 0, 0)), V((0, 0, -1)), V((0, 1, 0))),
             'Z': (V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1)))}[axis]
    u, v, e = basis
    bm = bmesh.new()
    rings = []
    for x, r in profile:
        rings.append([bm.verts.new(e * x + (u * math.cos(TAU * i / segs) + v * math.sin(TAU * i / segs)) * r) for i in range(segs)])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    poly = list(profile) + [(profile[-1][0], 0.0), (profile[0][0], 0.0)]
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))
    solid = closed or (abs(profile[0][1]) < 1e-9 and abs(profile[-1][1]) < 1e-9)
    if solid and area > 1e-12:  # a closed profile traced counter-clockwise: the surface would face the axis
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    return W.new_obj(name, me)


def cyl(name, r, length, loc, axis='X', segs=16, bev=0.0):
    ob = revolve(name, [(-length / 2, 0), (-length / 2, r), (length / 2, r), (length / 2, 0)], segs=segs, axis=axis)
    ob.location = loc
    return bevel(ob, bev)


def lathe(name, profile, axis='X', segs=16, loc=(0, 0, 0), closed=False):
    ob = revolve(name, profile, segs=segs, axis=axis, closed=closed)
    ob.location = loc
    return ob


def rod(name, p0, p1, r, segs=8):
    """Cylinder between two points."""
    p0, p1 = V(p0), V(p1)
    d = p1 - p0
    ob = revolve(name, [(0, 0), (0, r), (d.length, r), (d.length, 0)], segs=segs, axis='X')
    ob.location = p0
    ob.rotation_euler = d.to_track_quat('X', 'Z').to_euler()
    return ob


def torus_arc(name, R, r, a0, a1, loc=(0, 0, 0), rot=(0, 0, 0), segs=24, tube=10, caps=True):
    """Partial torus in the XZ plane (centre at loc) from angle a0 to a1, like wlib.torus_arc but with capped
    ends (an open tube end shows its inside once back faces are culled)."""
    bm = bmesh.new()
    rings = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        cx, cz = R * math.cos(a), R * math.sin(a)
        ring = []
        for k in range(tube):
            b = TAU * k / tube
            off = r * math.cos(b)
            ring.append(bm.verts.new((cx + off * math.cos(a), r * math.sin(b), cz + off * math.sin(a))))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(tube):
            j = (k + 1) % tube
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    if caps:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    ob = _obj(name, bm)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def sweep(name, pts, r, segs=8):
    """Solid round bar swept along a polyline (parallel-transported rings, capped ends)."""
    pts = [V(p) for p in pts]
    tans = []
    for i in range(len(pts)):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        tans.append((b - a).normalized())
    ref = V((0, 0, 1)) if abs(tans[0].z) < 0.9 else V((1, 0, 0))
    nrm = (ref - tans[0] * ref.dot(tans[0])).normalized()
    bm = bmesh.new()
    rings = []
    for p, t in zip(pts, tans):
        nrm = (nrm - t * nrm.dot(t)).normalized()
        bi = t.cross(nrm)
        rings.append([bm.verts.new(p + (nrm * math.cos(TAU * k / segs) + bi * math.sin(TAU * k / segs)) * r) for k in range(segs)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(segs):
            j = (k + 1) % segs
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    return _obj(name, bm)


def arc_strip(name, centre, radius, a0, a1, width, thick, axis='X', segs=8):
    """A curved band (e.g. a fender lip or a shield), in the plane normal to `axis`, `width` along the axis."""
    c = V(centre)
    bm = bmesh.new()
    rings = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        ring = []
        for rr, dw in ((radius, -width / 2), (radius, width / 2), (radius - thick, width / 2), (radius - thick, -width / 2)):
            if axis == 'X':
                p = c + V((dw, rr * math.cos(a), rr * math.sin(a)))
            elif axis == 'Y':
                p = c + V((rr * math.cos(a), dw, rr * math.sin(a)))
            else:
                p = c + V((rr * math.cos(a), rr * math.sin(a), dw))
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    return _obj(name, bm)


# ------------------------------------------------------------------------------------------------
# Rivets and bolts: instanced heads joined into one mesh per group
# ------------------------------------------------------------------------------------------------
class Rivets:
    """Instanced rivet heads: 'dome' (snap heads: a base ring sunk 2 mm into the plate, a shoulder ring at 60 % of
    the height and the crown, 15 triangles, always smooth shaded so they read as low round domes and not as faceted
    spikes) or 'bolt' (hexagon heads, flat shaded)."""

    def __init__(self, r=0.0105, h=0.0065, segs=5, kind='dome'):
        self.r, self.h, self.segs, self.kind = r, h, segs, kind
        self.items = []

    def add(self, p, n, r=None):
        self.items.append((V(p), V(n).normalized(), r or self.r))

    def line(self, p0, p1, n, spacing=0.1, inset=0.0, r=None):
        p0, p1 = V(p0), V(p1)
        d = p1 - p0
        L = d.length
        if L < 1e-6:
            return
        d /= L
        a, b = p0 + d * inset, p1 - d * inset
        cnt = max(2, int(round((L - 2 * inset) / spacing)) + 1)
        for i in range(cnt):
            self.add(a.lerp(b, i / (cnt - 1)), n, r)

    def outline(self, f, pts, spacing=0.1, inset=0.03, r=None, h=0.0, skip=()):
        """Rivets along a polygon given in the coordinates of Frame f, `inset` inside its edges. Edge i runs from
        point i to point i + 1; edges listed in `skip` get none."""
        q = offset_poly(pts, -inset)
        n = len(q)
        for i in range(n):
            if i in skip:
                continue
            a, b = V(q[i]), V(q[(i + 1) % n])
            L = (b - a).length
            cnt = max(1, int(round(L / spacing)))
            for k in range(cnt):
                c = a.lerp(b, k / cnt)
                self.add(f.p(c.x, c.y, h), f.n, r)

    def frame_line(self, f, a0, b0, a1, b1, spacing=0.1, h=0.0, r=None):
        """Rivets along a line in Frame coordinates."""
        self.line(f.p(a0, b0, h), f.p(a1, b1, h), f.n, spacing, r=r)

    def build(self, name):
        if not self.items:
            return None
        bm = bmesh.new()
        s = self.segs
        for p, n, r in self.items:
            m = Matrix.Translation(p) @ n.to_track_quat('Z', 'Y').to_matrix().to_4x4()
            if self.kind == 'bolt':  # hexagon bolt head
                s = 6
                prof = [(r, -0.002), (r, self.h)]
            else:  # snap head: a flattened dome
                prof = [(r * 1.02, -0.002), (r * 0.82, self.h * 0.6), (0, self.h)]
            rings = []
            for rr, z in prof:
                if rr == 0:
                    rings.append([bm.verts.new(m @ V((0, 0, z)))])
                    continue
                rings.append([bm.verts.new(m @ V((rr * math.cos(TAU * i / s), rr * math.sin(TAU * i / s), z))) for i in range(s)])
            for r0, r1 in zip(rings, rings[1:]):
                for i in range(s):
                    j = (i + 1) % s
                    if len(r1) == 1:
                        bm.faces.new((r0[i], r0[j], r1[0]))
                    else:
                        bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            if len(rings[-1]) > 1:
                bm.faces.new(rings[-1])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = W.new_obj(name, me)
        for poly in me.polygons:
            poly.use_smooth = True
        if self.kind == 'dome':
            mark_round(ob)
        return ob


def mark_round(ob):
    """Tag every face of a part as round: Kit._join keeps its edges smooth whatever the auto-smooth angle."""
    me = ob.data
    a = me.attributes.get('round') or me.attributes.new('round', 'BOOLEAN', 'FACE')
    for d in a.data:
        d.value = True
    return ob


def mark_cavity(ob):
    """Tag a part as a cavity seen from inside (a dark tunnel behind an opening): its faces point into it on
    purpose, so check_orientation leaves it alone. The tag is dropped before export."""
    me = ob.data
    a = me.attributes.get('cavity') or me.attributes.new('cavity', 'BOOLEAN', 'FACE')
    for d in a.data:
        d.value = True
    return ob


def smooth_round(ob):
    """Clear the sharp edges that smooth-by-angle put on faces tagged by mark_round, then drop the tag."""
    me = ob.data
    tag = me.attributes.get('round')
    if tag is None:
        return
    sharp = me.attributes.get('sharp_edge')
    if sharp is not None:
        for p, t in zip(me.polygons, tag.data):
            if t.value:
                for li in p.loop_indices:
                    sharp.data[me.loops[li].edge_index].value = False
    me.attributes.remove(me.attributes['round'])


# ------------------------------------------------------------------------------------------------
# Tracks: belt path round the wheels, links instanced along it
# ------------------------------------------------------------------------------------------------
def belt_loop(circles, sag=0.0, arc_step=math.radians(5), seg_step=0.06):
    """Closed polyline of a belt wrapped clockwise (y forward, z up) round circles (y, z, r) given in loop order
    (top run toward the front, down round the sprocket, bottom run backward, up round the idler). Straight top
    runs sag by `sag` metres per metre of span."""
    n = len(circles)
    al = []
    for i in range(n):
        (ya, za, ra), (yb, zb, rb) = circles[i], circles[(i + 1) % n]
        dy, dz = yb - ya, zb - za
        d = math.hypot(dy, dz)
        al.append(math.atan2(dz, dy) + math.acos(max(-1.0, min(1.0, (ra - rb) / d))))
    pts = []
    for i in range(n):
        y, z, r = circles[i]
        a_in, a_out = al[i - 1], al[i]
        sweep = (a_in - a_out) % TAU
        if sweep > TAU - 1e-3:
            sweep = 0.0
        m = max(1, int(sweep / arc_step))
        for k in range(m + 1):
            a = a_in - sweep * k / m
            pts.append((y + r * math.cos(a), z + r * math.sin(a)))
        yn, zn, rn = circles[(i + 1) % n]
        p0 = (y + r * math.cos(a_out), z + r * math.sin(a_out))
        p1 = (yn + rn * math.cos(a_out), zn + rn * math.sin(a_out))
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        steps = max(1, int(L / seg_step))
        top = (p1[0] - p0[0]) > 0.7 * L
        for k in range(1, steps):
            u = k / steps
            dz = sag * L * 4 * u * (1 - u) if top else 0.0
            pts.append((p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u - dz))
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 1e-4:
            out.append(p)
    if math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 1e-4:
        out.pop()
    return out


class Path:
    """Arc-length parametrised closed polyline in the y-z plane."""

    def __init__(self, pts):
        self.p = [V((0, y, z)) for y, z in pts]
        self.s = [0.0]
        for a, b in zip(self.p, self.p[1:] + self.p[:1]):
            self.s.append(self.s[-1] + (b - a).length)
        self.length = self.s[-1]

    def at(self, s):
        s %= self.length
        lo, hi = 0, len(self.s) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if self.s[mid] <= s:
                lo = mid
            else:
                hi = mid
        a = self.p[lo]
        b = self.p[(lo + 1) % len(self.p)]
        seg = self.s[lo + 1] - self.s[lo]
        return a.lerp(b, (s - self.s[lo]) / seg if seg > 0 else 0)


def link_frames(path, x, pitch_target):
    """Matrices of the links (local X across, Y along the pitch, Z toward the wheels) at rest."""
    n = max(8, int(round(path.length / pitch_target)))
    pitch = path.length / n
    mats = []
    for i in range(n):
        a = path.at(i * pitch)
        b = path.at((i + 1) * pitch)
        t = (b - a).normalized()
        nin = V((0, t.z, -t.y))
        xa = t.cross(nin)
        m = Matrix((
            (xa.x, t.x, nin.x, x),
            (xa.y, t.y, nin.y, (a.y + b.y) / 2),
            (xa.z, t.z, nin.z, (a.z + b.z) / 2),
            (0, 0, 0, 1)))
        mats.append(m)
    return mats, pitch


def link_bm(bm, m, pitch, width, thick, horn=(0.04, 0.06), grouser=0.012, horn_gap=0.0):
    """One track link into bmesh `bm` with matrix m. The shoe is an extruded 8-point profile (rounded hinge
    ends, a transverse grouser on the outside); a centre guide horn on the inside (two horns if horn_gap)."""
    p = pitch
    t = thick / 2
    prof = [(-0.455 * p, t), (0.455 * p, t), (0.5 * p, 0.0), (0.455 * p, -t), (0.17 * p, -t - grouser),
            (-0.17 * p, -t - grouser), (-0.455 * p, -t), (-0.5 * p, 0.0)]
    hw = width / 2

    def ring(xv):
        return [bm.verts.new(m @ V((xv, y, z))) for y, z in prof]
    r0, r1 = ring(-hw), ring(hw)
    k = len(prof)
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    hwid, hh = horn
    if hh > 0:
        centres = [0.0] if not horn_gap else [-horn_gap / 2, horn_gap / 2]
        for cx in centres:
            hp = [(-0.3 * p, t - 0.002), (0.3 * p, t - 0.002), (0.14 * p, t + hh), (-0.14 * p, t + hh)]
            a = [bm.verts.new(m @ V((cx - hwid / 2, y, z))) for y, z in hp]
            b = [bm.verts.new(m @ V((cx + hwid / 2, y, z))) for y, z in hp]
            bm.faces.new(list(reversed(a)))
            bm.faces.new(b)
            for i in (1, 2, 3):
                j = (i + 1) % 4
                bm.faces.new((a[i], a[j], b[j], b[i]))


def belt_bm(bm, path, x, width, thick, step=0.12):
    """Low-detail track: a closed band of rectangular section following the path (for _lod1)."""
    n = max(12, int(path.length / step))
    rings = []
    for i in range(n):
        s = path.length * i / n
        a = path.at(s - 0.01)
        b = path.at(s + 0.01)
        c = path.at(s)
        t = (b - a).normalized()
        nin = V((0, t.z, -t.y))
        ring = [bm.verts.new(c + V((x + dx, 0, 0)) + nin * dz) for dx, dz in
                ((-width / 2, thick / 2), (width / 2, thick / 2), (width / 2, -thick / 2), (-width / 2, -thick / 2))]
        rings.append(ring)
    for i in range(n):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))


# ------------------------------------------------------------------------------------------------
# Running gear parts (built at the origin, axle along X; the caller sets the location)
# ------------------------------------------------------------------------------------------------
def disc_wheel(name, r, w, x_in, segs=16, tyre=0.03, hub=True, rim=0.0):
    """One road-wheel disc from x_in (inner face) to x_in + w (outer face, +X), rubber tyre of radial
    thickness `tyre` (0: steel-tyred), a dished disc with a hub boss and cap on the outer face (hub=True) or a
    plain disc. Returns (rubber_object_or_None, disc_object)."""
    a, b = x_in, x_in + w
    rr = r - tyre
    rub = None
    if tyre > 0:
        rub = revolve(name + '_tyre', [(a, rr), (a + 0.008, r), (b - 0.008, r), (b, rr)], segs=segs, axis='X', closed=False)
        rim_r = rr + 0.004
    else:
        rim_r = r
    if hub:
        prof = [(a + 0.002, 0), (a + 0.002, rim_r), (b - 0.002, rim_r), (b - 0.016, r * 0.5), (b + 0.016, r * 0.27),
                (b + 0.022, 0)]
    else:
        prof = [(a + 0.002, 0), (a + 0.002, rim_r), (b - 0.002, rim_r), (b - 0.002, 0)]
    disc = revolve(name + '_disc', prof, segs=segs, axis='X', closed=False)
    return rub, disc


def sprocket_ring(name, rp, teeth, w, x_in, tip=0.005, root=0.032, inner=0.085, caps=(True, True), bore=False):
    """Toothed sprocket ring (prism of the toothed outline bridged to an inner circle), axle along X. bore=True also
    builds the ring's inner wall (needed where no hub or drum covers it)."""
    T = TAU / teeth
    outline = []
    for i in range(teeth):
        c = i * T
        for rad, da in ((rp - root, -0.40), (rp + tip, -0.13), (rp + tip, 0.13), (rp - root, 0.40)):
            outline.append((rad, c + da * T))
    ri = rp - inner
    bm = bmesh.new()
    rings = []
    for xv in (x_in, x_in + w):
        o = [bm.verts.new((xv, rad * math.cos(a), rad * math.sin(a))) for rad, a in outline]
        ii = [bm.verts.new((xv, ri * math.cos(a), ri * math.sin(a))) for rad, a in outline]
        rings.append((o, ii))
    n = len(outline)
    (o0, i0), (o1, i1) = rings
    for k in range(n):
        j = (k + 1) % n
        if caps[0]:
            bm.faces.new((o0[k], o0[j], i0[j], i0[k]))
        if caps[1]:
            bm.faces.new((o1[j], o1[k], i1[k], i1[j]))
        bm.faces.new((o0[j], o0[k], o1[k], o1[j]))
        if bore:
            bm.faces.new((i0[k], i0[j], i1[j], i1[k]))
    return _obj(name, bm)


def leaf_spring(name, centre, length, leaves=5, leaf_t=0.01, width=0.06, camber=0.05, segs=4):
    """Leaf-spring pack in the y-z plane clamped at `centre`: the main leaf spans `length`, shorter leaves are
    stacked under it following the same curve (z = camber * (2y/length)^2, so camber < 0 droops the ends)."""
    c = V(centre)
    bm = bmesh.new()
    for k in range(leaves):
        L = length * (1 - 0.16 * k)
        rings = []
        for i in range(segs + 1):
            u = -1 + 2 * i / segs
            y = u * L / 2
            z = camber * (2 * y / length) ** 2 - k * leaf_t
            ring = [bm.verts.new(c + V((dx, y, z + dz))) for dx, dz in
                    ((-width / 2, 0), (width / 2, 0), (width / 2, -leaf_t * 1.02), (-width / 2, -leaf_t * 1.02))]
            rings.append(ring)
        for r0, r1 in zip(rings, rings[1:]):
            for q in range(4):
                j = (q + 1) % 4
                bm.faces.new((r0[q], r0[j], r1[j], r1[q]))
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    return _obj(name, bm)


def segment_prism(name, centre, r, a0, a1, width, axis='X', segs=10):
    """Solid circular segment (a D-shaped block, e.g. a cylindrical gun mantlet): arc from a0 to a1 closed by
    its chord, extruded `width` along the axis. Angles are measured from +Y toward +Z for axis X."""
    pts = [(r * math.cos(a0 + (a1 - a0) * i / segs), r * math.sin(a0 + (a1 - a0) * i / segs)) for i in range(segs + 1)]
    c = V(centre)
    if axis == 'X':
        ob = prism(name, [(c.y + y, c.z + z) for y, z in pts], c.x - width / 2, c.x + width / 2, 'X')
    else:
        raise ValueError(axis)
    return ob


# ------------------------------------------------------------------------------------------------
# Small fittings
# ------------------------------------------------------------------------------------------------
def hinge(k, p0, p1, r=0.016, group='hull', lod=0):
    """Hinge knuckle along p0 -> p1 with leaves."""
    k.add(rod('hinge', p0, p1, r, segs=8), 'paint', group=group)


def headlight(k, pos, r=0.085, depth=0.13, facing=(0, 1, 0), cover=True, group='hull'):
    """Bosch-style headlight on a bracket: shell, rim, lens, optional blackout slit cover."""
    f = V(facing).normalized()
    p = V(pos)
    q = f.to_track_quat('Y', 'Z')
    prof = [(-depth, 0), (-depth, r * 0.45), (-depth * 0.45, r * 0.92), (0, r), (0.012, r * 1.04), (0.012, 0)]
    shell = revolve('lamp', prof, segs=12, axis='Y', closed=False)
    shell.rotation_euler = q.to_euler()
    shell.location = p
    k.add(shell, 'paint', group=group)
    lens = cyl('lens', r * 0.92, 0.01, (0, 0.012, 0), axis='Y', segs=12)
    lens.rotation_euler = q.to_euler()
    lens.location = p + f * 0.012
    k.add(lens, 'glass', group=group)
    if cover:
        hood = arc_strip('hood', (0, 0, 0), r * 1.06, math.radians(20), math.radians(160), 0.035, 0.005, axis='Y', segs=5)
        hood.rotation_euler = q.to_euler()
        hood.location = p + f * 0.01
        k.add(hood, 'paint', group=group)
    k.add(rod('lamp_stem', p - f * depth * 0.6, p - f * depth * 0.6 - V((0, 0, r + 0.06)), 0.012, segs=6), 'paint', group=group)


def vision_slit(k, origin, u, v, w, h, n=None, depth=0.02, frame=0.03, group='hull', cover=True):
    """Armoured vision port: a raised frame plate with a dark slit and an upper protective lip."""
    o, u, v = V(origin), V(u).normalized(), V(v).normalized()
    n = u.cross(v) if n is None else V(n).normalized()
    k.add(plate('vp_frame', rect(w + 2 * frame, h + 2 * frame, chamfer=0.01), o + n * 0.018, u, v, 0.022), 'paint', group=group)
    k.add(plate('vp_slit', rect(w, h), o + n * 0.0185, u, v, 0.005), 'dark', group=group)
    if cover:
        k.add(plate('vp_lip', rect(w + 2 * frame, 0.018), o + n * 0.04 + v * (h / 2 + frame * 0.6), u, n, 0.012), 'paint', group=group)


def tool_shovel(k, base, along=(0, 1, 0), up=(0, 0, 1), group='hull'):
    """Long-handled shovel lying on a deck/fender, with two clamps."""
    b, a, z = V(base), V(along).normalized(), V(up).normalized()
    k.add(rod('shovel_handle', b, b + a * 0.78, 0.017, segs=8), 'wood', group=group)
    s = b + a * 0.78
    side = a.cross(z)
    blade = plate('shovel_blade', [(-0.095, 0), (0.095, 0), (0.1, 0.2), (0.06, 0.28), (0, 0.3), (-0.06, 0.28), (-0.1, 0.2)],
                  s + z * 0.008, side, a, 0.004)
    k.add(blade, 'steel', group=group)
    k.add(rod('shovel_grip', b - side * 0.06, b + side * 0.06, 0.014, segs=6), 'wood', group=group)
    for t in (0.2, 0.62):
        clamp(k, b + a * t, a, z, 0.05, group=group)


def tool_axe(k, base, along=(0, 1, 0), up=(0, 0, 1), group='hull', flip=False):
    """Felling axe lying flat; flip puts the blade on the other side of the handle."""
    b, a, z = V(base), V(along).normalized(), V(up).normalized()
    side = a.cross(z) * (-1 if flip else 1)
    k.add(rod('axe_handle', b, b + a * 0.72, 0.016, segs=8), 'wood', group=group)
    h = b + a * 0.66
    k.add(plate('axe_head', [(-0.035, -0.03), (0.03, -0.03), (0.03, 0.0), (0.11, 0.04), (0.12, -0.09), (0.04, -0.06), (-0.035, -0.06)],
                h + z * 0.02 + a * 0.02, side, a, 0.03, bev=0.003), 'steel', group=group)
    for t in (0.15, 0.5):
        clamp(k, b + a * t, a, z, 0.045, group=group)


def tool_crowbar(k, base, along=(0, 1, 0), up=(0, 0, 1), length=1.2, group='hull'):
    b, a, z = V(base), V(along).normalized(), V(up).normalized()
    k.add(rod('crowbar', b, b + a * length, 0.014, segs=6), 'steel', group=group)
    k.add(rod('crowbar_claw', b + a * length, b + a * (length + 0.06) - z * 0.05, 0.012, segs=6), 'steel', group=group)
    for t in (0.2, length - 0.25):
        clamp(k, b + a * t, a, z, 0.04, group=group)


def tool_sledge(k, base, along=(0, 1, 0), up=(0, 0, 1), group='hull'):
    b, a, z = V(base), V(along).normalized(), V(up).normalized()
    side = a.cross(z)
    k.add(rod('sledge_handle', b, b + a * 0.8, 0.016, segs=8), 'wood', group=group)
    head = rod('sledge_head', b + a * 0.82 - side * 0.09, b + a * 0.82 + side * 0.09, 0.032, segs=8)
    k.add(head, 'steel', group=group)
    for t in (0.2, 0.55):
        clamp(k, b + a * t, a, z, 0.045, group=group)


def tool_jack(k, base, up=(0, 0, 1), along=(1, 0, 0), group='hull'):
    """Screw jack lying on its side in two brackets."""
    b, a, z = V(base), V(along).normalized(), V(up).normalized()
    side = a.cross(z)
    body = revolve('jack', [(0, 0), (0, 0.075), (0.04, 0.075), (0.05, 0.05), (0.26, 0.042), (0.28, 0.03), (0.36, 0.022), (0.38, 0.035), (0.4, 0.035), (0.4, 0)], segs=12, axis='X', closed=False)
    body.rotation_euler = a.to_track_quat('X', 'Z').to_euler()
    body.location = b + z * 0.08
    k.add(body, 'paint', group=group)
    for t in (0.06, 0.32):
        clamp(k, b + a * t, a, z, 0.08, group=group)
    _ = side


def clamp(k, p, along, up, h, group='hull'):
    """Tool clamp: a bent strap over the tool plus a base block."""
    a, z = V(along).normalized(), V(up).normalized()
    side = a.cross(z)
    p = V(p)
    strap = arc_strip('clamp', (0, 0, 0), h * 0.55, 0, math.pi, 0.022, 0.004, axis='Y', segs=3)
    k.add(strap, 'paint', group=group, xform=(p + z * h * 0.45, a, z))
    _ = side


def tow_hook(k, pos, facing=(0, 1, 0), group='hull', size=1.0):
    """Forged tow hook standing on the hull (front or rear): a bolted mounting block, a round shank coming out of
    it along `facing` and curving forward and up into an open J hook whose tip points up, leaving a mouth between
    the tip and the block for a tow cable eye, drawn in the vertical plane of `facing`."""
    f = V(facing).normalized()
    up = V((0, 0, 1))
    f = (f - up * f.dot(up)).normalized()
    side = f.cross(up)
    p = V(pos)
    s = size
    k.add(box('hook_block', (0.13 * s, 0.07 * s, 0.12 * s), (0, 0, 0), bev=0.008), 'paint', group=group, xform=(p - f * 0.02 * s, f, up))
    bolts = k.bolts_for(group)
    for dx, dz in ((-0.042, 0.038), (0.042, -0.038)):
        bolts.add(p + f * 0.015 * s + side * dx * s + up * dz * s, f, r=0.011 * s)
    # centre line in the (f, up) plane: shank out of the block, then an arc round a centre above its end
    R = 0.05 * s
    shank = [(0.012 * s, -0.012 * s), (0.05 * s, -0.012 * s)]
    cx, cz = 0.05 * s, -0.012 * s + R
    arc = [(cx + R * math.sin(math.radians(a)), cz - R * math.cos(math.radians(a))) for a in range(20, 161, 20)]
    pts = [p + f * a + up * b for a, b in shank + arc]
    k.add(mark_round(sweep('hook', pts, 0.017 * s, segs=6)), 'steel', group=group)


def lifting_eye(k, pos, n=(0, 0, 1), group='hull'):
    """Welded lifting eye: a half ring of round bar standing on the plate (ends sunk into it), capped."""
    p = V(pos)
    e = mark_round(torus_arc('eye', 0.03, 0.009, math.radians(-8), math.radians(188), (0, 0, 0), segs=6, tube=4))
    k.add(e, 'paint', group=group, xform=(p, V((0, 1, 0)), V(n), True))


def stowage_box(k, centre, size, lid=True, group='hull', straps=2):
    """Riveted sheet-steel stowage box with a lid lip, hinges and hasps."""
    c = V(centre)
    sx, sy, sz = size
    k.add(box('box', size, c, bev=0.008), 'paint', group=group)
    if lid:
        k.add(box('box_lid', (sx + 0.016, sy + 0.016, 0.03), c + V((0, 0, sz / 2 - 0.012)), bev=0.006), 'paint', group=group)
        for t in (-0.3, 0.3):
            k.add(box('hasp', (0.008, 0.03, 0.05), c + V((sx / 2 + 0.009, t * sy, sz / 2 - 0.04)), bev=0.002), 'steel', group=group)
    for i in range(straps):
        y = c.y + (i - (straps - 1) / 2) * sy * 0.5
        k.rivets.add(c + V((sx / 2, y - c.y, -sz / 2 + 0.03)), (1, 0, 0))


def antenna_mount(k, pos, mast=0.0, group='hull'):
    """Insulated antenna base (and a mast if mast > 0)."""
    p = V(pos)
    k.add(cyl('ant_base', 0.045, 0.06, p + V((0, 0, 0.03)), axis='Z', segs=10, bev=0.005), 'paint', group=group)
    k.add(cyl('ant_insul', 0.025, 0.07, p + V((0, 0, 0.095)), axis='Z', segs=8), 'dark', group=group)
    if mast > 0:
        k.add(rod('ant_mast', p + V((0, 0, 0.13)), p + V((0, 0, 0.13 + mast)), 0.006, segs=5), 'steel', group=group)


def periscope_simple(k, base, h=0.12, w=0.1, group='turret'):
    """Fixed periscope head: armoured box with a dark window facing forward and a rain guard."""
    b = V(base)
    k.add(box('peri', (w, w * 0.9, h), b + V((0, 0, h / 2)), bev=0.008), 'paint', group=group)
    k.add(box('peri_win', (w * 0.75, 0.006, h * 0.35), b + V((0, w * 0.45, h * 0.6)), bev=0), 'glass', group=group)
    k.add(box('peri_guard', (w * 1.05, 0.05, 0.008), b + V((0, w * 0.46 + 0.02, h * 0.84)), bev=0.002), 'paint', group=group)


def periscope_gundlach(k, base, group='turret'):
    """Gundlach wz. 34 rotating periscope: round base ring on the roof, low rotating hood carrying the head with
    a forward window and a small rear window (the reversing prism let the commander look backward)."""
    b = V(base)
    k.add(cyl('gp_ring', 0.125, 0.035, b + V((0, 0, 0.0175)), axis='Z', segs=20, bev=0.006), 'paint', group=group)
    for i in range(8):
        a = TAU * (i + 0.5) / 8
        k.rivets_for(group).add(b + V((0.105 * math.cos(a), 0.105 * math.sin(a), 0.035)), (0, 0, 1), r=0.007)
    hood = revolve('gp_hood', [(0.035, 0), (0.035, 0.095), (0.075, 0.09), (0.09, 0.075), (0.095, 0.0)], segs=18, axis='Z', closed=False)
    hood.location = b
    k.add(hood, 'paint', group=group)
    k.add(box('gp_head', (0.11, 0.13, 0.075), b + V((0, 0.01, 0.115)), bev=0.012), 'paint', group=group)
    k.add(box('gp_win', (0.085, 0.006, 0.035), b + V((0, 0.0765, 0.118)), bev=0), 'glass', group=group)
    k.add(box('gp_win_r', (0.055, 0.006, 0.026), b + V((0, -0.0565, 0.112)), bev=0), 'glass', group=group)
    k.add(box('gp_guard', (0.12, 0.045, 0.007), b + V((0, 0.085, 0.152)), bev=0.002), 'paint', group=group)


def slat_bar(name, w, chord, t, angle):
    """A louvre slat: a thin bar across local X, `chord` wide, tilted by `angle` about X, open at the ends (they
    sit in the grille frame)."""
    ca, sa = math.cos(angle), math.sin(angle)
    sec = [(-chord / 2, -t / 2), (chord / 2, -t / 2), (chord / 2, t / 2), (-chord / 2, t / 2)]
    sec = [(y * ca - z * sa, y * sa + z * ca) for y, z in sec]
    bm = bmesh.new()
    a = [bm.verts.new((-w / 2, y, z)) for y, z in sec]
    b = [bm.verts.new((w / 2, y, z)) for y, z in sec]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((a[i], a[j], b[j], b[i]))
    ob = _obj(name, bm)
    return ob


def louvre_grille(k, centre, size, n, normal=(0, 0, 1), along=(0, 1, 0), tilt=40, group='hull', depth=0.04):
    """Armoured louvre grille (air intakes / outlets): a raised frame round a dark opening and thin slats set at
    `tilt` inside it, each one overlapping the next in plan view so no shot or splinter goes straight in. The slats
    stay below the frame's top edge (no sawtooth sticking out); `n` is a minimum, more slats are used when the
    frame is too shallow for the overlap at that tilt."""
    c, nz, ay = V(centre), V(normal).normalized(), V(along).normalized()
    ax = ay.cross(nz)
    w, l = size
    fw = 0.04
    for sx in (-1, 1):
        k.add(plate('grille_frame_s', rect(fw, l + 2 * fw), c + ax * sx * (w / 2 + fw / 2) + nz * depth, ax, ay, depth + 0.006, bev=0.003),
              'paint', group=group)
        # retaining flange over the slat ends: from a low angle the stepped slat ends against the frame read as a
        # sawtooth, so a 25 mm lip covers them (as the bolted cover strips of real grilles do)
        k.add(plate('grille_lip', rect(fw * 0.5 + 0.025, l), c + ax * sx * (w / 2 - 0.0125 + fw * 0.25) + nz * (depth + 0.004), ax, ay, 0.014),
              'paint', group=group)
    for sy in (-1, 1):
        k.add(plate('grille_frame_e', rect(w, fw), c + ay * sy * (l / 2 + fw / 2) + nz * depth, ax, ay, depth + 0.006, bev=0.003),
              'paint', group=group)
    k.add(plate('grille_hole', rect(w + 0.004, l + 0.004), c + nz * 0.0015, ax, ay, 0.003), 'dark', group=group)
    th = math.radians(abs(tilt))
    rise = depth - 0.006                       # slat height inside the frame
    chord = rise / math.sin(th)
    n = max(n, int(math.ceil(l / (chord * math.cos(th) / 1.05))))
    pitch = l / n
    sg = 1 if tilt >= 0 else -1
    for i in range(n):
        y = -l / 2 + pitch * (i + 0.5)
        # slats run into the side frames, so their open ends are hidden inside them
        k.add(slat_bar('slat', w + fw, chord, 0.006, sg * th), 'paint', group=group, xform=(c + ay * y + nz * (0.003 + rise / 2), ay, nz))
    # a stiffening bar across the middle of wide grilles
    if w > 0.6:
        k.add(plate('grille_bar', rect(0.03, l), c + nz * (depth - 0.004), ax, ay, depth - 0.006), 'paint', group=group)


# ------------------------------------------------------------------------------------------------
# Larger assemblies shared between tanks
# ------------------------------------------------------------------------------------------------
def barrel_profile(length, r_tube, r_muzzle=None, sleeve=(0.0, 0.0), start=0.1, brake=None, bore=None, swell=0.005):
    """Lathe profile (pos, radius) for a gun barrel along the bore from `start` (inside the mantlet) to `length`
    (the muzzle, measured from the trunnion): an optional recoil sleeve (length, radius), a tapered tube, a
    slight muzzle swell or a muzzle brake (length, radius), and a bore recess of radius `bore`."""
    r_muzzle = r_muzzle or r_tube * 0.8
    bore = bore or r_muzzle * 0.5
    sl, sr = sleeve
    prof = [(start, 0)]
    x = start
    if sl > 0:
        prof += [(start, sr), (start + sl, sr), (start + sl + 0.02, (sr + r_tube) / 2)]
        x = start + sl + 0.04
    else:
        prof.append((start, r_tube))
    prof.append((x, r_tube))
    if brake:
        bl, br = brake
        prof += [(length - bl - 0.01, r_muzzle), (length - bl, br), (length, br)]
    else:
        prof += [(length - 0.08, r_muzzle), (length - 0.065, r_muzzle + swell), (length, r_muzzle + swell)]
    prof += [(length, bore), (length - 0.09, bore), (length - 0.09, 0)]
    return prof


def hatch(k, f, a, b, w, h, hinge_side='top', t=0.03, lift=0.0, group='hull', rivet=True, handle=True, chamfer=0.03):
    """Armoured hatch on Frame f centred at (a, b), w x h, standing `lift` proud of the frame plane: the plate, two
    hinge knuckles on the given side ('top', 'bottom', 'left', 'right' in frame terms), a grab handle on the
    opposite side and rivets round its border."""
    top = lift + t * 0.5
    k.add(f.plate('hatch', rect(w, h, a, b, chamfer=chamfer), t, h=top, bev=0.004), 'paint', group=group)
    if rivet:
        k.rivets_for(group).outline(f, rect(w, h, a, b, chamfer=chamfer), spacing=0.1, inset=0.022, h=top)
    hz = top + 0.006
    if hinge_side in ('top', 'bottom'):
        sg = 1 if hinge_side == 'top' else -1
        e = b + sg * (h / 2 + 0.01)
        for da in (-w * 0.3, w * 0.3):
            k.add(rod('hinge', f.p(a + da - 0.045, e, hz), f.p(a + da + 0.045, e, hz), 0.015), 'paint', group=group)
        if handle:
            g = b - sg * (h / 2 - 0.07)
            k.add(rod('handle', f.p(a - 0.07, g, hz + 0.01), f.p(a + 0.07, g, hz + 0.01), 0.007), 'steel', group=group)
    else:
        sg = 1 if hinge_side == 'right' else -1
        e = a + sg * (w / 2 + 0.01)
        for db in (-h * 0.3, h * 0.3):
            k.add(rod('hinge', f.p(e, b + db - 0.045, hz), f.p(e, b + db + 0.045, hz), 0.015), 'paint', group=group)
        if handle:
            g = a - sg * (w / 2 - 0.06)
            k.add(rod('handle', f.p(g, b - 0.07, hz + 0.01), f.p(g, b + 0.07, hz + 0.01), 0.007), 'steel', group=group)


def muffler(k, centre, length, r, axis=(0, 1, 0), shield=True, slots=5, pipes=(), group='hull'):
    """Exhaust silencer lying along `axis`: a drum with dished ends, an optional perforated heat shield over the
    top, two saddle brackets under it, exhaust pipes given as point lists, and a LOD1 stand-in."""
    c, ax = V(centre), V(axis).normalized()
    up = V((0, 0, 1))
    hl = length / 2
    body = revolve('silencer', [(-hl, 0), (-hl, r * 0.72), (-hl + 0.02, r), (hl - 0.02, r), (hl, r * 0.72), (hl, 0)],
                   segs=16, axis='Y', closed=False)
    k.add(body, 'dark', group=group, xform=(c, ax, up))
    if shield:
        sh = arc_strip('shield', (0, 0, 0), r + 0.027, math.radians(-15), math.radians(195), length + 0.02, 0.004, axis='Y', segs=12)
        k.add(sh, 'paint', group=group, xform=(c, ax, up))
        side = ax.cross(up)
        for i in range(slots):
            for ang in (55, 125):
                ar = math.radians(ang)
                radial = side * math.cos(ar) + up * math.sin(ar)
                p = c + ax * (-hl + 0.08 + i * (length - 0.16) / max(1, slots - 1)) + radial * (r + 0.028)
                k.add(box('slot', (0.025, 0.06, 0.004), (0, 0, 0)), 'dark', group=group, xform=(p, ax, radial))
    for t in (-hl + 0.1, hl - 0.1):
        k.add(box('silencer_saddle', (2 * r, 0.04, 0.05), (0, 0, 0), bev=0.004), 'paint', group=group,
              xform=(c + ax * t - up * (r + 0.005), ax, up))
    for pts in pipes:
        for p0, p1 in zip(pts, pts[1:]):
            k.add(rod('exhaust', p0, p1, 0.032, segs=10), 'dark', group=group)
    k.add(revolve('silencer_l', [(-hl, r + 0.01), (hl, r + 0.01)], segs=8, axis='Y', closed=False), 'paint', group=group, lod=1,
          xform=(c, ax, up))


def vickers_unit(k, xt, yu, hull_x, z_wheel, bogie_dy=0.36, wheel_dy=0.16, spring_z=0.505, spring_len=0.82, camber=-0.165, leaves=4):
    """Vickers 6-ton suspension unit (7TP, Vickers E, T-26) at track centre x = xt and unit centre y = yu: a
    bracket on the hull side (x = hull_x) carrying a quarter-elliptic leaf-spring pack whose ends bear, through
    shackles, on two bogies; each bogie is a beam between two twin-wheel axles at yu +- bogie_dy +- wheel_dy.
    The wheels themselves are spinners (Kit.running_gear)."""
    s = 1 if xt > 0 else -1
    hx = abs(hull_x)
    w = abs(xt) + 0.03 - hx
    k.add(box('susp_bracket', (w, 0.2, 0.11), (s * (hx + w / 2), yu, spring_z - 0.095), bev=0.012), 'paint')
    k.add(box('susp_web', (0.03, 0.34, 0.2), (s * (hx + 0.015), yu, spring_z - 0.085)), 'paint')
    k.add(leaf_spring('spring', (xt, yu, spring_z), spring_len, leaves=leaves, leaf_t=0.014, width=0.056, camber=camber), 'paint')
    k.add(box('spring_clamp', (0.085, 0.13, 0.085), (xt, yu, spring_z - 0.035)), 'paint')
    for dy in (-0.05, 0.05):
        k.add(rod('ubolt', (xt - 0.04, yu + dy, spring_z + 0.005), (xt + 0.04, yu + dy, spring_z + 0.005), 0.008, segs=5), 'steel')
    for sg in (1, -1):
        yb = yu + sg * bogie_dy
        k.add(box('bogie_beam', (0.03, 2 * wheel_dy + 0.06, 0.06), (xt, yb, z_wheel)), 'paint')
        k.add(cyl('bogie_boss', 0.042, 0.065, (xt, yb, z_wheel + 0.067), axis='X', segs=7), 'paint')
        ye = yu + sg * (spring_len / 2 - 0.02)
        k.add(box('shackle', (0.05, 0.035, 0.1), (xt, (yb + ye) / 2, z_wheel + 0.112)), 'steel')
        k.add(rod('bogie_arm', (xt, yu + sg * 0.06, spring_z - 0.125), (xt, yb, z_wheel + 0.072), 0.024, segs=7), 'paint')


def swing_arm(k, pivot, hub, width=0.06, thick=0.05, boss=0.055, group='hull'):
    """Trailing or leading road-wheel arm (torsion-bar or spring sprung) from a hull pivot to a wheel hub, both
    on the same x: the arm beam, a pivot boss on the hull side and a hub boss (the wheel spinner sits on it)."""
    p, h = V(pivot), V(hub)
    d = h - p
    L = d.length
    along = d / L
    up = V((1, 0, 0)).cross(along)
    k.add(box('swing_arm', (width, L, thick), (0, 0, 0), bev=0.008), 'paint', group=group, xform=((p + h) / 2, along, up))
    k.add(cyl('arm_pivot', boss, width + 0.04, p, axis='X', segs=10), 'paint', group=group)
    k.add(cyl('arm_hub', boss * 0.8, width + 0.02, h, axis='X', segs=10), 'paint', group=group)


# ------------------------------------------------------------------------------------------------
# Weathering: a vertex-colour multiplier (the game keeps it under the camouflage scheme)
# ------------------------------------------------------------------------------------------------
MUD = (0.6, 0.51, 0.37)       # linear multiplier for caked mud low on the hull and on the running gear
DUST = (0.93, 0.9, 0.84)      # dust settled on upward-facing surfaces
SHADE = 0.78                  # downward-facing surfaces (under the guards, belly): cheap occlusion


def _mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def apply_dirt(ob, mode='height', lo=0.25, hi=1.15, radius=1.0):
    """Bake a weathering multiplier into a colour attribute 'Col' (exported as COLOR_0).
    mode 'height': mud rising from the ground (world z between lo and hi), dust on top faces, shade under.
    mode 'radial': spinning parts (mud toward the rim, from the object's local X axis).
    mode 'link': track links (mud on the outer face, clean running surfaces inside)."""
    me = ob.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    attr = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
    mw = ob.matrix_world if mode == 'height' else Matrix.Identity(4)
    rot = mw.to_3x3()
    for p in me.polygons:
        n = (rot @ p.normal).normalized()
        for li in p.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            if mode == 'height':
                f = max(0.0, min(1.0, (co.z - lo) / (hi - lo)))
                f = f * f * (3 - 2 * f)
                c = _mix(MUD, (1, 1, 1), f)
                if n.z > 0.6:
                    c = tuple(c[i] * DUST[i] for i in range(3))
                elif n.z < -0.5:
                    c = tuple(v * SHADE for v in c)
            elif mode == 'radial':
                r = math.hypot(co.y, co.z) / max(radius, 1e-3)
                c = _mix((0.86, 0.8, 0.7), MUD, max(0.0, min(1.0, (r - 0.3) / 0.7)))
            else:
                c = MUD if co.z < -0.004 else (0.95, 0.93, 0.9)
            attr.data[li].color = (c[0], c[1], c[2], 1.0)
    me.color_attributes.active_color = attr


# ------------------------------------------------------------------------------------------------
# Orientation check: every part of the exported meshes must face outward
# ------------------------------------------------------------------------------------------------
def check_orientation(objs):
    """Splits each mesh into connected parts and returns a line for every part that faces inward: the signed
    volume of the part about its own centre (area-weighted normals against the direction from the centre) must be
    positive. That is exact for closed parts and holds for open ones that wrap round their centre (tyre treads,
    drums, lamp shells, ring sections); open sheets (flat or dished discs, whose normals mostly agree) have no
    inside to tell and are left to the backface render pass. The geometry is evaluated with modifiers
    and the object transform, so a mirrored part with unflipped winding is caught too."""
    out = []
    dg = bpy.context.evaluated_depsgraph_get()
    done = set()
    for o in objs:
        if o.data.name in done:
            continue
        done.add(o.data.name)
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        ev.to_mesh_clear()
        bm.transform(o.matrix_world)
        bm.normal_update()
        bm.faces.ensure_lookup_table()
        cav = bm.faces.layers.bool.get('cavity')
        seen = set()
        mats = o.data.materials
        for f0 in bm.faces:
            if f0.index in seen:
                continue
            stack, isl = [f0], []
            seen.add(f0.index)
            while stack:
                f = stack.pop()
                isl.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g.index not in seen:
                            seen.add(g.index)
                            stack.append(g)
            areas = [f.calc_area() for f in isl]
            area = sum(areas)
            if area < 1e-7 or (cav is not None and isl[0][cav]):
                continue
            ctr = sum((f.calc_center_median() * a for f, a in zip(isl, areas)), V((0, 0, 0))) / area
            closed = all(len(e.link_faces) == 2 for f in isl for e in f.edges)
            vol = sum((f.calc_center_median() - ctr).dot(f.normal) * a for f, a in zip(isl, areas)) / 3
            size = max(max(abs((v.co - ctr)[i]) for f in isl for v in f.verts) for i in range(3))
            if not closed:
                flux = sum((f.normal * a for f, a in zip(isl, areas)), V((0, 0, 0))).length
                if abs(vol) < 0.05 * area * size / 3 or flux > 0.5 * area:
                    continue  # an open sheet (flat, dished) has no inside to tell; only wrapped ones are judged
            if vol < 0:
                mi = isl[0].material_index
                m = mats[mi].name if mi < len(mats) and mats[mi] else '?'
                out.append(f'{o.name}: {"closed" if closed else "open"} part, {len(isl)} faces, {m}, at '
                           f'({ctr.x:.2f}, {ctr.y:.2f}, {ctr.z:.2f}), size {size:.3f}')
        bm.free()
    return out


# ------------------------------------------------------------------------------------------------
# Kit: groups of parts, running gear, LOD1, export, report
# ------------------------------------------------------------------------------------------------
class Kit:
    def __init__(self, tid, spec, paint=0x55593a):
        W.reset()
        self.id = tid
        self.spec = spec
        self.mats = make_materials(paint)
        self.parts = {'hull': [], 'turret': [], 'mantlet': [], 'barrel': []}
        self.lod_parts = {'hull': [], 'turret': [], 'gun': []}
        self.spinners = []
        self.tracks = {}
        self.track_link = None
        self.rivets = Rivets()
        self.rivets_turret = Rivets()
        self.rivets_gun = Rivets()
        self.bolts = {g: Rivets(r=0.011, h=0.008, kind='bolt') for g in ('hull', 'turret', 'mantlet')}
        self.hits = []  # (zone, lo, hi) boxes in the Blender frame, world coordinates (hit_box / hit_profile)
        self.turret_origin = V((0, spec['turretForward'], 1.4))
        self.gun_origin = V((0, 0.5, 1.8))
        self.muzzle = V((0, 2.2, 1.8))
        self.mg_muzzle = V((0.2, 1.0, 1.8))
        self.decals = []

    def decal(self, name, f, a, b, w, h, text, lift=0.004):
        """Registration / tactical number plate (decal_<name> material, its own 0..1 UVs)."""
        mname = 'decal_' + name
        if mname not in self.mats:
            self.mats[mname] = image_material(mname, text_image(mname, text))
        ob = decal_quad(mname, f, a, b, w, h, lift)
        W.assign(ob, self.mats[mname])
        self.decals.append(ob)
        return ob

    def rivets_for(self, group):
        return {'hull': self.rivets, 'turret': self.rivets_turret}.get(group, self.rivets_gun)

    def bolts_for(self, group):
        return self.bolts['hull' if group == 'hull' else 'turret' if group == 'turret' else 'mantlet']

    # -- hit boxes (exported as the `hitBoxes` property of the hull and turret nodes) -----------------
    def hit_box(self, zone, lo, hi):
        """An armour hit box from corner lo to corner hi (Blender frame, world). zone 'hull' boxes are split by the
        game into front / side / rear / top by the face that is hit; 'turret' boxes ride on the turret."""
        lo, hi = V(lo), V(hi)
        self.hits.append((zone, V((min(lo.x, hi.x), min(lo.y, hi.y), min(lo.z, hi.z))), V((max(lo.x, hi.x), max(lo.y, hi.y), max(lo.z, hi.z)))))

    def hit_profile(self, zone, prof, x0, x1, boxes=4):
        """Hit boxes for an X-extruded prism (profile in y-z): the profile is cut into slabs at its vertices, each
        slab gets the profile's z range over it, and neighbouring slabs are merged (least added volume first)
        until `boxes` remain."""
        pts = list(prof)

        def zrange(ya, yb):
            zs = [p[1] for p in pts if ya - 1e-9 <= p[0] <= yb + 1e-9]
            for a, b in zip(pts, pts[1:] + pts[:1]):
                for y in (ya, yb):
                    if abs(a[0] - b[0]) > 1e-9 and (a[0] - y) * (b[0] - y) <= 0:
                        zs.append(a[1] + (b[1] - a[1]) * (y - a[0]) / (b[0] - a[0]))
            return min(zs), max(zs)
        ys = sorted(set(round(p[0], 5) for p in pts))
        slabs = [[ya, yb, *zrange(ya, yb)] for ya, yb in zip(ys, ys[1:])]

        def vol(sl):
            return (sl[1] - sl[0]) * (sl[3] - sl[2])
        while len(slabs) > boxes:
            best = None
            for i in range(len(slabs) - 1):
                a, b = slabs[i], slabs[i + 1]
                m = [a[0], b[1], min(a[2], b[2]), max(a[3], b[3])]
                cost = vol(m) - vol(a) - vol(b)
                if best is None or cost < best[0]:
                    best = (cost, i, m)
            _, i, m = best
            slabs[i:i + 2] = [m]
        for ya, yb, zl, zh in slabs:
            self.hit_box(zone, (x0, ya, zl), (x1, yb, zh))

    def mat(self, name):
        if name not in self.mats:
            raise KeyError(name)
        return self.mats[name]

    def add(self, ob, mat, group='hull', lod=0, xform=None):
        """Add an object to a group with a material. lod=0 detail only, 1 LOD1 only, 2 both.
        xform=(pos, along, up[, already_y]) places an object built at the origin with its local Y along `along`
        and local Z along `up` (for fittings)."""
        if xform is not None:
            pos, along, up = V(xform[0]), V(xform[1]).normalized(), V(xform[2]).normalized()
            xa = along.cross(up)
            m = Matrix(((xa.x, along.x, up.x, pos.x), (xa.y, along.y, up.y, pos.y), (xa.z, along.z, up.z, pos.z), (0, 0, 0, 1)))
            ob.matrix_basis = m @ ob.matrix_basis
        W.assign(ob, self.mats[mat] if isinstance(mat, str) else mat)
        if lod in (0, 2):
            self.parts[group].append(ob)
        if lod in (1, 2):
            g = 'gun' if group in ('mantlet', 'barrel') else group
            if lod == 2:
                cp = ob.copy()
                cp.data = ob.data.copy()
                bpy.context.scene.collection.objects.link(cp)
                self.lod_parts[g].append(cp)
            else:
                self.lod_parts[g].append(ob)
        return ob

    # -- running gear ------------------------------------------------------------------------
    def spinner_copy(self, src, name, loc, radius):
        """Another spinning part sharing the mesh of `src` (one glTF mesh, several nodes: the game instances them)."""
        ob = src.copy()
        ob.name = name
        bpy.context.scene.collection.objects.link(ob)
        ob.location = loc
        ob['radius'] = float(radius)
        self.spinners.append(ob)
        return ob

    def spinner(self, name, parts, loc, radius):
        """Join parts built round the origin into one spinning object at `loc`."""
        ob = W.join(name, parts)
        W.shade_smooth(ob, 40)
        ob.location = loc
        ob['radius'] = float(radius)
        self.spinners.append(ob)
        return ob

    def running_gear(self, g):
        """Wheels, sprocket, idler, return rollers, tracks for both sides from a dict:
        track_x, track_w, pitch, thick, horn=(w, h), grouser,
        wheels=[(y, z, r)], wheel_w, wheel_gap, wheel_tyre, wheel_segs,
        sprocket=(y, z, rp, teeth), sprocket_w, sprocket_gap,
        idler=(y, z, r), idler_w, idler_gap,
        rollers=[(y, z, r)], roller_w, roller_gap, sag."""
        t = g['thick']
        tx = g['track_x']
        sp_y, sp_z, sp_rp, sp_n = g['sprocket']
        id_y, id_z, id_r = g['idler']
        circles = [(id_y, id_z, id_r + t / 2)]
        circles += [(y, z, r + t / 2) for (y, z, r) in sorted(g['rollers'], key=lambda c: c[0])]
        circles.append((sp_y, sp_z, sp_rp))
        circles += [(y, z, r + t / 2) for (y, z, r) in sorted(g['wheels'], key=lambda c: -c[0])]
        pts = belt_loop(circles, sag=g.get('sag', 0.0))
        path = Path(pts)
        self.track_path = path
        self.track_geom = dict(x=tx, w=g['track_w'], t=t + g.get('grouser', 0.012) + g.get('horn', (0.04, 0.06))[1])
        mats, pitch = link_frames(path, 0.0, g['pitch'])
        self.link_count = len(mats)
        print(f'track: {len(mats)} links per side, pitch {pitch:.4f} m, path {path.length:.3f} m')
        # template link
        bm = bmesh.new()
        link_bm(bm, Matrix.Identity(4), pitch, g['track_w'], t, horn=g.get('horn', (0.04, 0.06)), grouser=g.get('grouser', 0.012),
                horn_gap=g.get('horn_gap', 0.0))
        tl = _obj('track_link', bm)
        W.assign(tl, self.mats['steel'])
        tl.location = (0, 0, 0.6)
        self.track_link = tl
        lodbm = bmesh.new()
        for side, sx in (('L', -1), ('R', 1)):
            x = sx * tx
            # The game lays instances of track_link along this path, so the node is an empty carrying the data
            # (modelled belts here would be triangles nobody draws; _lod1 keeps the simple belts).
            ob = W.empty(f'track_{side}', (x, 0, 0))
            flat = []
            for (y, z) in pts:
                flat += [z, -y]  # game frame: (y_game, z_game) = (z, -y)
            ob['path'] = flat
            ob['x'] = float(x)
            ob['pitch'] = float(pitch)
            ob['links'] = len(mats)
            self.tracks[side] = ob
            belt_bm(lodbm, path, x, g['track_w'], t + g.get('grouser', 0.012))
            # wheels
            seg = g.get('wheel_segs', 16)
            out = 1 if sx > 0 else -1

            def mirror_x(objs):
                if out < 0:
                    for o in objs:
                        o.scale.x = -1
                        W.select_only(o)
                        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
                return objs
            first = None
            for i, (y, z, r) in enumerate(sorted(g['wheels'], key=lambda c: -c[0])):
                if first is None:
                    parts = self._twin(f'w{side}{i}', r, g['wheel_w'], g['wheel_gap'], g.get('wheel_tyre', 0.03), seg, g.get('wheel_detail', True))
                    first = self.spinner(f'wheel_{side}_{i + 1}', mirror_x(parts), (x, y, z), r)
                else:
                    self.spinner_copy(first, f'wheel_{side}_{i + 1}', (x, y, z), r)
            # sprocket: twin toothed rings on a hub
            sw, sgap = g.get('sprocket_w', 0.03), g.get('sprocket_gap', 0.07)
            parts = []
            for s in (-1, 1):
                ring = sprocket_ring(f'spr{side}{s}', sp_rp, sp_n, sw, sgap / 2 if s > 0 else -sgap / 2 - sw, caps=(True, True))
                W.assign(ring, self.mats['paint'])
                parts.append(ring)
            hub = revolve(f'sprhub{side}', [(-sgap / 2 - sw, 0), (-sgap / 2 - sw, sp_rp - 0.07), (sgap / 2 + sw, sp_rp - 0.07),
                                             (sgap / 2 + sw + 0.01, sp_rp * 0.45), (sgap / 2 + sw + 0.05, sp_rp * 0.32),
                                             (sgap / 2 + sw + 0.07, sp_rp * 0.22), (sgap / 2 + sw + 0.07, 0)], segs=14, axis='X', closed=False)
            W.assign(hub, self.mats['paint'])
            parts.append(hub)
            bolts = Rivets(r=0.012, h=0.014, kind='bolt')
            for q in range(6):
                a = TAU * q / 6
                bolts.add((sgap / 2 + sw + 0.03, sp_rp * 0.38 * math.cos(a), sp_rp * 0.38 * math.sin(a)), (1, 0, 0))
            bo = bolts.build(f'sprbolts{side}')
            W.assign(bo, self.mats['paint'])
            parts.append(bo)
            self.spinner(f'sprocket_{side}', mirror_x(parts), (x, sp_y, sp_z), sp_rp)
            # idler: twin steel-rimmed discs
            iw, igap = g.get('idler_w', 0.05), g.get('idler_gap', 0.07)
            parts = []
            for s in (-1, 1):
                rub, disc = disc_wheel(f'idl{side}{s}', id_r, iw, igap / 2, segs=18, tyre=0.0, hub=(s > 0))
                W.assign(disc, self.mats['paint'])
                if s < 0:
                    disc.scale.x = -1
                    W.select_only(disc)
                    bpy.ops.object.transform_apply(scale=True)
                parts.append(disc)
            self.spinner(f'idler_{side}', mirror_x(parts), (x, id_y, id_z), id_r)
            # return rollers
            first = None
            for i, (y, z, r) in enumerate(sorted(g['rollers'], key=lambda c: -c[0])):
                if first is None:
                    parts = self._twin(f'r{side}{i}', r, g.get('roller_w', 0.05), g.get('roller_gap', 0.07), g.get('roller_tyre', 0.018), 8, False)
                    first = self.spinner(f'roller_{side}_{i + 1}', mirror_x(parts), (x, y, z), r)
                else:
                    self.spinner_copy(first, f'roller_{side}_{i + 1}', (x, y, z), r)
            # LOD1 running gear: plain cylinders
            for (y, z, r) in g['wheels']:
                self.add(cyl('lw', r, g['wheel_w'] * 2 + g['wheel_gap'], (x, y, z), axis='X', segs=8), 'rubber', lod=1)
            self.add(cyl('ls', sp_rp + 0.01, sgap + 2 * sw, (x, sp_y, sp_z), axis='X', segs=10), 'paint', lod=1)
            self.add(cyl('li', id_r, igap + 2 * iw, (x, id_y, id_z), axis='X', segs=10), 'paint', lod=1)
        belt = _obj('belts', lodbm)
        self.add(belt, 'steel', lod=1)

    def _twin(self, name, r, w, gap, tyre, segs, detail):
        """Twin disc wheel straddling the guide horns: the outer (+X) disc is detailed, the inner plain."""
        parts = []
        rub, disc = disc_wheel(name + 'o', r, w, gap / 2, segs=segs, tyre=tyre, hub=detail)
        rub2, disc2 = disc_wheel(name + 'i', r, w, gap / 2, segs=segs, tyre=tyre, hub=False)
        for o in (disc2, rub2):
            if o:
                o.scale.x = -1
                W.select_only(o)
                bpy.ops.object.transform_apply(scale=True)
        for o in (rub, rub2):
            if o:
                W.assign(o, self.mats['rubber'])
                parts.append(o)
        for o in (disc, disc2):
            W.assign(o, self.mats['paint'])
            parts.append(o)
        return parts

    # -- finishing ---------------------------------------------------------------------------
    @staticmethod
    def uv_metres(ob, local=False):
        """Box-projected UVs in metres (world space, or object space with local=True) for the camouflage pattern."""
        me = ob.data
        if not me.uv_layers:
            me.uv_layers.new(name='UVMap')
        uv = me.uv_layers.active.data
        mw = Matrix.Identity(4) if local else ob.matrix_world
        rot = mw.to_3x3()
        for p in me.polygons:
            n = rot @ p.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for li in p.loop_indices:
                co = mw @ me.vertices[me.loops[li].vertex_index].co
                if ax == 0:
                    u, v = (co.y if n.x > 0 else -co.y), co.z
                elif ax == 1:
                    u, v = (-co.x if n.y > 0 else co.x), co.z
                else:
                    u, v = co.x, co.y
                uv[li].uv = (u, v)

    def _join(self, name, objs, smooth=32):
        objs = [o for o in objs if o is not None]
        if not objs:
            return None
        if os.environ.get('TANK_STATS'):
            dg = bpy.context.evaluated_depsgraph_get()
            agg = {}
            for o in objs:
                me = o.evaluated_get(dg).to_mesh()
                key = o.name.split('.')[0]
                agg[key] = agg.get(key, 0) + sum(len(p.vertices) - 2 for p in me.polygons)
                o.evaluated_get(dg).to_mesh_clear()
            print(f'-- {name}: ' + ', '.join(f'{k} {v}' for k, v in sorted(agg.items(), key=lambda kv: -kv[1])[:24 if os.environ.get('TANK_STATS') == '1' else 200]))
        ob = W.join(name, objs)
        W.shade_smooth(ob, smooth)
        smooth_round(ob)
        self.uv_metres(ob)
        return ob

    @staticmethod
    def _rebase(ob, pivot, parent=None, parent_world=V((0, 0, 0))):
        """Move the object's origin to `pivot` (world) and parent it without an inverse matrix."""
        ob.data.transform(Matrix.Translation(-V(pivot)))
        ob.location = V(pivot) - V(parent_world)
        if parent is not None:
            ob.parent = parent
            ob.matrix_parent_inverse.identity()

    def finish(self, lod1_ratio=0.5):
        spec = self.spec
        for grp, rv in (('hull', self.rivets), ('turret', self.rivets_turret), ('mantlet', self.rivets_gun),
                        ('hull', self.bolts['hull']), ('turret', self.bolts['turret']), ('mantlet', self.bolts['mantlet'])):
            ob = rv.build(('bolts_' if rv.kind == 'bolt' else 'rivets_') + grp)
            if ob:
                W.assign(ob, self.mats['paint'])
                self.parts[grp].append(ob)
        hull = self._join('hull', self.parts['hull'])
        tur_body = self._join('turret_body', self.parts['turret'])
        mantlet = self._join('mantlet', self.parts['mantlet'])
        barrel = self._join('barrel', self.parts['barrel'], smooth=40)
        hull_l = self._join('hull_lod1', self.lod_parts['hull'])
        tur_l = self._join('turret_lod1', self.lod_parts['turret'])
        gun_l = self._join('barrel_lod1', self.lod_parts['gun'])
        decals = None
        if self.decals:
            decals = W.join('hull_decals', self.decals)
        if hull_l and lod1_ratio < 1:
            W.decimate(hull_l, lod1_ratio)
        # pivots
        T = self.turret_origin
        G = self.gun_origin
        turret = W.empty('turret', T)
        gun = W.empty('gun', G - T, parent=turret)
        muz = W.empty('muzzle', self.muzzle - G, parent=gun)
        mgm = W.empty('mg_muzzle', self.mg_muzzle - G, parent=gun)
        for o in (tur_body, tur_l):
            if o:
                self._rebase(o, T, turret, T)
        for o in (mantlet, barrel, gun_l):
            if o:
                self._rebase(o, G, gun, T)
                o.location = (0, 0, 0)
        # shading of the spinning parts and the tracks
        done = set()
        for ob in self.spinners:
            if ob.data.name not in done:
                done.add(ob.data.name)
                self.uv_metres(ob, local=True)
        self.uv_metres(self.track_link)
        # weathering multipliers (vertex colours)
        bpy.context.view_layer.update()
        for o in (hull, hull_l, tur_body, tur_l, mantlet, barrel, gun_l):
            if o:
                apply_dirt(o, 'height')
        done = set()
        for ob in self.spinners:
            if ob.data.name not in done:
                done.add(ob.data.name)
                apply_dirt(ob, 'radial', radius=ob.get('radius', 0.3))
        apply_dirt(self.track_link, 'link')
        lod0 = [o for o in (hull, decals, tur_body, mantlet, barrel) if o] + self.spinners
        lod1 = [o for o in (hull_l, tur_l, gun_l) if o]
        objs = lod0 + lod1 + [self.track_link, turret, gun, muz, mgm] + list(self.tracks.values())
        for o in objs:
            if o.type == 'MESH' and o.data.users == 1:
                o.data.name = o.name
        # every exported material culls back faces (doubleSided false in the glb)
        for o in objs:
            if o.type == 'MESH':
                for m in o.data.materials:
                    if m is not None and not m.get('double_sided'):
                        single_sided(m)
        self.inverted = check_orientation([o for o in lod0 + lod1 + [self.track_link] if o.type == 'MESH'])
        for o in objs:
            if o.type == 'MESH' and 'cavity' in o.data.attributes:
                o.data.attributes.remove(o.data.attributes['cavity'])
        self.export_hits(hull, turret, tur_body)
        os.makedirs(OUT, exist_ok=True)
        path = os.path.join(OUT, f'{self.id}.glb')
        for o in bpy.context.scene.objects:
            o.select_set(False)
        for o in objs:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_extras=True,
                                  export_image_format='JPEG', export_jpeg_quality=90, export_yup=True, export_vertex_color='ACTIVE')
        self.report(lod0, lod1, path)
        return path

    def export_hits(self, hull, turret, tur_body):
        """Hit boxes as JSON custom properties (glTF extras) `hitBoxes` on the hull node (hull frame) and the turret
        node (turret pivot frame), in the game frame: [{"zone", "c": [x, y, z], "h": [hx, hy, hz]}]. The track
        boxes come from the track path; hull and turret boxes from hit_box / hit_profile, or from the turret body's
        bounds when a script gives none for the turret."""
        import json
        hits = list(self.hits)
        if getattr(self, 'track_path', None) is not None:
            tg = self.track_geom
            ys = [p.y for p in self.track_path.p]
            zs = [p.z for p in self.track_path.p]
            for zone, sx in (('trackL', -1), ('trackR', 1)):
                xa, xb = sx * (tg['x'] - tg['w'] / 2 - 0.03), sx * (tg['x'] + tg['w'] / 2 + 0.01)
                hits.append((zone, V((min(xa, xb), min(ys) - 0.01, 0.0)), V((max(xa, xb), max(ys) + 0.01, max(zs) + tg['t'] / 2))))
        if not any(z == 'turret' for z, _, _ in hits) and tur_body is not None:
            lo = V((1e9, 1e9, 1e9))
            hi = -lo
            for v in tur_body.data.vertices:
                w = tur_body.matrix_world @ v.co
                lo = V((min(lo[i], w[i]) for i in range(3)))
                hi = V((max(hi[i], w[i]) for i in range(3)))
            hits.append(('turret', lo, hi))

        def game(zone, lo, hi, base):
            c = (lo + hi) / 2 - base
            h = (hi - lo) / 2
            return {'zone': zone, 'c': [round(c.x, 4), round(c.z, 4), round(-c.y, 4)], 'h': [round(h.x, 4), round(h.z, 4), round(h.y, 4)]}
        hb = [game(z, lo, hi, V((0, 0, 0))) for z, lo, hi in hits if z != 'turret']
        tb = [game(z, lo, hi, self.turret_origin) for z, lo, hi in hits if z == 'turret']
        if hull is not None:
            hull['hitBoxes'] = json.dumps(hb)
        turret['hitBoxes'] = json.dumps(tb)
        self.hit_json = (hb, tb)

    def report(self, lod0, lod1, path):
        bpy.context.view_layer.update()
        lo = V((1e9, 1e9, 1e9))
        hi = -lo
        for o in lod0:
            if o.type != 'MESH':
                continue
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                lo = V((min(lo[i], w[i]) for i in range(3)))
                hi = V((max(hi[i], w[i]) for i in range(3)))
        size = hi - lo

        def tris(objs):
            return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == 'MESH')
        s = self.spec
        print('=' * 72)
        print(f'EXPORTED {path}  ({os.path.getsize(path) / 1024:.0f} KiB)')
        print(f'  length {size.y:.3f} m (spec {s["length"]}, {100 * (size.y / s["length"] - 1):+.1f}%)  y {lo.y:.3f}..{hi.y:.3f}')
        print(f'  width  {size.x:.3f} m (spec {s["width"]}, {100 * (size.x / s["width"] - 1):+.1f}%)  x {lo.x:.3f}..{hi.x:.3f}')
        print(f'  height {hi.z:.3f} m (spec {s["height"]}, {100 * (hi.z / s["height"] - 1):+.1f}%)  ground clearance check z0 {lo.z:.3f}')
        print(f'  turret pivot {tuple(round(c, 3) for c in self.turret_origin)}  gun pivot {tuple(round(c, 3) for c in self.gun_origin)}'
              f'  muzzle {tuple(round(c, 3) for c in self.muzzle)}  barrel from trunnion {(self.muzzle - self.gun_origin).length:.3f} m (spec {s["barrelLength"]})')
        link = tris([self.track_link])
        nl = getattr(self, 'link_count', 0)
        links = 2 * nl * link
        print(f'  triangles LOD0 {tris(lod0) + link} in the file (budget 30000; wheels/rollers counted per node), LOD1 {tris(lod1)} (budget 6000)')
        print(f'  drawn at LOD0: {tris(lod0) + links} including the instanced track links (2 x {nl} x {link} = {links})')
        for o in sorted(lod0 + lod1, key=lambda o: -tris([o]))[:14]:
            print(f'    {o.name:16s} {tris([o]):6d}')
        print(f'    spinners total {tris(self.spinners)}')
        hb, tb = getattr(self, 'hit_json', ([], []))
        print(f'  hit boxes: hull {len(hb)}, turret {len(tb)}')
        for b in hb + tb:
            print(f'    {b["zone"]:7s} c {b["c"]} h {b["h"]}')
        inv = getattr(self, 'inverted', [])
        print(f'  ORIENTATION: {len(inv)} inverted parts' + (':' if inv else ' (every part faces outward)'))
        for line in inv[:40]:
            print('    ' + line)
        print('=' * 72)


# ------------------------------------------------------------------------------------------------
# Preview renders (imports the exported glb, puts a camouflage on 'paint', renders views)
# ------------------------------------------------------------------------------------------------
def camo_material(colors=(0x7a7550, 0x4b5a32, 0x5d4632), scale=0.55):
    """Preview stand-in for the game's camouflage: patches of three colours with dark borders."""
    mat = bpy.data.materials.new('camo_preview')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vor = nt.nodes.new('ShaderNodeTexVoronoi')
    vor.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.5
    nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    els = ramp.color_ramp.elements
    els[0].color = (*lin(colors[0]), 1)
    els[1].position = 0.36
    els[1].color = (*lin(colors[1]), 1)
    e = els.new(0.7)
    e.color = (*lin(colors[2]), 1)
    nt.links.new(vor.outputs['Color'], ramp.inputs['Fac'])
    att = nt.nodes.new('ShaderNodeAttribute')
    att.attribute_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(ramp.outputs['Color'], mul.inputs['A'])
    nt.links.new(att.outputs['Color'], mul.inputs['B'])
    nt.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.75
    _ = noise
    return mat


def preview_tracks(scn):
    """In an imported tank glb, lay copies of `track_link` along the track_L / track_R paths like the game does
    (the glb carries the tracks only as data on those empties)."""
    link = scn.objects.get('track_link')
    if link is None:
        return []
    out = []
    for o in list(scn.objects):
        if o.name not in ('track_L', 'track_R') or 'path' not in o:
            continue
        flat = list(o['path'])
        pts = [(-flat[i + 1], flat[i]) for i in range(0, len(flat), 2)]
        mats, _ = link_frames(Path(pts), float(o['x']), float(o['pitch']))
        for i, m in enumerate(mats):
            ob = bpy.data.objects.new(f'{o.name}_link{i}', link.data)
            ob.matrix_world = m
            scn.collection.objects.link(ob)
            out.append(ob)
    return out


def render_previews(glb, outdir, views=None, res=(1200, 800), camo=True, samples=32):
    """Six standard views plus close-ups of an exported tank glb into outdir/<view>.png."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    scn = bpy.context.scene
    preview_tracks(scn)
    for o in list(scn.objects):
        if o.name.endswith('_lod1') or o.name == 'track_link':
            o.hide_render = True
    for o in scn.objects:  # weathering colours under the name the preview material reads
        if o.type == 'MESH':
            ca = o.data.color_attributes
            if len(ca):
                ca[0].name = 'Col'
            else:
                a = ca.new(name='Col', type='FLOAT_COLOR', domain='POINT')
                for d in a.data:
                    d.color = (1, 1, 1, 1)
    if camo:
        cm = camo_material()
        for o in scn.objects:
            if o.type == 'MESH':
                for i, s in enumerate(o.material_slots):
                    if s.material and s.material.name.startswith('paint'):
                        o.material_slots[i].material = cm
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    g = bpy.context.active_object
    gm = bpy.data.materials.new('ground')
    gm.use_nodes = True
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gb.inputs['Base Color'].default_value = (0.2, 0.18, 0.14, 1)
    gb.inputs['Roughness'].default_value = 0.95
    g.data.materials.append(gm)
    scn.render.engine = 'BLENDER_EEVEE'
    try:
        scn.eevee.taa_render_samples = samples
    except Exception:  # noqa: BLE001
        pass
    world = bpy.data.worlds.new('w')
    scn.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    scn.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(35))
    sun.data.energy = 3.6
    sun.data.angle = math.radians(3)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    scn.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in scn.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    allv = {
        'front': ((0, 14, 1.15), (0, 0, 1.15), 2.9),
        'back': ((0, -14, 1.15), (0, 0, 1.15), 2.9),
        'left': ((-14, 0, 1.1), (0, 0, 1.1), 5.3),
        'right': ((14, 0, 1.1), (0, 0, 1.1), 5.3),
        'top': ((0, 0, 16), (0, 0.001, 0), 7.2),
        'q_front': ((5.6, 6.6, 3.2), (0, 0.1, 0.9), None),
        'q_rear': ((-5.8, -6.4, 3.4), (0, -0.2, 0.9), None),
        'gear': ((3.6, 0.9, 0.55), (1.0, 0.2, 0.38), None),
        'sprocket': ((2.6, 3.2, 0.9), (1.0, 1.8, 0.45), None),
        'turret': ((2.2, 3.0, 2.9), (0, 0.1, 1.85), None),
        'deck': ((-1.8, -3.8, 3.2), (0, -1.3, 1.4), None),
        'low_front': ((-2.6, 5.0, 0.6), (0, 0.5, 0.9), None),
    }
    os.makedirs(outdir, exist_ok=True)
    for name in (views or list(allv)):
        loc, tgt, ortho = allv[name]
        cam.data.type = 'ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale = ortho * (1.0 if name in ('left', 'right', 'top') else 1.0)
        cam.data.lens = 50 if name not in ('gear', 'sprocket') else 35
        cam.location = loc
        d = V(tgt) - V(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.resolution_x, scn.render.resolution_y = res
        scn.render.filepath = os.path.join(outdir, f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scn.render.filepath)
