"""Render the icon pass for every model in the library .blend (same camera and lights for all).

  blender -b spikes/items/items.blend --python-exit-code 1 --python tools/items/render.py -- [--only id,id] [--res 512] [--samples 128] [--shadow] [--raw dir]

Icon spec (G1.5 row 08, POLISH_FINDINGS 6): one orthographic camera for every icon, 30 degrees down and 35 degrees
off the front, a soft key light, a transparent background and nothing but the object in the frame. The pass is
rendered at 512 and compose.py reduces it to the 256 x 256 icon.
Writes spikes/items/raw/<id>_obj.png (model, transparent). --shadow also writes <id>_shadow.png (a contact shadow
alpha); it is off by default, because the UI puts its own rarity shadow under an icon and a baked ground shadow
would become part of that shape.
"""
import math
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return argv[argv.index(name) + 1] if name in argv else default


ONLY = set(arg("--only", "").split(",")) - {""}
RES = int(arg("--res", 512))
SAMPLES = int(arg("--samples", 128))
SHADOW = "--shadow" in argv
RAW = arg("--raw", os.path.join(ROOT, "spikes", "items", "raw"))
os.makedirs(RAW, exist_ok=True)

# ---- the one camera: orthographic 3/4 view, 30 degrees down, 35 degrees off the front
CAM_AZ, CAM_EL, CAM_DIST = math.radians(35), math.radians(30), 6.0
FILL_MIN, FILL_MAX = 0.68, 0.88          # share of the frame the longest side takes (small -> big items)
SIZE_MIN, SIZE_MAX = 0.11, 0.50          # metres mapped onto that range (log scale)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
gpu = False
for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
    try:
        prefs.compute_device_type = backend
        prefs.get_devices()
        devs = [d for d in prefs.devices if d.type == backend]
        if devs:
            for d in prefs.devices:
                d.use = d.type == backend
            gpu = True
            break
    except TypeError:
        pass
scene.cycles.device = "GPU" if gpu else "CPU"
print("@@ cycles device:", backend if gpu else "CPU")
scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = RES
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.view_settings.gamma = 1.0

rig = bpy.data.collections.new("IconRig")
scene.collection.children.link(rig)

cam_data = bpy.data.cameras.new("IconCam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 1.0
cam_data.clip_start, cam_data.clip_end = 0.1, 50
cam = bpy.data.objects.new("IconCam", cam_data)
rig.objects.link(cam)
view_dir = Vector((math.sin(CAM_AZ) * math.cos(CAM_EL), -math.cos(CAM_AZ) * math.cos(CAM_EL), math.sin(CAM_EL)))
cam.rotation_euler = view_dir.to_track_quat("Z", "Y").to_euler()
scene.camera = cam
right = Vector((math.cos(CAM_AZ), math.sin(CAM_AZ), 0.0))
up = view_dir.cross(right).normalized()
if up.z < 0:
    up = -up


def area(name, loc, size, energy, color):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "DISK"
    data.size = size
    data.energy = energy
    data.color = color
    ob = bpy.data.objects.new(name, data)
    ob.location = loc
    ob.rotation_euler = Vector(loc).to_track_quat("Z", "Y").to_euler()   # aim at the origin
    rig.objects.link(ob)
    return ob


key = area("Key", (-1.9, -2.3, 3.1), 2.0, 350, (1.0, 0.96, 0.88))
fill = area("Fill", (3.2, -1.6, 0.9), 3.5, 60, (0.8, 0.88, 1.0))
rim = area("Rim", (1.5, 2.9, 2.3), 1.6, 460, (1.0, 0.97, 0.92))
top = area("ShadowTop", (0.0, 0.0, 4.0), 3.0, 300, (1.0, 1.0, 1.0))
# Light rigs, picked per model by its "icon_rig" property: watts for the key, fill and rim, and the sky strength.
# "gun" (icons v2, research/look/icons_v2/NOTES.md) is for the mostly black guns: more than twice the key and nine
# times the rim, so the top faces go light, the sides stay dark and the form reads at 58 px.
RIGS = {
    "item": {"key": 350, "fill": 60, "rim": 460, "sky": 0.42},
    "gun": {"key": 900, "fill": 90, "rim": 4000, "sky": 0.5},
}
LIGHTS = {"key": key, "fill": fill, "rim": rim}

world = bpy.data.worlds.new("IconWorld")
scene.world = world
nt = world.node_tree
bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
tc = nt.nodes.new("ShaderNodeTexCoord")
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
rampn = nt.nodes.new("ShaderNodeValToRGB")
mp = nt.nodes.new("ShaderNodeMapRange")
nt.links.new(tc.outputs["Generated"], sep.inputs[0])
nt.links.new(sep.outputs["Z"], mp.inputs["Value"])
mp.inputs["From Min"].default_value = -1.0
mp.inputs["From Max"].default_value = 1.0
nt.links.new(mp.outputs["Result"], rampn.inputs["Fac"])
cr = rampn.color_ramp
cr.elements[0].position, cr.elements[0].color = 0.0, (0.16, 0.13, 0.12, 1)
cr.elements[1].position, cr.elements[1].color = 1.0, (0.62, 0.72, 0.9, 1)
mid = cr.elements.new(0.52)
mid.color = (0.95, 0.93, 0.88, 1)
nt.links.new(rampn.outputs["Color"], bg.inputs["Color"])
bg.inputs["Strength"].default_value = 0.42

pm = bpy.data.meshes.new("ShadowCatcher")
pm.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
plane = bpy.data.objects.new("ShadowCatcher", pm)
plane.is_shadow_catcher = True
rig.objects.link(plane)

ANCHORS = {}        # where each pinned point landed, (u, v) from the top left: spikes/items/icon_anchors.json
models = [o for o in scene.objects if o.type == "MESH" and "kind" in o.keys()]
for o in models:
    o.hide_render = True

for ob in models:
    if ONLY and ob.name not in ONLY:
        continue
    rm = Euler([math.radians(a) for a in ob["icon_rot"]], "XYZ").to_matrix()
    # "icon_roll": degrees turned in the picture plane after the pose, anticlockwise on screen (a gun's diagonal)
    rm = Matrix.Rotation(math.radians(ob.get("icon_roll", 0.0)), 3, view_dir) @ rm
    rot = rm.to_euler("XYZ")
    rig_spec = RIGS[ob.get("icon_rig", "item")]
    for name, light in LIGHTS.items():
        light.data.energy = rig_spec[name]
    bg.inputs["Strength"].default_value = rig_spec["sky"]
    pts = [rm @ v.co for v in ob.data.vertices]
    zmin = min(p.z for p in pts)
    # "icon_focus": a box in the model's own coordinates (x0, y0, z0, x1, y1, z1). Only what lies inside it is
    # framed, so the rest of the model may run out of the picture (a long gun's barrel and stock, gunpose.py).
    box = ob.get("icon_focus")
    if box:
        pts = [rm @ v.co for v in ob.data.vertices if all(box[i] <= v.co[i] <= box[i + 3] for i in range(3))]
    shift = ob.get("icon_shift", 0.0)   # frames the picture is moved up (a gun sits above its cell's name band)
    us = [p.dot(right) for p in pts]
    vs = [p.dot(up) for p in pts]
    w, h = max(us) - min(us), max(vs) - min(vs)
    size = max(ob.dimensions)
    k = (math.log(size) - math.log(SIZE_MIN)) / (math.log(SIZE_MAX) - math.log(SIZE_MIN))
    fill_frac = ob.get("icon_fill", FILL_MIN + (FILL_MAX - FILL_MIN) * max(0.0, min(1.0, k)))
    if "icon_scale" in ob.keys():       # frames per model unit, instead of a share of the frame (gunpose.py)
        fill_frac = ob["icon_scale"] * max(w, h)
    s = fill_frac / max(w, h)
    ob.rotation_euler = rot
    ob.scale = (s, s, s)
    ob.location = (0, 0, -zmin * s)
    cu = (max(us) + min(us)) / 2 * s
    cv = (max(vs) + min(vs)) / 2 * s + (-zmin * s) * up.z
    lens = ob.get("icon_lens", 0.0)
    if lens:
        # "icon_lens": a perspective camera of this focal length (mm, 36 mm sensor) instead of the orthographic one,
        # for depth along a gun. The model is centred on the view axis and the camera backs off until the model's
        # outline takes fill_frac of the frame; a few rounds settle it, because perspective moves the outline.
        cam_data.type = "PERSP"
        cam_data.sensor_fit = "HORIZONTAL"
        cam_data.sensor_width = 36.0
        cam_data.lens = lens
        world = [Vector(ob.location) + p * s for p in pts]
        centre = sum(world, Vector()) / len(world)
        dist = lens / 36.0 * max(w, h) * s / fill_frac
        aim = centre.copy()
        # "icon_anchor": (x, y, z, u, v): this point of the model lands at (u, v) of the frame, from the top left,
        # instead of the framed part being centred. A gun's muzzle is pinned this way (gunpose.py).
        anchor = ob.get("icon_anchor")
        pin = Vector(ob.location) + (rm @ Vector(anchor[:3])) * s if anchor else None

        def project(q, eye):
            depth = (eye - q).dot(view_dir)
            return Vector(((q - eye).dot(right) / depth * lens / 36.0, (q - eye).dot(up) / depth * lens / 36.0))

        for _ in range(12):
            eye = aim + view_dir * dist
            seen = [project(q, eye) for q in world]
            px, py = [q.x for q in seen], [q.y for q in seen]
            if pin:     # pinned: the framed part runs from the pin to fill_frac of the frame, rightwards and downwards
                at = project(pin, eye)
                off = at - Vector((anchor[3] - 0.5, 0.5 - anchor[4]))
                grow = max((max(px) - at.x) / (fill_frac - anchor[3]), (at.y - min(py)) / (fill_frac - anchor[4]))
            else:
                off = Vector(((max(px) + min(px)) / 2, (max(py) + min(py)) / 2 + shift))
                grow = max(max(px) - min(px), max(py) - min(py)) / fill_frac
            aim += (right * off.x + up * off.y) * dist * 36.0 / lens
            dist *= grow
        cam.location = aim + view_dir * dist
        if pin:
            at = project(pin, cam.location)
            ANCHORS[ob.name] = [round(at.x + 0.5, 4), round(0.5 - at.y, 4)]
    else:
        cam_data.type = "ORTHO"
        cam.location = right * cu + up * (cv - 0.012 - shift) + view_dir * CAM_DIST
    ob.hide_render = False
    # pass 1: the model
    plane.hide_render = True
    ob.visible_camera = True
    for l in (key, fill, rim):
        l.hide_render = False
    top.hide_render = True
    scene.render.filepath = os.path.join(RAW, ob.name + "_obj.png")
    bpy.ops.render.render(write_still=True)
    if SHADOW:      # pass 2: contact shadow only (soft top light + sky on a shadow catcher)
        plane.hide_render = False
        ob.visible_camera = False
        for l in (key, fill, rim):
            l.hide_render = True
        top.hide_render = False
        scene.render.filepath = os.path.join(RAW, ob.name + "_shadow.png")
        bpy.ops.render.render(write_still=True)
    ob.hide_render = True
    ob.visible_camera = True
    ob.rotation_euler = (0, 0, 0)
    ob.scale = (1, 1, 1)
    ob.location = (0, 0, 0)
    print(f"@@ rendered {ob.name}  fill {fill_frac:.2f}")
if ANCHORS:         # a record for tools/items/muzzle_check.py; a partial run updates its own entries
    import json
    ap = os.path.join(ROOT, "spikes", "items", "icon_anchors.json")
    merged = json.load(open(ap)) if os.path.exists(ap) else {}
    merged.update(ANCHORS)
    json.dump(merged, open(ap, "w"), indent=1)
