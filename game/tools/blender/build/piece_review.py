"""Review shots of single kit pieces: the gameplay frame, the same angle up close, a low 3/4, and any extra views.

  blender -b tools/blender/build/blend/<group>.blend --python-exit-code 1 -P tools/blender/build/piece_review.py -- <out_dir> [--only a,b] [--res 640]
  python3 tools/blender/build/piece_sheet.py <out_dir> research/look/level/assets

Every asset in the open .blend that has an entry in PIECES below is shot on its own, standing where the game stands it
(origin on the ground, or on the waterline), with the businessman beside it for scale: MONKEY_BLEND names monkey.blend
(default tools/blender/build/monkey.blend; run build_monkey.py first), GORILLA_BLEND gorilla.blend for the boss props.
`game` is the real frame: pitch 55, yaw -30, FOV 24, 40 u back, 16:9. `raid` is that angle through a long lens.
Writes <asset>__<view>.png and shots.json (triangles, size, nodes) for the sheet.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "fauna"))
sys.path.insert(0, os.path.join(HERE, "..", "factions"))
import shots  # noqa: E402
import fac_common as F  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0]
ONLY = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
RES = int(argv[argv.index("--res") + 1]) if "--res" in argv else 640
os.makedirs(OUT, exist_ok=True)
SAND, GRASS, DIRT = shots.SAND, (0.45, 0.58, 0.3), (0.62, 0.5, 0.36)
LID_OPEN = -1.9

# asset -> ground, where the monkey stands (x, y, yaw degrees) or None, "sea" for a water stage, extra (view, caption)
# shots, a gorilla (x, y, yaw, scale) for the boss props, yaw: the game's placement yaw (radians), used for the two
# gameplay-angle shots only (the monkey turns with the piece)
PIECES = {
    "lighthouse": dict(ground=SAND, monkey=(-2.6, -1.6, 20), extra=[("north", "landward side: the door")]),
    "beacon_tower": dict(ground=GRASS, monkey=(-2.4, -2.0, 20), extra=[("top", "from straight above")]),
    "water_tower": dict(ground=DIRT, monkey=(-3.0, -2.4, 20), extra=[("top", "from straight above"), ("east", "east side: the ladder")]),
    "sos_mast": dict(ground=SAND, monkey=(3.0, -0.3, -25), extra=[("top", "from straight above: the stones")]),
    "prop_rum_ship": dict(sea=True, monkey=(0.9, 1.6, 200), monkey_z=1.0, yaw=1.05, extra=[("top", "from straight above: the deck"), ("north", "from astern"), ("bow", "from ahead")], wide=True),
    "molasses_drum": dict(ground=DIRT, monkey=(1.3, 0.2, -20), gorilla=(-2.6, 0.9, 40, 1.35)),
    "molasses_drum_burst": dict(ground=DIRT, monkey=(1.9, 0.4, -20), extra=[("top", "from straight above")]),
    "crate_thrown": dict(ground=DIRT, monkey=(1.7, 0.2, -20), gorilla=(-2.8, 0.9, 40, 1.35)),
    "crate_thrown_cracked": dict(ground=DIRT, monkey=(1.7, 0.2, -20)),
    "crate_debris": dict(ground=DIRT, monkey=(2.2, 0.3, -20)),
    "sandbags_burst": dict(ground=DIRT, monkey=(2.4, -0.9, -20)),
    "walkie_talkie": dict(ground=DIRT, monkey=None, stand=0.5, extra=[("back", "the back")]),
    "foreman_ledger": dict(ground=DIRT, monkey=None, extra=[("top", "from straight above")]),
}
VIEWS = {"game": (55, -30, 24), "north": (14, 180, 30), "east": (12, 90, 30), "back": (14, 215, 30), "bow": (18, 0, 30)}     # pitch, yaw, fov (three.js yaw: 0 looks from +z)

sc = bpy.context.scene
O = bpy.data.objects
roots = {o["asset"]: o for o in O if o.type == "EMPTY" and o.parent is None and "asset" in o.keys()}
todo = [n for n in PIECES if n in roots and (ONLY is None or n in ONLY)]
for o in O:
    o.hide_render = True


def show(root, on):
    for c in [root] + list(root.children_recursive):
        c.hide_render = not on


def bounds(root):
    pts = [c.matrix_world @ Vector(v) for c in root.children_recursive if c.type == "MESH" for v in c.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def fit(view, lo, hi, pad=1.16):
    """aim at the box and return the FOV that just holds it from this view"""
    cam = sc.camera
    inv = cam.matrix_world.inverted()
    ax = ay = 0.0
    for x in (lo.x, hi.x):
        for y in (lo.y, hi.y):
            for z in (lo.z, hi.z):
                p = inv @ Vector((x, y, z))
                ax, ay = max(ax, abs(p.x / -p.z)), max(ay, abs(p.y / -p.z))
    asp = sc.render.resolution_x / sc.render.resolution_y
    cam.data.angle_y = 2 * math.atan(max(ay, ax / asp) * pad)


def aim(view, focus, dist):
    if view in VIEWS:
        pitch, yaw, fov = VIEWS[view]
        cam = sc.camera
        cam.data.angle_y = math.radians(fov)
        p, y = math.radians(pitch), math.radians(yaw)
        off3 = Vector((dist * math.cos(p) * math.sin(y), dist * math.sin(p), dist * math.cos(p) * math.cos(y)))
        f = Vector(focus)
        cam.location = f + Vector((off3.x, -off3.z, off3.y))
        cam.rotation_euler = (f - cam.location).to_track_quat("-Z", "Y").to_euler()
    else:
        shots.aim(view, focus, dist)
    bpy.context.view_layer.update()


report = {}
for name in todo:
    cfg, root = PIECES[name], roots[name]
    show(root, True)
    bpy.context.view_layer.update()
    lo, hi = bounds(root)
    size = hi - lo
    c = (lo + hi) / 2
    wide = cfg.get("wide", False)
    for o in list(O):
        if o.name.startswith("shot_"):
            bpy.data.objects.remove(o)
    actors = []

    def stage(w, h):
        for o in list(O):
            if o.name.startswith("shot_"):
                bpy.data.objects.remove(o)
        gob = shots.stage((w, h), ground=cfg.get("ground", SAND), samples=48, water=3.0 if cfg.get("sea") else None)
        if cfg.get("sea"):                                # the cove's water, not the crocodile's pond
            ws = next(n for n in bpy.data.objects["shot_water"].data.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            ws.inputs["Base Color"].default_value = (0.05, 0.36, 0.46, 1)
            ws.inputs["Alpha"].default_value = 0.86
        return gob

    stage(RES, RES)
    if cfg.get("stand"):
        root.location.z = cfg["stand"]
    if cfg.get("monkey"):
        mx, my, myaw = cfg["monkey"]
        mz = cfg.get("monkey_z", 0.0)
        m = F.Actor(F.MONKEY_BLEND, F.BUSINESSMAN, "rv_" + name, (mx, my, mz), math.radians(myaw))
        m.frame = m.clip("idle")
        actors.append(m)
    if cfg.get("gorilla") and os.path.exists(F.GORILLA_BLEND):
        gx, gy, gyaw, gs = cfg["gorilla"]
        gr = F.Actor(F.GORILLA_BLEND, F.BRUTE, "rg_" + name, (gx, gy, 0), math.radians(gyaw), gs)
        gr.frame = gr.clip("idle")
        actors.append(gr)
    if actors:
        F.pose(actors, actors[0].frame)
    lo2, hi2 = Vector(lo), Vector(hi)
    if cfg.get("stand"):
        lo2.z += cfg["stand"]; hi2.z += cfg["stand"]
    for a_ in actors:                                     # frame the scale figure too
        p = a_.rig.location
        h = 2.0 * a_.rig.scale.x * (1.5 if "rg_" in a_.tag else 1.0)
        lo2 = Vector((min(lo2.x, p.x - 0.6), min(lo2.y, p.y - 0.6), min(lo2.z, 0)))
        hi2 = Vector((max(hi2.x, p.x + 0.6), max(hi2.y, p.y + 0.6), max(hi2.z, h)))
    c2 = (lo2 + hi2) / 2
    made = []

    def shoot(view, caption, w, h, focus, dist, fitbox=True, fov=None):
        sc.render.resolution_x, sc.render.resolution_y = w, h
        aim(view, focus, dist)
        if fitbox:
            fit(view, lo2, hi2)
        if fov:
            sc.camera.data.angle_y = math.radians(fov)
        path = os.path.join(OUT, f"{name}__{view}.png")
        shots.shoot(path)
        made.append((view, caption))
        print("@@ shot", name, view)

    # the real gameplay frame: the hero (the scale monkey, or the piece's foot) at the centre, like the game's camera
    hero = Vector((actors[0].rig.location.x, actors[0].rig.location.y, 0.9)) if actors and not wide else Vector((c.x, c.y, min(1.0, hi.z / 2)))
    aw = int(RES * (1.5 if wide else 1.0))
    yaw = cfg.get("yaw", 0.0)
    if yaw:                                               # as the game places it: three.js rotation.y = a turn about z here
        from mathutils import Matrix
        Rz = Matrix.Rotation(yaw, 4, "Z")
        root.rotation_euler = (0, 0, yaw)
        keep = [(a_, a_.rig.location.copy(), a_.rig.rotation_euler.copy()) for a_ in actors]
        for a_ in actors:
            a_.rig.location = Rz @ a_.rig.location
            a_.rig.rotation_euler.z += yaw
        if actors:
            F.pose(actors, actors[0].frame)
        bpy.context.view_layer.update()
        box_keep = (lo2.copy(), hi2.copy())
        rl, rh = bounds(root)
        lo2, hi2 = rl, rh
    shoot("game", "the gameplay frame (pitch 55, yaw -30, FOV 24, 40 u)" + (f", placed at yaw {yaw}" if yaw else ""), int(RES * 16 / 9), RES, (lo2 + hi2) / 2 if yaw else hero, 40, fitbox=False, fov=24)
    shoot("raid", "gameplay angle, long lens", aw, RES, (lo2 + hi2) / 2, 40)
    if yaw:
        root.rotation_euler = (0, 0, 0)
        for a_, loc, rot in keep:
            a_.rig.location, a_.rig.rotation_euler = loc, rot
        if actors:
            F.pose(actors, actors[0].frame)
        bpy.context.view_layer.update()
        lo2, hi2 = box_keep
    shoot("q34", "low 3/4", aw, RES, c2, max(14.0, size.length * 2.2))
    for view, cap in cfg.get("extra", []):
        shoot(view, cap, aw, RES, c2, 40 if view == "top" else max(14.0, size.length * 2.2))
    parts = sorted(o.get("part") for o in root.children_recursive if o.get("kind") == "part")
    points = sorted(o.get("part") for o in root.children_recursive if o.get("kind") == "point")
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in root.children_recursive if o.type == "MESH")
    report[name] = dict(tris=tris, size=[round(size.x, 2), round(size.y, 2), round(size.z, 2)], lo=[round(v, 2) for v in lo], hi=[round(v, 2) for v in hi],
                        parts=parts, points=points, shots=made)
    for a_ in actors:
        for o in list(a_.obs.values()) + [w[0] for w in a_.worn] + a_.body:
            bpy.data.objects.remove(o, do_unlink=True)
    root.location.z = 0
    show(root, False)

old = {}
jp = os.path.join(OUT, "shots.json")
if os.path.exists(jp):
    old = json.load(open(jp))
old.update(report)
json.dump(old, open(jp, "w"), indent=1)
print("@@ done", len(report))
