"""Eevee review shots for the factions assets (Factions v0.2): the Rum Runners' gear on a monkey and on a gorilla, the
longboat with a crew, the treasure chest, R-1, the crash site, and the Zapper in hand.

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/factions/render_factions.py -- <out_dir> [res] [--only pirate,gorilla,...]
  python3 tools/blender/factions/sheet_factions.py <out_dir> research/look/factions

Needs tools/blender/build/{monkey,gorilla,wearables}.blend, tools/blender/build/blend/factions.blend and
public/models/guns/zapper.glb (run the builds first). Everything is placed the way the game places it: gear on the
sockets (fac_common.py), kit pieces at their origins, the gun at the hand socket at GUN_SCALE.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "fauna"))
import fac_common as F  # noqa: E402
import shots  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/fac_shots"
RES = int(argv[1]) if len(argv) > 1 and argv[1].isdigit() else 560
ONLY = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
os.makedirs(OUT, exist_ok=True)
GUN_SCALE = 0.65
KIT_BLEND = os.path.join(F.BUILD, "blend", "factions.blend")
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
O = bpy.data.objects
STAGE = {}


def stage(ground=shots.SAND, water=None, aspect=4 / 3, res=None):
    for o in list(O):
        if o.name.startswith("shot_"):
            bpy.data.objects.remove(o)
    return shots.stage((int((res or RES) * aspect), res or RES), ground=ground, samples=48, water=water)


def clear():
    for o in list(O):
        if not o.name.startswith("shot_"):
            bpy.data.objects.remove(o, do_unlink=True)


def shoot(name, view, focus, dist, fov=None):
    shots.aim(view, focus, dist)
    if fov:
        sc.camera.data.angle_y = math.radians(fov)
    shots.shoot(os.path.join(OUT, name + ".png"))
    print("@@ shot", name)


def want(name):
    return ONLY is None or name in ONLY


def pirate(tag, at=(0, 0, 0), yaw=0.0, head="tricorn", eyepatch=True, coat=True, cutlass=True, parts=None, clip="idle", t=0.0, scale=1.0):
    a = F.Actor(F.MONKEY_BLEND, parts or F.BANDIT, tag, at, yaw, scale)
    if head:
        a.wear(head, "head")
    if eyepatch:
        a.wear("eyepatch", "face")
    if coat:
        a.wear("pirate_coat", "body")
    if cutlass:
        a.wear("cutlass", "hand")
    a.frame = a.clip(clip, t)
    return a


def gorilla(tag, at=(0, 0, 0), yaw=0.0, clip="idle", t=0.0):
    g = F.Actor(F.GORILLA_BLEND, F.BRUTE, tag, at, yaw)
    fit = lambda wid: dict(O[wid + "_" + tag]["gorilla"])
    g.wear("tricorn", "head", 1.0)
    f = fit("tricorn")
    g.worn[-1] = (g.worn[-1][0], g.worn[-1][1], Matrix.Scale(f["scale"], 4))
    g.wear("cutlass", "hand", 1.0)
    f = fit("cutlass")
    g.worn[-1] = (g.worn[-1][0], g.worn[-1][1], Matrix.Rotation(math.radians(f["rotX"]), 4, "X") @ Matrix.Scale(f["scale"], 4))
    g.frame = g.clip(clip, t)
    return g


# ---------------------------------------------------------------- the Rum Runners' gear
if want("pirate"):
    stage()
    a = pirate("a")
    F.pose([a], a.frame)
    shoot("pirate_front", "q34", (-0.1, -0.1, 1.05), 6.4)
    shoot("pirate_raid", "raid", (0, -0.1, 0.95), 40, 4.4)
    a.rig.rotation_euler = (0, 0, math.radians(150)); F.pose([a], a.frame)
    shoot("pirate_back", "q34", (0, 0, 1.05), 6.4)
    a.rig.rotation_euler = (0, 0, math.radians(-75)); F.pose([a], a.frame)
    shoot("pirate_side", "q34", (0, 0, 1.05), 6.4)
    clear()
    for i, (clip, t) in enumerate((("run", 0.0), ("run", 0.5), ("melee", 0.0), ("melee", 0.5), ("hurt", 0.6), ("walk", 0.25))):
        a = pirate("p%d" % i, clip=clip, t=t, yaw=math.radians(20))
        F.pose([a], a.frame)
        shoot("pirate_pose%d" % i, "q34", (0, -0.15, 1.0), 7.2)
        clear()
    a = pirate("b", head="pirate_bandana", coat=False, parts=F.BUSINESSMAN)
    F.pose([a], a.frame)
    shoot("bandana_front", "q34", (-0.1, -0.1, 1.05), 6.4)
    a.rig.rotation_euler = (0, 0, math.radians(150)); F.pose([a], a.frame)
    shoot("bandana_back", "q34", (0, 0, 1.05), 6.4)
    clear()

if want("gorilla"):
    stage()
    g = gorilla("g")
    F.pose([g], g.frame)
    shoot("gorilla_front", "q34", (0, -0.5, 1.5), 12.5)
    shoot("gorilla_raid", "raid", (0, -0.4, 1.4), 40, 7.5)
    g.rig.rotation_euler = (0, 0, math.radians(-75)); F.pose([g], g.frame)
    shoot("gorilla_side", "q34", (0, -0.2, 1.5), 12.5)
    clear()
    g = F.Actor(F.GORILLA_BLEND, F.BRUTE, "b")                 # the two pieces cut for the gorilla's own head
    g.wear("pirate_bandana_g", "head"); g.wear("eyepatch_g", "face")
    g.frame = g.clip("idle"); F.pose([g], g.frame)
    shoot("gorilla_bandana", "q34", (0, -0.5, 1.9), 9.5)
    clear()
    g = gorilla("h", clip="slam", t=0.3)
    F.pose([g], g.frame)
    shoot("gorilla_slam", "q34", (0, -0.2, 2.2), 22)
    clear()


# ---------------------------------------------------------------- the kit pieces (tools/blender/build/blend/factions.blend)
LID_OPEN = -1.9                                           # kit_build.ts CRATE_LID_OPEN


def kit(keep):
    """append the factions group and keep these assets; returns {asset: root}"""
    with bpy.data.libraries.load(KIT_BLEND, link=False) as (src, dst):
        dst.objects = list(src.objects)
    roots = {}
    for o in dst.objects:
        sc.collection.objects.link(o)
        if o.parent is None and "asset" in o.keys():
            roots[o["asset"]] = o
    for name, root in list(roots.items()):
        if name not in keep:
            for c in list(root.children_recursive) + [root]:
                bpy.data.objects.remove(c, do_unlink=True)
            del roots[name]
    bpy.context.view_layer.update()
    return roots


def node(root, part):
    return next(c for c in root.children_recursive if c.get("part") == part and c.get("kind") in ("part", "point"))


def monkey(tag, at, yaw=0.0, clip="idle"):
    a = F.Actor(F.MONKEY_BLEND, F.BUSINESSMAN, tag, at, yaw)
    a.frame = a.clip(clip)
    return a


def beach():
    """Exile Beach in section: sand to y = 0.7, then the bed falls away under a sheet of water"""
    O["shot_ground"].hide_render = True
    me = bpy.data.meshes.new("shot_beach")
    s = 60
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, 0.7, 0), (-s, 0.7, 0), (s, 9, -1.0), (-s, 9, -1.0), (s, s, -1.2), (-s, s, -1.2)], [], [(0, 1, 2, 3), (3, 2, 4, 5), (5, 4, 6, 7)])
    me.materials.append(O["shot_ground"].data.materials[0])
    ob = bpy.data.objects.new("shot_beach", me); sc.collection.objects.link(ob)
    wm = bpy.data.materials.new("shot_sea")
    ws = next(n for n in wm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    ws.inputs["Base Color"].default_value = (0.03, 0.2, 0.24, 1); ws.inputs["Roughness"].default_value = 0.6; ws.inputs["Alpha"].default_value = 0.62
    try: wm.surface_render_method = "BLENDED"
    except Exception: pass
    wme = bpy.data.meshes.new("shot_sea")
    wme.from_pydata([(-s, 1.45, -0.1), (s, 1.45, -0.1), (s, s, -0.1), (-s, s, -0.1)], [], [(0, 1, 2, 3)])
    wme.materials.append(wm)
    wo = bpy.data.objects.new("shot_sea", wme); wo.visible_shadow = False; sc.collection.objects.link(wo)


if want("boat"):
    stage(aspect=16 / 10)
    beach()
    k = kit({"prop_longboat", "cont_treasure"})
    boat, chest = k["prop_longboat"], k["cont_treasure"]
    MB = Matrix.Rotation(math.radians(-boat["pitch"]), 4, "X") @ Matrix.Rotation(math.radians(boat["heel"]), 4, "Y")
    chest.matrix_world = Matrix.Translation(node(boat, "chest").matrix_world.translation) @ MB
    crew = [pirate("c0", at=(-1.5, -2.3, 0), yaw=math.radians(-150)), pirate("c1", at=(1.7, -1.5, 0), yaw=math.radians(160), head="pirate_bandana"),
            pirate("c2", at=tuple(MB @ Vector((-0.5, 2.75, 0.25))), yaw=math.radians(170), head="pirate_bandana", coat=False),
            pirate("c3", at=tuple(MB @ Vector((0.5, 1.15, 0.25))), yaw=math.radians(-165), coat=False)]
    F.pose(crew, crew[0].frame)
    shoot("boat_raid", "raid", (0, 1.6, 0.6), 40, 15)
    shoot("boat_q34", "q34", (0, 1.8, 0.8), 22, 28)
    shoot("boat_side", "side", (0, 2.2, 0.6), 24, 24)
    clear()
    stage(aspect=16 / 10)
    beach()
    k = kit({"prop_longboat"})
    shoot("boat_empty", "raid", (0, 1.9, 0.5), 40, 13)
    shoot("boat_top", "top", (0, 2.0, 0.5), 40, 13)
    clear()

if want("chest"):
    stage()
    k = kit({"cont_treasure"})
    m = monkey("s", (1.7, 0.3, 0), math.radians(25)); F.pose([m], m.frame)
    shoot("chest_closed", "q34", (0.4, 0, 0.7), 11)
    shoot("chest_closed_raid", "raid", (0.4, 0, 0.6), 40, 6.5)
    node(k["cont_treasure"], "lid").rotation_euler.x = LID_OPEN
    shoot("chest_open", "q34", (0.4, 0, 0.7), 11)
    shoot("chest_open_raid", "raid", (0.4, 0, 0.6), 40, 6.5)
    clear()

if want("r1"):
    stage(ground=(0.52, 0.42, 0.3))
    k = kit({"npc_robot_r1"})
    m = monkey("s", (1.9, -0.2, 0), math.radians(20)); F.pose([m], m.frame)
    shoot("r1_closed", "q34", (0.5, 0, 0.8), 11.5)
    shoot("r1_closed_raid", "raid", (0.5, -0.1, 0.7), 40, 7.5)
    shoot("r1_side", "side", (0, -0.1, 0.8), 11.5)
    node(k["npc_robot_r1"], "panel").rotation_euler.x = LID_OPEN
    shoot("r1_open", "q34", (0.5, 0, 0.8), 11.5)
    shoot("r1_open_raid", "raid", (0.5, -0.1, 0.7), 40, 7.5)
    shoot("r1_front", "front", (0, 0, 0.8), 11)
    clear()

if want("saucer"):
    stage(ground=(0.36, 0.5, 0.26), aspect=16 / 10)
    k = kit({"prop_saucer", "cont_alien_pod"})
    k["cont_alien_pod"].location = node(k["prop_saucer"], "pod").matrix_world.translation
    k["cont_alien_pod"].rotation_euler = (0, 0, math.radians(-20))
    m = monkey("s", (2.6, -4.3, 0), math.radians(10)); F.pose([m], m.frame)
    shoot("saucer_raid", "raid", (0.6, 0.2, 0.6), 40, 17)
    shoot("saucer_q34", "q34", (0.6, 0, 1.0), 26, 30)
    shoot("saucer_side", "side", (0, 0.4, 1.0), 26, 28)
    clear()
    stage(ground=(0.36, 0.5, 0.26))
    k = kit({"cont_alien_pod"})
    m = monkey("s", (1.6, 0.2, 0), math.radians(25)); F.pose([m], m.frame)
    shoot("pod_closed", "q34", (0.4, 0, 0.75), 10.5)
    shoot("pod_closed_raid", "raid", (0.4, 0, 0.6), 40, 6.5)
    node(k["cont_alien_pod"], "lid").rotation_euler.x = LID_OPEN
    shoot("pod_open", "q34", (0.4, 0, 0.75), 10.5)
    shoot("pod_open_raid", "raid", (0.4, 0, 0.6), 40, 6.5)
    clear()


# ---------------------------------------------------------------- the Zapper in hand, at raid size
if want("zapper"):
    stage()
    m = monkey("z", (0, 0, 0), clip="aim")
    F.pose([m], m.frame + 1)
    HAND = m.rig.matrix_world @ m.rig.pose.bones["sk_hand_R"].head
    before = set(O)
    bpy.ops.import_scene.gltf(filepath=os.path.join(F.ROOT, "public", "models", "guns", "zapper.glb"))
    root = next(o for o in O if o not in before and o.parent is None)
    root.location, root.scale = HAND, (GUN_SCALE,) * 3              # level, along the aim, at the hand socket (core/raid.ts)
    bpy.context.view_layer.update()
    P = math.radians(55)
    eye = Vector((-0.95 * math.cos(P), math.sin(P), 0.30 * math.cos(P))).normalized()      # render_guns.py RAID_EYE, in the gun's frame
    focus = Vector((HAND.x * 0.4, HAND.y - 0.42, 0.92))
    cam = sc.camera
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle_y = 2 * math.atan(3.1 / 2 / 40)
    cam.location = focus + Vector((eye.x, -eye.z, eye.y)) * 40
    cam.rotation_euler = (focus - cam.location).to_track_quat("-Z", "Y").to_euler()
    shots.shoot(os.path.join(OUT, "zapper_hand.png")); print("@@ shot zapper_hand")
    cam.data.angle_y = 2 * math.atan(1.5 / 2 / 40)
    focus = Vector((HAND.x, HAND.y - 0.2, HAND.z + 0.1))
    cam.location = focus + Vector((eye.x, -eye.z, eye.y)) * 40
    cam.rotation_euler = (focus - cam.location).to_track_quat("-Z", "Y").to_euler()
    shots.shoot(os.path.join(OUT, "zapper_close.png")); print("@@ shot zapper_close")
    for o in m.meshes():                                            # the gun alone, standing on its butt
        o.hide_render = True
    root.location, root.scale = (0, 0, 0.36), (1, 1, 1)
    bpy.context.view_layer.update()
    cam.data.sensor_fit = "VERTICAL"
    shoot("zapper_q34", "q34", (0, -0.15, 0.6), 4.6)
    shoot("zapper_left", "side", (0, -0.15, 0.55), 4.4)
    clear()
