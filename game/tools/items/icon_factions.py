"""Stage the Factions v0.2 pieces as icon models for render.py: the Rum Runners' gear, the Zapper, and the three
things you open (the treasure chest, the alien pod, Prototype R-1).

  blender -b --factory-startup --python-exit-code 1 --python tools/items/icon_factions.py
  blender -b spikes/items/faction_icons.blend --python-exit-code 1 --python tools/items/render.py
  python3 tools/items/compose.py --only tricorn,pirate_bandana,pirate_coat,cutlass,zapper,cont_treasure,cont_alien_pod,npc_robot_r1

Needs tools/blender/build/wearables.blend (build_wearables.py), tools/blender/build/blend/factions.blend (build.py
--group factions) and public/models/guns/zapper.glb (build_guns.py). Every icon shows the mesh that ships: the gear as
the monkey wears it, the gun with its cell in, the containers shut. The cutlass is turned out of its hand-socket pose
to lie in profile, point up.
"""
import json
import math
import os

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "spikes", "items")
BUILD = os.path.join(ROOT, "tools", "blender", "build")
# id -> (name, kind, icon_rot in degrees, icon_fill)
GEAR = {"tricorn": ("Rum Runner's Tricorn", "wearable", (-8, 0, 14), 0.9), "pirate_bandana": ("Rum Runner's Bandana", "wearable", (-6, 0, -118), 0.86),
        "pirate_coat": ("Rum Runner's Coat", "wearable", (0, 0, 10), 0.88), "cutlass": ("Rum Runner's Cutlass", "weapon", (0, -42, 35), 0.94)}
KIT = {"cont_treasure": ("Treasure Chest", "container", (0, 0, 0), 0.88), "cont_alien_pod": ("Alien Pod", "container", (0, 0, 0), 0.86),
       "npc_robot_r1": ("Prototype R-1", "container", (0, 0, 0), 0.92)}
GUN = {"zapper": ("The Zapper", "weapon", (0, 0, 35 - math.degrees(math.atan2(-1, 0))), 0.94)}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
sp = os.path.join(OUT, "stats.json")
stats = json.load(open(sp)) if os.path.exists(sp) else {}


def tag(ob, ident, spec):
    name, kind, rot, fill = spec
    ob.name = ident
    ob.rotation_mode = "XYZ"
    for k in list(ob.keys()):
        del ob[k]
    ob["item_name"], ob["kind"], ob["icon_rot"], ob["icon_fill"] = name, kind, list(rot), fill
    stats[ident] = {"name": name, "kind": kind, "tris": sum(len(p.vertices) - 2 for p in ob.data.polygons), "materials": len(ob.data.materials),
                    "dims_m": [round(v, 3) for v in ob.dimensions]}
    print("@@ staged %-15s %5d tris  %s" % (ident, stats[ident]["tris"], stats[ident]["dims_m"]))


def join(meshes):
    for o in scene.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


# ---- the gear, from the rig meshes
with bpy.data.libraries.load(os.path.join(BUILD, "wearables.blend"), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n in GEAR]
for ob in dst.objects:
    scene.collection.objects.link(ob)
    if ob.name == "cutlass":                              # out of the fist: blade along +x, its flat to the camera, edge down
        vs = [v.co.copy() for v in ob.data.vertices]
        tip = max(vs, key=lambda v: v.length)
        d = tip.normalized()
        far = max(vs, key=lambda v: (v - d * v.dot(d)).length)          # the knuckle bow stands furthest off the blade's line
        e = (far - d * far.dot(d)).normalized()
        n = d.cross(e)
        ob.data.transform(Matrix((d, n, -e)).to_4x4())
    tag(ob, ob.name, GEAR[ob.name])

# ---- the kit pieces, shut
with bpy.data.libraries.load(os.path.join(BUILD, "blend", "factions.blend"), link=False) as (src, dst):
    dst.objects = list(src.objects)
for ob in dst.objects:
    scene.collection.objects.link(ob)
bpy.context.view_layer.update()
roots = {o["asset"]: o for o in dst.objects if o.parent is None and "asset" in o.keys()}
for ident, root in roots.items():
    root.name = ident + "_root"                           # frees the asset's name for the joined mesh
    names = [c.name for c in root.children_recursive if c.type != "MESH" or ident not in KIT] + [root.name]      # by name: join() frees the meshes it merges
    if ident in KIT:
        tag(join([c for c in root.children_recursive if c.type == "MESH"]), ident, KIT[ident])
    for n in names:
        bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)

# ---- the Zapper, as it ships
before = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "guns", "zapper.glb"))
new = [o for o in scene.objects if o not in before]
empties = [o.name for o in new if o.type != "MESH"]
gun = join([o for o in new if o.type == "MESH"])
for name in empties:
    bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
tag(gun, "zapper", GUN["zapper"])

os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "faction_icons.blend"))
json.dump(stats, open(sp, "w"), indent=1)
