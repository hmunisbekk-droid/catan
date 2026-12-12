"""
Renders the realistic terrain tiles with Blender (Cycles): small landscapes of sand
dunes, grain plots, bare mountain peaks, a clay pit, a forest with a cabin and a meadow
with sheep and a pond.
Everything is built from code (meshes, procedural materials, scattering); no photos.

Run from the repository root:  npm run tiles:blender
or directly:  Blender -b -P apps/web/scripts/blender/tiles.py -- <out-dir> [terrain ...]

The tile's hex spans x in [-0.866, 0.866] and y in [-1, 1] on the ground (z up). An
orthographic camera looks down, tilted a little toward +y; light comes from the top-left.
"""
import math
import random
import sys

import bpy
from mathutils import Vector, noise

W, H = 480, 554
TILT = math.radians(24)
TERRAINS = ["mountains", "hills", "fields", "forest", "pasture", "desert"]
VARIANTS = 2

# ---------------------------------------------------------------- scene setup


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.quality = 88
    sc.render.image_settings.color_mode = "RGB"
    for look in ("AgX - Punchy", "Punchy"):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            pass
    sc.view_settings.exposure = 0.55
    sc.cycles.samples = 96
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = "GPU"
    except Exception:  # no GPU: CPU is fine, just slower
        sc.cycles.device = "CPU"
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.62, 0.72, 0.85, 1)
    bg.inputs["Strength"].default_value = 0.8
    sc.world = world
    return sc


def camera_and_sun(sc):
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "VERTICAL"
    cam_data.ortho_scale = 2.0  # the hex's full width (1.732) at this aspect
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = (0, -10 * math.sin(TILT), 10 * math.cos(TILT))
    cam.rotation_euler = (TILT, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = 4.2
    sun_data.angle = math.radians(3)
    sun_data.color = (1.0, 0.96, 0.9)
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = Vector(SUN.get(sc.get("terrain"), (0.7, -0.6, -2.0))).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(sun)


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def hide(obj):
    """Keep a source object for instancing out of the render."""
    obj.hide_render = True
    obj.hide_viewport = True
    return obj


# ---------------------------------------------------------------- materials


class Mat:
    """A small helper for building node materials."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        self.bsdf = self.nt.nodes["Principled BSDF"]

    def node(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def ramp(self, fac, stops):
        r = self.node("ShaderNodeValToRGB")
        els = r.color_ramp.elements
        els[0].position, els[0].color = stops[0][0], (*stops[0][1], 1)
        els[1].position, els[1].color = stops[-1][0], (*stops[-1][1], 1)
        for pos, col in stops[1:-1]:
            e = els.new(pos)
            e.color = (*col, 1)
        self.link(fac, r.inputs["Fac"])
        return r.outputs["Color"]

    def noise(self, scale, detail=6.0, rough=0.6, coord=None):
        n = self.node("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        if coord is not None:
            self.link(coord, n.inputs["Vector"])
        return n.outputs["Fac"]

    def random(self):
        return self.node("ShaderNodeObjectInfo").outputs["Random"]

    def mix(self, fac, a, b):
        """fac*b + (1-fac)*a for two scalar or colour sockets, via a math/mix node."""
        n = self.node("ShaderNodeMix", data_type="RGBA")
        self.link(fac, n.inputs[0])
        self.link(a, n.inputs[6])
        self.link(b, n.inputs[7])
        return n.outputs[2]

    def bump(self, height, strength=0.5, distance=0.02):
        b = self.node("ShaderNodeBump")
        b.inputs["Strength"].default_value = strength
        b.inputs["Distance"].default_value = distance
        self.link(height, b.inputs["Height"])
        self.link(b.outputs["Normal"], self.bsdf.inputs["Normal"])

    def set(self, **inputs):
        for k, v in inputs.items():
            sock = self.bsdf.inputs[k]
            if hasattr(v, "is_output"):
                self.link(v, sock)
            else:
                sock.default_value = v
        return self.m


def srgb(hexstr):
    """'#rrggbb' to linear RGB."""
    c = [int(hexstr[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def varied(name, colors, rough, metal=0.0, bump=0.4, bump_scale=60.0, per_object=True, sheen=0.0):
    """A material whose colour wanders between `colors` over the surface and per object."""
    m = Mat(name)
    fac = m.noise(bump_scale / 6)
    if per_object:
        mx = m.node("ShaderNodeMath", operation="ADD")
        m.link(fac, mx.inputs[0])
        rnd = m.node("ShaderNodeMath", operation="MULTIPLY")
        m.link(m.random(), rnd.inputs[0])
        rnd.inputs[1].default_value = 0.9
        m.link(rnd.outputs[0], mx.inputs[1])
        wrap = m.node("ShaderNodeMath", operation="FRACT")
        m.link(mx.outputs[0], wrap.inputs[0])
        fac = wrap.outputs[0]
    n = len(colors)
    color = m.ramp(fac, [(i / (n - 1), srgb(c)) for i, c in enumerate(colors)])
    m.set(**{"Base Color": color, "Roughness": rough, "Metallic": metal})
    if sheen:
        m.bsdf.inputs["Sheen Weight"].default_value = sheen
    if bump:
        m.bump(m.noise(bump_scale, 8, 0.65), bump, 0.01)
    return m.m


def ground(material, size=6.0):
    bpy.ops.mesh.primitive_plane_add(size=size)
    g = bpy.context.active_object
    g.data.materials.append(material)
    return g


# ---------------------------------------------------------------- scattering (geometry nodes)


def scatter(target, source, density, seed, scale=(0.8, 1.2), tilt=0.25, spin=True, collection=False, z=0.0, area=(1.1, 1.35)):
    """Scatters instances of `source` (an object or collection) over a rectangle around the tile."""
    bpy.ops.mesh.primitive_plane_add(size=1)
    host = bpy.context.active_object
    host.scale = (area[0] * 2, area[1] * 2, 1)
    host.location.z = z
    bpy.ops.object.transform_apply(scale=True)
    host.data.materials.append(target.data.materials[0] if target is not None and target.data.materials else bpy.data.materials.new("none"))
    ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N = ng.nodes
    L = ng.links.new
    gi, go = N.new("NodeGroupInput"), N.new("NodeGroupOutput")
    dist = N.new("GeometryNodeDistributePointsOnFaces")
    dist.inputs["Density"].default_value = density
    dist.inputs["Seed"].default_value = seed
    L(gi.outputs[0], dist.inputs["Mesh"])
    inst = N.new("GeometryNodeInstanceOnPoints")
    L(dist.outputs["Points"], inst.inputs["Points"])
    if collection:
        info = N.new("GeometryNodeCollectionInfo")
        info.inputs["Collection"].default_value = source
        info.inputs["Separate Children"].default_value = True
        info.inputs["Reset Children"].default_value = True
        L(info.outputs[0], inst.inputs["Instance"])
        inst.inputs["Pick Instance"].default_value = True
        rid = N.new("FunctionNodeRandomValue")
        rid.data_type = "INT"
        rid.inputs["Min"].default_value = 0
        rid.inputs["Max"].default_value = 100
        rid.inputs["Seed"].default_value = seed + 3
        L(rid.outputs["Value"], inst.inputs["Instance Index"])
    else:
        info = N.new("GeometryNodeObjectInfo")
        info.inputs["Object"].default_value = source
        info.inputs["As Instance"].default_value = True
        L(info.outputs["Geometry"], inst.inputs["Instance"])
    rot = N.new("FunctionNodeRandomValue")
    rot.data_type = "FLOAT_VECTOR"
    rot.inputs["Min"].default_value = (-tilt, -tilt, 0)
    rot.inputs["Max"].default_value = (tilt, tilt, 6.283 if spin else 0)
    rot.inputs["Seed"].default_value = seed + 1
    L(rot.outputs["Value"], inst.inputs["Rotation"])
    sc = N.new("FunctionNodeRandomValue")
    sc.data_type = "FLOAT"
    sc.inputs["Min"].default_value = scale[0]
    sc.inputs["Max"].default_value = scale[1]
    sc.inputs["Seed"].default_value = seed + 2
    L(sc.outputs["Value"], inst.inputs["Scale"])
    L(inst.outputs["Instances"], go.inputs[0])
    mod = host.modifiers.new("scatter", "NODES")
    mod.node_group = ng
    return host


def collection_of(objs, name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    for o in objs:
        for c in o.users_collection:
            c.objects.unlink(o)
        col.objects.link(o)
    lc = bpy.context.view_layer.layer_collection.children[name]
    lc.exclude = True  # sources only; their instances render
    return col


def displaced(obj, tex_type="VORONOI", strength=0.3, size=0.6, seed=0):
    tex = bpy.data.textures.new(f"d{seed}", tex_type)
    if tex_type == "VORONOI":
        tex.noise_scale = size
    else:
        tex.noise_scale = size
    m = obj.modifiers.new("disp", "DISPLACE")
    m.texture = tex
    m.strength = strength
    m.texture_coords = "LOCAL"
    obj.location = (seed * 3.1, seed * 1.7, 0)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="disp")
    obj.location = (0, 0, 0)


# ---------------------------------------------------------------- landscape helpers


def heightmap(fn, material, res=300, size=3.2):
    """A ground grid whose height at (x, y) is fn(x, y)."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=res, y_subdivisions=res, size=size)
    g = bpy.context.active_object
    for v in g.data.vertices:
        v.co.z = fn(v.co.x, v.co.y)
    bpy.ops.object.shade_smooth()
    g.data.materials.append(material)
    return g


def rock(seed, material, size=1.0):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1)
    r = bpy.context.active_object
    displaced(r, "VORONOI", 0.35, 0.55, seed)
    bpy.ops.object.shade_flat()
    r.scale = (size, size * 0.85, size * 0.6)
    bpy.ops.object.transform_apply(scale=True)
    r.data.materials.append(material)
    return r


def clump(rng, at, n, material, sizes, z_of, seed, spread=0.07):
    """A cluster of rocks around `at`, sitting on the ground."""
    for i in range(n):
        s = sizes[0] + rng.random() * (sizes[1] - sizes[0])
        x, y = at[0] + (rng.random() - 0.5) * spread * 2, at[1] + (rng.random() - 0.5) * spread * 2
        r = rock(seed + i, material, s)
        r.location = (x, y, z_of(x, y) + s * 0.15)
        r.rotation_euler = (rng.random(), rng.random(), rng.random() * 6.28)


def round_tree(rng, leaf, bark, size, seed):
    """A leafy tree: a few lumpy balls of foliage on a short trunk."""
    parts = []
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=size * 0.12, depth=size * 0.9, location=(0, 0, size * 0.45))
    t = bpy.context.active_object
    t.data.materials.append(bark)
    parts.append(t)
    for k in range(3):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=size * (0.55 - k * 0.08))
        b = bpy.context.active_object
        displaced(b, "CLOUDS", size * 0.25, size * 0.35, seed + k)
        a = k * 2.1 + rng.random()
        b.location = (math.cos(a) * size * 0.25, math.sin(a) * size * 0.25, size * (1.0 + k * 0.12))
        bpy.ops.object.shade_smooth()
        b.data.materials.append(leaf)
        parts.append(b)
    return join(parts)


def pine_tree(leaf, bark, size):
    """A conifer: stacked spiky cones on a trunk."""
    parts = []
    for i in range(6):
        bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=size * 0.42 * (1 - i * 0.14), depth=size * 0.5, location=(0, 0, size * (0.35 + i * 0.22)))
        c = bpy.context.active_object
        for v in c.data.vertices:
            if v.co.z < 0:
                a = math.atan2(v.co.y, v.co.x)
                k = 1.0 if round(a / (2 * math.pi) * 16) % 2 else 0.62
                v.co.x *= k
                v.co.y *= k
        c.rotation_euler.z = i * 0.7
        c.data.materials.append(leaf)
        parts.append(c)
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=size * 0.06, depth=size * 0.4, location=(0, 0, size * 0.2))
    t = bpy.context.active_object
    t.data.materials.append(bark)
    parts.append(t)
    return join(parts)


def join(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    return bpy.context.active_object


def place(src, x, y, z, s=1.0, rz=0.0):
    o = src.copy()
    link(o)
    o.location = (x, y, z)
    o.scale = (s, s, s)
    o.rotation_euler.z = rz
    return o


def free_spots(rng, n, gap, box=(1.0, 1.25), avoid=lambda x, y: False):
    out = []
    tries = 0
    while len(out) < n and tries < n * 300:
        tries += 1
        x, y = (rng.random() * 2 - 1) * box[0], (rng.random() * 2 - 1) * box[1]
        if avoid(x, y) or any(math.hypot(a - x, b - y) < gap for a, b in out):
            continue
        out.append((x, y))
    return out


def beam(a, b, radius, material):
    """A cylinder from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=radius, depth=d.length, location=(a + b) / 2)
    c = bpy.context.active_object
    c.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    c.data.materials.append(material)
    return c


def box(size, at, material, rz=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    b = bpy.context.active_object
    b.scale = size
    b.rotation_euler.z = rz
    b.data.materials.append(material)
    return b


# ---------------------------------------------------------------- terrains


def desert(rng, seed):
    """Pale dunes with soft ridges, a dead tree upper right, rock clumps left and lower right."""
    off = Vector((seed * 1.3, seed * 0.7, 0))

    def h(x, y):
        warp = noise.noise(Vector((x * 0.7, y * 0.7, 0)) + off) * 0.8
        u = (x * 0.75 + y * 0.66 + warp) / 0.62
        dune = 0.5 - 0.5 * math.cos(u * 2 * math.pi)
        dune = dune ** 1.4
        ripple = math.sin((-x * 0.66 + y * 0.75) * 110 + noise.noise(Vector((x * 3, y * 3, 1)) + off) * 4) * 0.0015
        return dune * 0.16 + noise.noise(Vector((x * 0.9, y * 0.9, 2)) + off) * 0.06 + ripple

    heightmap(h, varied("sand", ["#d2b07a", "#e2c592", "#ecd5a8"], 0.95, bump=0.2, bump_scale=500, per_object=False), res=360)
    # The dead tree: a bleached trunk forking into bare branches.
    wood = varied("deadwood", ["#6b5a48", "#8a7862", "#a39280"], 0.85, bump=0.5, bump_scale=200)
    tx, ty = 0.5, 0.62
    parts = []

    def branch(start, direction, length, radius, depth):
        end = start + direction.normalized() * length
        parts.append(beam(start, end, radius, wood))
        if depth == 0:
            return
        for k in range(2 + (depth > 1)):
            d = direction.normalized() + Vector(((rng.random() - 0.5) * 1.6, (rng.random() - 0.5) * 1.6, 0.25 + rng.random() * 0.4))
            branch(end, d, length * (0.6 + rng.random() * 0.15), radius * 0.62, depth - 1)

    base = Vector((tx, ty, h(tx, ty) - 0.005))
    branch(base, Vector((0.1, 0.05, 1)), 0.17, 0.017, 3)
    join(parts)
    stones = varied("desert stone", ["#6e5c46", "#8c7860", "#a8957a"], 0.85, bump=0.6)
    clump(rng, (-0.62, 0.05), 8, stones, (0.03, 0.07), h, seed, 0.1)
    clump(rng, (0.5, -0.72), 7, stones, (0.03, 0.06), h, seed + 20, 0.1)


def fields(rng, seed):
    """Plots of ripe grain, one brown harvested patch with sheaves, trees and bushes round the edges."""
    off = Vector((seed * 0.9, seed * 1.1, 0))

    def h(x, y):
        return noise.noise(Vector((x * 0.8, y * 0.8, 0)) + off) * 0.03

    heightmap(h, varied("meadow", ["#4f7a26", "#6a9030", "#7e9a3a"], 0.95, bump=0.3, bump_scale=150, per_object=False), res=120)

    def grain_mat(name, colors, angle, harvested=False):
        m = Mat(name)
        tc = m.node("ShaderNodeTexCoord")
        mp = m.node("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0, 0, angle)
        m.link(tc.outputs["Object"], mp.inputs["Vector"])
        wave = m.node("ShaderNodeTexWave")
        wave.inputs["Scale"].default_value = 22 if harvested else 34
        wave.inputs["Distortion"].default_value = 1.5
        m.link(mp.outputs["Vector"], wave.inputs["Vector"])
        tone = m.ramp(m.noise(18, 6, 0.6), [(i / (len(colors) - 1), srgb(c)) for i, c in enumerate(colors)])
        rows = m.ramp(wave.outputs["Fac"], [(0, (0.55, 0.55, 0.55)), (1, (1, 1, 1))])
        mul = m.node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
        mul.inputs[0].default_value = 0.6
        m.link(tone, mul.inputs[6])
        m.link(rows, mul.inputs[7])
        m.set(**{"Base Color": mul.outputs[2], "Roughness": 0.85})
        grainy = m.node("ShaderNodeMath", operation="ADD")
        m.link(wave.outputs["Fac"], grainy.inputs[0])
        m.link(m.noise(140, 4), grainy.inputs[1])
        m.bump(grainy.outputs[0], 0.9, 0.006)
        return m.m

    golds = [
        grain_mat("grain a", ["#b8861c", "#d6a630", "#e8c050"], 0.0),
        grain_mat("grain b", ["#c4942a", "#dcb444", "#eccc66"], 1.5708),
        grain_mat("grain c", ["#ae7e1e", "#cc9c32", "#dfb84e"], 0.0),
    ]
    stubble = grain_mat("stubble", ["#7a5432", "#94683e", "#a87a4a"], 1.5708, harvested=True)
    sheaf_mat = varied("sheaf", ["#c8962e", "#ddb04a"], 0.8, bump=0.4, bump_scale=300)
    leaf = varied("leaves", ["#2e5a1e", "#3f7026", "#4e7e2e"], 0.85, bump=0.6, bump_scale=60)
    bark = varied("bark", ["#3a2a1a", "#4e3a26"], 0.9, bump=0)
    angle = -0.3 + (rng.random() - 0.5) * 0.2
    ca, sa = math.cos(angle), math.sin(angle)
    to_world = lambda u, v: (u * ca - v * sa, u * sa + v * ca)
    plots = []
    u = -1.4
    while u < 1.4:
        w = 0.5 + rng.random() * 0.3
        v = -1.6
        while v < 1.6:
            d = 0.42 + rng.random() * 0.3
            plots.append((u + w / 2, v + d / 2, w - 0.06, d - 0.06))
            v += d
        u += w
    harvested = min(range(len(plots)), key=lambda i: abs(math.hypot(*to_world(plots[i][0], plots[i][1])) - 0.75) + rng.random() * 0.3)
    for i, (pu, pv, w, d) in enumerate(plots):
        x, y = to_world(pu, pv)
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=60, y_subdivisions=60, size=1, location=(x, y, h(x, y) + 0.004))
        p = bpy.context.active_object
        p.scale = (w, d, 1)
        if i != harvested:  # standing grain: a soft, wind-tossed surface a little above the grass
            for vtx in p.data.vertices:
                e = min(0.5 - abs(vtx.co.x), 0.5 - abs(vtx.co.y)) * 20
                vtx.co.z = (0.012 + noise.noise(Vector((vtx.co.x * 9 + i, vtx.co.y * 9, 0))) * 0.006) * min(1, e) / max(w, 0.01)
            bpy.ops.object.shade_smooth()
        p.rotation_euler.z = angle
        p.data.materials.append(stubble if i == harvested else golds[i % 3])
        if i == harvested:
            bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.016, depth=0.04)
            sheaf = bpy.context.active_object
            sheaf.data.materials.append(sheaf_mat)
            for a in range(int(w / 0.08)):
                for b in range(int(d / 0.08)):
                    lu = pu - w / 2 + 0.05 + a * 0.08 + (rng.random() - 0.5) * 0.02
                    lv = pv - d / 2 + 0.05 + b * 0.08 + (rng.random() - 0.5) * 0.02
                    sx, sy = to_world(lu, lv)
                    place(sheaf, sx, sy, h(sx, sy) + 0.03, 0.8 + rng.random() * 0.4, rng.random() * 6)
            hide(sheaf)
    # Trees and bushes in the grass strips between plots.
    tree = round_tree(rng, leaf, bark, 0.07, seed)
    bush = round_tree(rng, leaf, bark, 0.035, seed + 5)
    for pu, pv, w, d in plots:
        for edge in range(4):
            if rng.random() < 0.55:
                continue
            for k in range(1 + int(rng.random() * 3)):
                t = rng.random()
                if edge == 0:
                    lu, lv = pu - w / 2 + t * w, pv + d / 2 + 0.03
                elif edge == 1:
                    lu, lv = pu + w / 2 + 0.03, pv - d / 2 + t * d
                elif edge == 2:
                    lu, lv = pu - w / 2 + t * w, pv - d / 2 - 0.03
                else:
                    lu, lv = pu - w / 2 - 0.03, pv - d / 2 + t * d
                x, y = to_world(lu, lv)
                if math.hypot(x, y) < 0.3:
                    continue
                place(tree if rng.random() < 0.4 else bush, x, y, h(x, y), 0.8 + rng.random() * 0.5, rng.random() * 6)
    hide(tree)
    hide(bush)


def mountains(rng, seed):
    """Jagged grey peaks, deep shadowed gullies, lighter rock faces; almost all bare stone."""
    off = Vector((seed * 0.37, seed * 0.53, seed * 0.11))

    def raw(x, y):
        wx = x + noise.noise(Vector((x * 0.9, y * 0.9, 7)) + off) * 0.3
        wy = y + noise.noise(Vector((x * 0.9, y * 0.9, 9)) + off) * 0.3
        big = noise.ridged_multi_fractal(Vector((wx * 0.9, wy * 0.9, 0)) + off, 1.0, 2.0, 3, 1.0, 2.0)
        fine = noise.ridged_multi_fractal(Vector((wx * 3.5, wy * 3.5, 3)) + off, 1.0, 2.1, 5, 1.0, 2.0)
        return big + fine * 0.18

    g = heightmap(lambda x, y: 0.0, Mat("tmp").m, res=420)
    g.data.materials.clear()
    zs = [raw(v.co.x, v.co.y) for v in g.data.vertices]
    lo, hi = min(zs), max(zs)
    for v, z in zip(g.data.vertices, zs):
        n = (z - lo) / (hi - lo)
        v.co.z = n ** 2.0 * 0.55  # sharp crests, deep valleys

    m = Mat("rock")
    geo = m.node("ShaderNodeNewGeometry")
    sep = m.node("ShaderNodeSeparateXYZ")
    m.link(geo.outputs["Normal"], sep.inputs[0])
    slope = m.ramp(sep.outputs["Z"], [(0.45, srgb("#4a4846")), (0.8, srgb("#7a7672")), (0.97, srgb("#a8a49c"))])
    tone = m.ramp(m.noise(25, 4, 0.5), [(0.3, (0.82, 0.82, 0.82)), (0.7, (1.0, 1.0, 1.0))])
    mix = m.node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    mix.inputs[0].default_value = 1.0
    m.link(slope, mix.inputs[6])
    m.link(tone, mix.inputs[7])
    m.set(**{"Base Color": mix.outputs[2], "Roughness": 0.9})
    g.data.materials.append(m.m)


def hills(rng, seed):
    """A reddish-orange clay pit: a dug-out hollow with rough banks, wooden walkways, a pale slab, brick stacks."""
    off = Vector((seed * 0.7, seed * 0.3, 0))
    pit = (0.05, 0.45, 0.42)

    def h(x, y):
        base = noise.noise(Vector((x * 1.2, y * 1.2, 0)) + off) * 0.05
        a = math.atan2(y - pit[1], x - pit[0])
        radius = pit[2] * (1 + 0.22 * noise.noise(Vector((math.cos(a) * 1.5, math.sin(a) * 1.5, seed))))
        d = math.hypot((x - pit[0]) / 1.15, y - pit[1]) / radius
        if d < 1:
            steps = 3
            t = (1 - d) * steps
            f = math.floor(t)
            frac = t - f
            depth = (f + min(1, max(0, (frac - 0.55) / 0.45))) / steps * 0.3
            base -= depth
        bank = max(0.0, 1 - abs(d - 1) * 4)
        rough = noise.noise(Vector((x * 9, y * 9, 3)) + off) * (0.008 + bank * 0.03)
        return base + rough

    clay = Mat("clay")
    tone = clay.ramp(clay.noise(10, 8, 0.6), [(0.2, srgb("#a8481e")), (0.5, srgb("#cf6a30")), (0.8, srgb("#e48a46"))])
    pos = clay.node("ShaderNodeNewGeometry")
    sep = clay.node("ShaderNodeSeparateXYZ")
    clay.link(pos.outputs["Position"], sep.inputs[0])
    lift = clay.node("ShaderNodeMath", operation="ADD")
    lift.inputs[1].default_value = 0.3
    clay.link(sep.outputs["Z"], lift.inputs[0])
    deep = clay.ramp(lift.outputs[0], [(0.02, srgb("#7a3418")), (0.26, (1, 1, 1))])  # wetter, darker clay low in the pit
    mul = clay.node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    mul.inputs[0].default_value = 1.0
    clay.link(tone, mul.inputs[6])
    clay.link(deep, mul.inputs[7])
    clay.set(**{"Base Color": mul.outputs[2], "Roughness": 0.95})
    clay.bump(clay.noise(120, 8, 0.7), 0.5, 0.01)
    heightmap(h, clay.m, res=360)
    wood = varied("planks", ["#6e5032", "#8a6842", "#a07c50"], 0.85, bump=0.3, bump_scale=200)
    # Walkways: boards on posts, running down into the pit.
    for (ax, ay), (bx, by) in (((-0.42, 0.2), (-0.05, 0.42)), ((0.45, 0.75), (0.15, 0.5))):
        n = 22
        ang = math.atan2(by - ay, bx - ax)
        for k in range(n):
            t = k / (n - 1)
            x, y = ax + (bx - ax) * t, ay + (by - ay) * t
            z = max(h(x, y), h(ax, ay) - 0.25 * t) + 0.02
            box((0.02, 0.07, 0.006), (x, y, z), wood, ang + (rng.random() - 0.5) * 0.08)
            if k % 4 == 0:
                for side in (-1, 1):
                    px, py = x - math.sin(ang) * 0.035 * side, y + math.cos(ang) * 0.035 * side
                    beam((px, py, h(px, py) - 0.01), (px, py, z + 0.03), 0.004, wood)
    box((0.2, 0.13, 0.025), (0.4, -0.5, h(0.4, -0.5) + 0.008), varied("slab", ["#cfc8b8", "#ddd6c6"], 0.7, bump=0.3, bump_scale=200), 0.3)
    brick = Mat("bricks")
    btone = brick.ramp(brick.noise(400, 3), [(0.3, srgb("#8a3018")), (0.7, srgb("#b24a2a"))])
    brick.set(**{"Base Color": btone, "Roughness": 0.9})
    for k, (x, y) in enumerate(((0.62, -0.32), (0.25, -0.75), (0.6, -0.72), (-0.55, -0.6))):
        z = h(x, y)
        rz = rng.random() * 0.5
        for layer in range(4):
            for a in range(3):
                for b in range(4):
                    lx, ly = (a - 1) * 0.041, (b - 1.5) * 0.02
                    box((0.04, 0.019, 0.013), (x + lx * math.cos(rz) - ly * math.sin(rz), y + lx * math.sin(rz) + ly * math.cos(rz), z + 0.008 + layer * 0.014), brick.m, rz)


def forest(rng, seed):
    """A thick stand of dark conifers and rounder leafy trees, a small wooden cabin at the right edge."""
    off = Vector((seed * 0.5, seed * 0.9, 0))

    def h(x, y):
        return noise.noise(Vector((x * 0.9, y * 0.9, 0)) + off) * 0.04

    heightmap(h, varied("forest floor", ["#1f2a14", "#2e3a1c", "#3e4424"], 0.95, bump=0.5, bump_scale=120, per_object=False), res=120)
    dark = varied("conifer", ["#0f2614", "#16341a", "#1e4220"], 0.85, bump=0.5, bump_scale=150)
    leafy = varied("leafy", ["#2a521e", "#3a6626", "#4a742e", "#5a7a2e"], 0.85, bump=0.6, bump_scale=80)
    bark = varied("bark", ["#2e2216", "#40301e"], 0.9, bump=0)
    pines = [pine_tree(dark, bark, 0.11 + k * 0.015) for k in range(3)]
    rounds = [round_tree(rng, leafy, bark, 0.07 + k * 0.01, seed + k * 7) for k in range(3)]
    cabin = (0.66, 0.08)
    for x, y in free_spots(rng, 240, 0.075, avoid=lambda x, y: math.hypot(x - cabin[0], y - cabin[1]) < 0.16):
        src = pines[int(rng.random() * 3)] if rng.random() < 0.6 else rounds[int(rng.random() * 3)]
        place(src, x, y, h(x, y), 0.85 + rng.random() * 0.4, rng.random() * 6.28)
    for s in pines + rounds:
        hide(s)
    # Cabin: log walls, a pitched roof and a chimney.
    logs = varied("cabin logs", ["#6a4a2c", "#7e5a36"], 0.85, bump=0.4, bump_scale=200)
    roof = varied("roof", ["#3a2a20", "#4a362a"], 0.8, bump=0.5, bump_scale=150)
    cz = h(*cabin)
    rot = 0.4
    box((0.13, 0.09, 0.06), (cabin[0], cabin[1], cz + 0.03), logs, rot)
    bpy.ops.mesh.primitive_cylinder_add(vertices=3, radius=0.065, depth=0.15, location=(cabin[0], cabin[1], cz + 0.075))
    r = bpy.context.active_object
    r.rotation_euler = (0, math.pi / 2, rot)
    r.scale = (0.55, 1, 1)
    r.data.materials.append(roof)
    box((0.016, 0.016, 0.05), (cabin[0] + 0.03, cabin[1] + 0.02, cz + 0.1), varied("chimney", ["#6a6460", "#7a746e"], 0.9, bump=0), rot)


def pasture(rng, seed):
    """A bright green meadow, a loose trail of sheep, a small blue pond, grey rocks lower right."""
    off = Vector((seed * 0.4, seed * 0.6, 0))

    def h(x, y):
        return noise.noise(Vector((x * 0.9, y * 0.9, 0)) + off) * 0.03

    heightmap(h, varied("meadow", ["#4c9a24", "#62ae2e", "#78bc38"], 0.9, bump=0.3, bump_scale=200, per_object=False), res=120)
    bpy.ops.mesh.primitive_plane_add(size=1)
    blade = bpy.context.active_object
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.subdivide(number_cuts=2)
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in blade.data.vertices:
        t = v.co.y + 0.5
        v.co = Vector((v.co.x * 0.004 * (1 - t * 0.85), t * t * 0.008, t * 0.028))
    blade.data.materials.append(varied("grass", ["#3f8a1c", "#5aa428", "#78b836", "#4a9a22"], 0.75, bump=0, sheen=0.2))
    scatter(None, hide(blade), 9000, seed, scale=(0.7, 1.4), tilt=0.35, z=0.0)
    # Pond with a muddy rim.
    pond = (-0.48, 0.55)
    pz = h(*pond) + 0.035
    for radius, mat, dz in ((0.2, varied("mud", ["#4a5a2a", "#5a6232"], 0.9, bump=0.4, per_object=False), 0.0), (0.16, None, 0.002)):
        bpy.ops.mesh.primitive_circle_add(vertices=64, radius=radius, fill_type="NGON", location=(pond[0], pond[1], pz + dz))
        c = bpy.context.active_object
        for v in c.data.vertices:
            a = math.atan2(v.co.y, v.co.x)
            k = 1 + 0.18 * noise.noise(Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, seed)))
            v.co.x *= k
            v.co.y *= k * 0.8
        if mat is None:
            water = Mat("water")
            wt = water.ramp(water.noise(6, 4), [(0.3, srgb("#1e5e86")), (0.7, srgb("#3a86b0"))])
            water.set(**{"Base Color": wt, "Roughness": 0.05})
            water.bump(water.noise(60, 3), 0.15, 0.003)
            mat = water.m
        c.data.materials.append(mat)
    # Sheep, smaller than before so the meadow reads as a field.
    wool = Mat("wool")
    curls = wool.node("ShaderNodeTexVoronoi")
    curls.inputs["Scale"].default_value = 1500
    wool.set(**{"Base Color": wool.ramp(wool.noise(300, 4), [(0.3, srgb("#f2ede2")), (0.9, srgb("#ffffff"))]), "Roughness": 1.0})
    wool.bsdf.inputs["Sheen Weight"].default_value = 0.7
    # A touch of glow keeps the wool reading white under the top-down light.
    wool.bsdf.inputs["Emission Color"].default_value = (1, 0.98, 0.94, 1)
    wool.bsdf.inputs["Emission Strength"].default_value = 0.35
    wool.bump(curls.outputs["Distance"], 1.0, 0.01)
    face = varied("face", ["#1e1915", "#2e2620"], 0.75, bump=0.2, per_object=False)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1)
    body = bpy.context.active_object
    displaced(body, "CLOUDS", 0.2, 0.12, seed)
    body.scale = (0.055, 0.037, 0.034)
    body.location.z = 0.06
    bpy.ops.object.transform_apply(scale=True, location=True)
    bpy.ops.object.shade_smooth()
    body.data.materials.append(wool.m)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1)
    head = bpy.context.active_object
    head.scale = (0.021, 0.012, 0.014)
    head.location = (0.068, 0, 0.06)
    bpy.ops.object.transform_apply(scale=True, location=True)
    head.data.materials.append(face)
    sheep = join([body, head])
    # A loose trail across the meadow, from upper right to lower left.
    for k in range(15):
        t = k / 14
        x = 0.7 - t * 1.3 + (rng.random() - 0.5) * 0.18
        y = 0.75 - t * 1.6 + math.sin(t * 4 + seed) * 0.15 + (rng.random() - 0.5) * 0.12
        if math.hypot(x, y) < 0.3 or math.hypot(x - pond[0], y - pond[1]) < 0.25:
            continue
        place(sheep, x, y, h(x, y), 0.85 + rng.random() * 0.3, -2.2 + (rng.random() - 0.5) * 1.6)
    hide(sheep)
    clump(rng, (0.5, -0.7), 6, varied("grey rock", ["#6e6e6c", "#8a8a86", "#a2a19c"], 0.85, bump=0.6), (0.02, 0.05), h, seed)


# Per-terrain exposure, so dark and light terrains still read apart on the board.
EXPOSURE = {"fields": 0.3, "forest": 1.0, "mountains": 0.35, "desert": -0.25, "pasture": 0.5, "hills": 0.3}
# A lower sun for relief that needs long shadows.
SUN = {"mountains": (0.9, -0.7, -1.3), "desert": (1.0, -0.6, -0.9), "hills": (0.9, -0.7, -1.1)}

BUILDERS = {"mountains": mountains, "hills": hills, "fields": fields, "forest": forest, "pasture": pasture, "desert": desert}


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    out = args[0] if args else "."
    only = args[1:] or TERRAINS
    for t in only:
        for v in range(VARIANTS):
            seed = 4000 + TERRAINS.index(t) * 101 + v * 37
            sc = reset()
            sc.view_settings.exposure = EXPOSURE.get(t, 0.55)
            sc["terrain"] = t
            camera_and_sun(sc)
            BUILDERS[t](random.Random(seed), seed)
            sc.render.filepath = f"{out}/{t}-{v}.webp"
            bpy.ops.render.render(write_still=True)
            print(f"TILE {t}-{v}")


main()
