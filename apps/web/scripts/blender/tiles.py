"""
Renders the realistic terrain tiles with Blender (Cycles): a heap of ore rocks, pallets
of bricks, a wheat field, a forest with a log pile, sheep in long grass and sand dunes.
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
    sun.rotation_euler = Vector((0.7, -0.6, -2.0)).to_track_quat("-Z", "Y").to_euler()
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


# ---------------------------------------------------------------- terrains


def mountains(rng, seed):
    ground(varied("gravel", ["#141518", "#2a2b2f"], 0.8, bump=0.6, bump_scale=120))
    rock_mat = varied("ore", ["#0e0f12", "#202226", "#34363b", "#1a1b1f"], 0.34, metal=0.5, bump=0.5, bump_scale=40)
    rust = varied("rust", ["#2a2018", "#3e2c1e"], 0.6, bump=0.5, bump_scale=40)
    rocks = []
    for k in range(14):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1)
        r = bpy.context.active_object
        displaced(r, "VORONOI", 0.35, 0.55, seed + k)
        bpy.ops.object.shade_flat()
        r.scale = (1, 0.8 + rng.random() * 0.4, 0.6 + rng.random() * 0.25)
        bpy.ops.object.transform_apply(scale=True)
        r.data.materials.append(rust if k == 13 else rock_mat)
        rocks.append(r)
    col = collection_of(rocks, "rocks")
    scatter(None, col, 260, seed, scale=(0.03, 0.06), tilt=3.14, collection=True)
    scatter(None, col, 70, seed + 10, scale=(0.06, 0.12), tilt=3.14, collection=True, z=0.02)


def hills(rng, seed):
    ground(varied("clay", ["#5a3a26", "#7a5238", "#946545"], 0.95, bump=0.5, bump_scale=50))
    brick_mat = Mat("brick")
    speck = brick_mat.node("ShaderNodeTexVoronoi")
    speck.inputs["Scale"].default_value = 400
    base = brick_mat.ramp(brick_mat.mix(brick_mat.random(), brick_mat.noise(40), brick_mat.noise(9)), [(0, srgb("#7a2c18")), (0.5, srgb("#a3452a")), (1, srgb("#b9573a"))])
    dark = brick_mat.mix(speck.outputs["Distance"], base, base)
    brick_mat.set(**{"Base Color": dark, "Roughness": 0.9})
    brick_mat.bump(brick_mat.noise(300, 4), 0.35, 0.004)
    bpy.ops.mesh.primitive_cube_add(size=1)
    brick = bpy.context.active_object
    brick.scale = (0.2, 0.095, 0.064)
    bpy.ops.object.transform_apply(scale=True)
    bev = brick.modifiers.new("bev", "BEVEL")
    bev.width = 0.005
    bev.segments = 2
    bpy.ops.object.modifier_apply(modifier="bev")
    brick.data.materials.append(brick_mat.m)
    wood = varied("wood", ["#6a5236", "#8c6e48"], 0.8, bump=0.3, bump_scale=30)
    pallets = []
    tries = 0
    while len(pallets) < 7 and tries < 500:
        tries += 1
        x, y = (rng.random() * 2 - 1) * 0.85, (rng.random() * 2 - 1) * 1.1
        if any(math.hypot(a - x, b - y) < 0.6 for a, b, _ in pallets):
            continue
        pallets.append((x, y, (rng.random() - 0.5) * 0.6))
    for px, py, rot in pallets:
        # The pallet itself: a few boards.
        for b in range(5):
            bpy.ops.mesh.primitive_cube_add(size=1)
            board = bpy.context.active_object
            board.scale = (0.46, 0.08, 0.02)
            board.location = (px + (b - 2) * 0.095 * -math.sin(rot), py + (b - 2) * 0.095 * math.cos(rot), 0.01)
            board.rotation_euler.z = rot
            board.data.materials.append(wood)
        layers = 3 + rng.randrange(5)
        for l in range(layers):
            turned = l % 2 == 1
            for a in range(2):
                for c in range(4):
                    if l == layers - 1 and rng.random() < 0.3:
                        continue
                    lx, ly = (a - 0.5) * 0.205, (c - 1.5) * 0.1
                    angle = rot
                    if turned:
                        lx, ly = ly, lx
                        angle += math.pi / 2
                    o = brick.copy()
                    link(o)
                    o.location = (px + lx * math.cos(rot) - ly * math.sin(rot), py + lx * math.sin(rot) + ly * math.cos(rot), 0.052 + l * 0.065)
                    o.rotation_euler = ((rng.random() - 0.5) * 0.02, (rng.random() - 0.5) * 0.02, angle + (rng.random() - 0.5) * 0.04)
    for _ in range(9):
        o = brick.copy()
        link(o)
        o.location = ((rng.random() * 2 - 1) * 0.95, (rng.random() * 2 - 1) * 1.2, 0.032)
        o.rotation_euler.z = rng.random() * math.pi
    hide(brick)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.006, depth=0.04)
    tuft = bpy.context.active_object
    tuft.location.z = 0.02
    bpy.ops.object.transform_apply(location=True)
    tuft.data.materials.append(varied("weeds", ["#3b4a1c", "#5e6e2c"], 0.9, bump=0))
    scatter(None, hide(tuft), 160, seed, scale=(0.6, 1.4), tilt=0.5)


def fields(rng, seed):
    ground(varied("soil", ["#a07a34", "#c49a4a"], 0.95, bump=0.5, bump_scale=80))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=1)
    ear = bpy.context.active_object
    ear.scale = (0.0085, 0.0085, 0.05)
    bpy.ops.object.transform_apply(scale=True)
    for v in ear.data.vertices:  # grains along the head
        k = 1 + 0.2 * math.sin(v.co.z * 300) * math.cos(math.atan2(v.co.y, v.co.x) * 3)
        v.co.x *= k
        v.co.y *= k
    ear.location.z = 0.37
    bpy.ops.object.transform_apply(location=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=5, radius=0.0022, depth=0.34)
    stalk = bpy.context.active_object
    stalk.location.z = 0.17
    bpy.ops.object.transform_apply(location=True)
    gold = varied("wheat", ["#d6a422", "#e9be3a", "#f5d86c", "#dcae2c"], 0.5, bump=0.3, bump_scale=200, sheen=0.4)
    straw = varied("straw", ["#b08a44", "#d0aa60"], 0.7, bump=0)
    ear.data.materials.append(gold)
    stalk.data.materials.append(straw)
    awns = []
    for k in range(6):  # bristles fanning up from the ear
        a = k / 6 * 6.283
        bpy.ops.mesh.primitive_cylinder_add(vertices=3, radius=0.0006, depth=0.05, location=(math.cos(a) * 0.006, math.sin(a) * 0.006, 0.42))
        aw = bpy.context.active_object
        aw.rotation_euler = (math.sin(a) * -0.35, math.cos(a) * 0.35, 0)
        aw.data.materials.append(gold)
        awns.append(aw)
    bpy.ops.object.select_all(action="DESELECT")
    ear.select_set(True)
    stalk.select_set(True)
    for aw in awns:
        aw.select_set(True)
    bpy.context.view_layer.objects.active = ear
    bpy.ops.object.join()
    plant = bpy.context.active_object
    # Wind: the whole field leans one way, with each stalk a little off.
    lean = (rng.random() - 0.5) * 0.3
    plant.rotation_euler = (lean, 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    scatter(None, hide(plant), 1700, seed, scale=(0.8, 1.1), tilt=0.3)


def forest(rng, seed):
    ground(varied("floor", ["#1e2a12", "#33401c", "#4a4426"], 0.95, bump=0.6, bump_scale=60))
    # Pine: stacked spiky cones on a trunk.
    needles = varied("needles", ["#1f4a22", "#2e6632", "#3c7a3a", "#4c8a40"], 0.8, bump=0.6, bump_scale=120)
    trunk_mat = varied("trunk", ["#3a2818", "#4e3826"], 0.9, bump=0.4)
    parts = []
    for i in range(7):
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.15 * (1 - i * 0.12), depth=0.16, location=(0, 0, 0.1 + i * 0.065))
        c = bpy.context.active_object
        for v in c.data.vertices:
            if v.co.z < 0:  # spiky rim
                a = math.atan2(v.co.y, v.co.x)
                k = (1.0 if round(a / (2 * math.pi) * 24) % 2 else 0.6) * (0.85 + 0.3 * random.random())
                v.co.x *= k
                v.co.y *= k
                v.co.z += (k - 1) * 0.06
        c.rotation_euler.z = i * 0.6
        c.data.materials.append(needles)
        parts.append(c)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.018, depth=0.16, location=(0, 0, 0.08))
    t = bpy.context.active_object
    t.data.materials.append(trunk_mat)
    parts.append(t)
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    pine = bpy.context.active_object
    trees = []
    tries = 0
    while len(trees) < 70 and tries < 6000:
        tries += 1
        x, y = (rng.random() * 2 - 1) * 1.05, (rng.random() * 2 - 1) * 1.3
        if y < -0.25 and abs(x) < 0.6:
            continue  # the log pile's clearing (bottom of the tile)
        if math.hypot(x, y) < 0.3:
            continue  # the number token
        s = 0.75 + rng.random() * 0.6
        if any(math.hypot(a - x, b - y) < (s + sb) * 0.085 for a, b, sb in trees):
            continue
        trees.append((x, y, s))
        o = pine.copy()
        link(o)
        o.location = (x, y, 0)
        o.scale = (s, s, s * (0.9 + rng.random() * 0.3))
        o.rotation_euler.z = rng.random() * 6.28
    hide(pine)
    # Log pile: logs lying across the view so their cut ends face the camera.
    bark = Mat("bark")
    stretch = bark.node("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (1, 0.12, 1)
    tc = bark.node("ShaderNodeTexCoord")
    bark.link(tc.outputs["Object"], stretch.inputs["Vector"])
    bark_col = bark.ramp(bark.noise(60, 8, 0.7, stretch.outputs["Vector"]), [(0.3, srgb("#24170d")), (0.55, srgb("#4a3420")), (0.8, srgb("#6a5034"))])
    bark.set(**{"Base Color": bark_col, "Roughness": 0.95})
    bark.bump(bark.noise(90, 8, 0.7, stretch.outputs["Vector"]), 0.8, 0.01)
    rings = Mat("rings")
    wave = rings.node("ShaderNodeTexWave", wave_type="RINGS")
    wave.inputs["Scale"].default_value = 9
    wave.inputs["Distortion"].default_value = 3
    wave.inputs["Detail"].default_value = 3
    tc2 = rings.node("ShaderNodeTexCoord")
    rings.link(tc2.outputs["Object"], wave.inputs["Vector"])
    ring_col = rings.ramp(wave.outputs["Fac"], [(0, srgb("#b8844e")), (0.5, srgb("#d9aa6e")), (1, srgb("#e8c58c"))])
    rings.set(**{"Base Color": ring_col, "Roughness": 0.7})
    rings.bump(wave.outputs["Fac"], 0.15, 0.005)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1, depth=1)
    log = bpy.context.active_object
    log.data.materials.append(bark.m)
    log.data.materials.append(rings.m)
    for p in log.data.polygons:
        if abs(p.normal.z) > 0.9:
            p.material_index = 1
    log.rotation_euler = (math.pi / 2, 0, 0)  # axis along y: the ends face the camera
    bpy.ops.object.transform_apply(rotation=True)
    count, z, row = 6, 0.0, 0
    while count > 0 and row < 4:
        for i in range(count):
            rr = 0.065 * (0.85 + rng.random() * 0.3)
            o = log.copy()
            link(o)
            o.scale = (rr, 0.38 * (0.9 + rng.random() * 0.2), rr)
            o.location = ((i - (count - 1) / 2) * 0.14 + (rng.random() - 0.5) * 0.015, -0.72 + (rng.random() - 0.5) * 0.05, z + rr)
            o.rotation_euler.z = (rng.random() - 0.5) * 0.06
        z += 0.12
        count -= 1
        row += 1
    hide(log)
    bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=0.004, depth=0.05, location=(0, 0, 0.025))
    blade = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True)
    blade.data.materials.append(varied("fern", ["#1c3412", "#2e4a18", "#46602a"], 0.9, bump=0))
    scatter(None, hide(blade), 1400, seed, scale=(0.6, 1.4), tilt=0.6)


def pasture(rng, seed):
    ground(varied("turf", ["#2c5a14", "#3f7a1e"], 0.95, bump=0.3, bump_scale=60))
    # Grass blade: a tapered, bent strip.
    bpy.ops.mesh.primitive_plane_add(size=1)
    blade = bpy.context.active_object
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.subdivide(number_cuts=3)
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in blade.data.vertices:
        t = v.co.y + 0.5  # 0 at the root, 1 at the tip
        v.co = Vector((v.co.x * 0.008 * (1 - t * 0.85), t * t * 0.02, t * 0.065))
    blade.data.materials.append(varied("grass", ["#2f6a16", "#4c8c22", "#6ea62e", "#3a7a1a", "#86b23a"], 0.7, bump=0, sheen=0.2))
    scatter(None, hide(blade), 14000, seed, scale=(0.7, 1.5), tilt=0.35)
    # Sheep.
    wool = Mat("wool")
    curls = wool.node("ShaderNodeTexVoronoi")
    curls.inputs["Scale"].default_value = 900
    wool_col = wool.ramp(wool.noise(300, 4), [(0.3, srgb("#c9bfa8")), (0.6, srgb("#e6dfcf")), (0.9, srgb("#f2ede2"))])
    wool.set(**{"Base Color": wool_col, "Roughness": 1.0})
    wool.bsdf.inputs["Sheen Weight"].default_value = 0.7
    wool.bump(curls.outputs["Distance"], 1.0, 0.02)
    wool = wool.m
    face = varied("face", ["#1e1915", "#2e2620"], 0.75, bump=0.2, per_object=False)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=1)
    body = bpy.context.active_object
    displaced(body, "CLOUDS", 0.22, 0.12, seed)
    body.scale = (0.12, 0.08, 0.075)
    body.location.z = 0.13
    bpy.ops.object.transform_apply(scale=True, location=True)
    bpy.ops.object.shade_smooth()
    body.data.materials.append(wool)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=1)
    head = bpy.context.active_object
    head.scale = (0.045, 0.026, 0.03)
    head.location = (0.15, 0, 0.13)
    bpy.ops.object.transform_apply(scale=True, location=True)
    bpy.ops.object.shade_smooth()
    head.data.materials.append(face)
    legs = []
    for lx, ly in ((0.07, 0.04), (0.07, -0.04), (-0.07, 0.04), (-0.07, -0.04)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.011, depth=0.09, location=(lx, ly, 0.045))
        leg = bpy.context.active_object
        leg.data.materials.append(face)
        legs.append(leg)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [body, head, *legs]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    sheep = bpy.context.active_object
    flock = []
    heading = rng.random() * 6.28
    tries = 0
    while len(flock) < 9 and tries < 800:
        tries += 1
        x, y = (rng.random() * 2 - 1) * 0.8, (rng.random() * 2 - 1) * 1.05
        if math.hypot(x, y) < 0.32 or any(math.hypot(a - x, b - y) < 0.3 for a, b in flock):
            continue
        flock.append((x, y))
        o = sheep.copy()
        link(o)
        o.location = (x, y, 0)
        o.rotation_euler.z = heading + (rng.random() - 0.5) * 1.8
        s = 0.9 + rng.random() * 0.2
        o.scale = (s, s, s)
    hide(sheep)


def desert(rng, seed):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=360, y_subdivisions=360, size=6)
    sand = bpy.context.active_object
    off = Vector((seed * 1.3, seed * 0.7, 0))
    for v in sand.data.vertices:
        x, y = v.co.x, v.co.y
        warp = noise.noise(Vector((x * 0.6, y * 0.6, 0)) + off) * 0.9
        u = (x * 0.8 + y * 0.6 + warp) / 0.55
        f = u - math.floor(u)
        dune = f / 0.78 if f < 0.78 else 1 - (f - 0.78) / 0.22
        dune = dune * dune * (3 - 2 * dune)
        ripple = math.sin((-x * 0.6 + y * 0.8) * 95 + noise.noise(Vector((x * 3, y * 3, 1)) + off) * 4) * 0.003
        v.co.z = dune * 0.2 + noise.noise(Vector((x, y, 2)) + off) * 0.06 + ripple * 2
    bpy.ops.object.shade_smooth()
    sand.data.materials.append(varied("sand", ["#c48f4e", "#d9a964", "#e8c483"], 0.95, bump=0.3, bump_scale=400, per_object=False))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1)
    stone = bpy.context.active_object
    displaced(stone, "VORONOI", 0.3, 0.6, seed)
    stone.scale = (1, 0.8, 0.55)
    bpy.ops.object.transform_apply(scale=True)
    stone.data.materials.append(varied("stone", ["#5a4630", "#7a634a", "#8e7a60"], 0.85, bump=0.6))
    scatter(None, hide(stone), 3, seed, scale=(0.03, 0.07), tilt=3.14, z=0.1)


# Per-terrain exposure, so dark and light terrains still read apart on the board.
EXPOSURE = {"fields": 0.95, "forest": 1.0, "mountains": 0.7}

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
            camera_and_sun(sc)
            BUILDERS[t](random.Random(seed), seed)
            sc.render.filepath = f"{out}/{t}-{v}.webp"
            bpy.ops.render.render(write_still=True)
            print(f"TILE {t}-{v}")


main()
