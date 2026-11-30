"""Eevee review shots of the story bible's plants (research/story/PLANT_MODELS.md).

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/plants/render_plants.py -- <out_dir> [res] [--only vault,island,riders,items]
  python3 tools/blender/plants/sheet_plants.py <out_dir> research/look/plants

Needs the built vault, story and factions groups (tools/blender/build/blend/*.blend), tools/blender/build/monkey.blend
and spikes/items/items_preview.blend. Label quads (`*_label`) carry the game's text, so here they are blank paper,
and the billboard's is hidden to show the paint baked under it; the sheet pairs these with captures from the game.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "factions"))
sys.path.insert(0, os.path.join(HERE, "..", "fauna"))
import fac_common as F  # noqa: E402
import shots  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/plant_shots"
RES = int(argv[1]) if len(argv) > 1 and argv[1].isdigit() else 600
ONLY = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
os.makedirs(OUT, exist_ok=True)
BLEND = lambda g: os.path.join(F.BUILD, "blend", g + ".blend")
FLOOR, SANDC, WALLC = (0.72, 0.64, 0.49), (0.79, 0.70, 0.51), (0.14, 0.3, 0.22)
SHELF = (0.08, 0.64, 1.2, 1.76)                           # vault_story.py: where the rows of filing crates stand
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
O = bpy.data.objects
want = lambda n: ONLY is None or n in ONLY


def stage(aspect=4 / 3, ground=FLOOR):
    for o in list(O):
        if o.name.startswith("shot_"):
            bpy.data.objects.remove(o)
    return shots.stage((int(RES * aspect), RES), ground=ground, samples=48)


def clear():
    for o in list(O):
        if not o.name.startswith("shot_"):
            bpy.data.objects.remove(o, do_unlink=True)


def kit(group, keep):
    """append a group's assets, keep these (a name may repeat: one copy each); returns {name: [roots]}"""
    out = {}
    for name in keep:
        with bpy.data.libraries.load(BLEND(group), link=False) as (src, dst):
            dst.objects = list(src.objects)
        for o in dst.objects:
            sc.collection.objects.link(o)
        roots = [o for o in dst.objects if o.parent is None and "asset" in o.keys()]
        for root in roots:
            if root["asset"] == name and name not in [r["asset"] for r in out.get(name, [])][len(out.get(name, [])):]:
                out.setdefault(name, []).append(root)
                roots = [r for r in roots if r is not root]
                break
        for root in roots:
            for c in list(root.children_recursive) + [root]:
                bpy.data.objects.remove(c, do_unlink=True)
    bpy.context.view_layer.update()
    return out


def node(root, part, kinds=("part", "point", "partmesh")):
    return next(c for c in root.children_recursive if c.get("part") == part and c.get("kind") in kinds)


def wall(x0, x1, h=3.2, y=0.12):
    """a slab of vault wall behind a wall piece (the plaster is 0.12 behind the wall line)"""
    me = bpy.data.meshes.new("wall")
    me.from_pydata([(x0, y, 0), (x1, y, 0), (x1, y, h), (x0, y, h)], [], [(0, 1, 2, 3)])
    m = bpy.data.materials.new("wall")
    next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*shots._lin(WALLC), 1)
    me.materials.append(m)
    ob = bpy.data.objects.new("wall", me); sc.collection.objects.link(ob)


def monkey(tag, at, yaw=0.0):
    a = F.Actor(F.MONKEY_BLEND, F.BUSINESSMAN, tag, at, yaw)
    a.frame = a.clip("idle"); F.pose([a], a.frame)
    return a


def shoot(name, view, focus, dist, fov=None):
    shots.aim(view, focus, dist)
    if fov:
        sc.camera.data.angle_y = math.radians(fov)
    shots.shoot(os.path.join(OUT, name + ".png")); print("@@ shot", name)


if want("vault"):
    stage(); k = kit("vault", ["fac_bottle_rack"]); wall(-1.2, 1.2, y=0.36); monkey("s", (1.2, -0.4, 0), math.radians(20))
    shoot("rack", "q34", (0.3, 0, 0.75), 6.2); clear()
    stage(aspect=16 / 9); k = kit("vault", ["wall_coat_hooks"]); wall(-1.4, 1.4)
    shoot("hooks", "front", (0, 0, 1.63), 3.0); shoot("hooks_q34", "q34", (0, 0, 1.63), 3.2); clear()
    stage(ground=(0.42, 0.24, 0.17)); k = kit("vault", ["prop_newspaper"])
    shoot("newspaper", "raid", (0, 0, 0.02), 40, 0.95); clear()
    for name, ang in (("panel_shut", 0.0), ("panel_open", -1.9)):
        stage(); k = kit("vault", ["wall_panel_newer"] + ["filing_crate"] * 12); wall(-2.6, 2.6)
        node(k["wall_panel_newer"][0], "panel_leaf", ("part",)).rotation_euler.z = ang      # three.js rotation.y
        for i, crate in enumerate(k["filing_crate"]):                                       # as story/plants.ts stacks them
            crate.location = (-0.5 + (i % 3) * 0.5, -0.16, SHELF[i // 3])
            crate.hide_render = ang == 0.0
            for c in crate.children_recursive:
                c.hide_render = ang == 0.0
        monkey("s", (2.0, -1.2, 0), math.radians(-30))
        shoot(name, "q34" if ang else "front", (0.3, 0, 1.3), 11.5); clear()

if want("island"):
    stage(ground=SANDC); k = kit("story", ["story_brass_plate"])
    shoot("plate", "front", (0, 0, 0.6), 1.5); clear()
    stage(ground=(0.42, 0.24, 0.17)); k = kit("story", ["story_paperweight"])
    shoot("paperweight", "q34", (0, 0, 0.08), 0.75); shoot("paperweight_raid", "raid", (0, 0, 0.07), 40, 0.42); clear()
    stage(aspect=16 / 9, ground=(0.2, 0.42, 0.46)); k = kit("story", ["landmark_ferris", "landmark_billboard"])
    # as the game stands them (world/storyprops.ts STORY_PROPS): the hoarding 10 m west and 13.6 m inshore of the wheel, turned 0.15 rad to it
    k["landmark_billboard"][0].location = (-10, 13.6, 0.12); k["landmark_billboard"][0].rotation_euler = (0, 0, 0.15)
    node(k["landmark_billboard"][0], "billboard_label", ("part",)).hide_render = True
    monkey("s", (-5.5, -5.5, 0), math.radians(10))
    shoot("landmark_front", "front", (-3.5, 0, 8.6), 64, 20); shoot("landmark_q34", "q34", (-3.5, 4, 8.6), 66, 22)
    shoot("billboard", "front", (-10, 13.6, 4.4), 30, 18); clear()

if want("riders"):
    stage(ground=(0.52, 0.42, 0.3)); k = kit("factions", ["npc_robot_r1", "prop_tape_strip"])
    r1 = k["npc_robot_r1"][0]
    node(r1, "panel", ("part",)).rotation_euler.x = -1.9
    k["prop_tape_strip"][0].location = node(r1, "tape_slot", ("point",)).matrix_world.translation
    shoot("tape", "q34", (0.2, -0.2, 0.75), 6.0); shoot("tape_raid", "raid", (0.2, -0.3, 0.6), 40, 3.6); clear()
    stage(ground=(0.36, 0.5, 0.26)); k = kit("factions", ["cont_alien_pod", "prop_voucher"])
    pod = k["cont_alien_pod"][0]
    node(pod, "lid", ("part",)).rotation_euler.x = -1.9
    k["prop_voucher"][0].location = node(pod, "voucher_slot", ("point",)).matrix_world.translation
    k["prop_voucher"][0].rotation_euler = (0, 0, math.radians(-20))
    shoot("voucher", "raid", (0, -0.1, 0.5), 40, 2.4); clear()

if want("items"):
    stage(aspect=16 / 9, ground=SANDC)
    names = ["warden_crate", "empty_bottle", "bottle_note", "voucher"]
    with bpy.data.libraries.load(os.path.join(F.ROOT, "spikes", "items", "items_preview.blend"), link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n in names]
    for o in dst.objects:
        sc.collection.objects.link(o)
        o.location = ((names.index(o.name) - 1.5) * 0.62 + (0.15 if o.name == "warden_crate" else 0), 0, 0); o.rotation_euler = (0, 0, math.radians(-16))
    shoot("items", "raid", (0.1, 0, 0.15), 40, 2.2); clear()
