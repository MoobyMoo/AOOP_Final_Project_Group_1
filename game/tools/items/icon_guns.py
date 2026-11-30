"""Stage the kit guns (public/models/guns/<gunId>.glb) as icon models for render.py.

  blender -b --factory-startup --python-exit-code 1 --python tools/items/icon_guns.py [-- --only id,id]
  blender -b spikes/items/gun_icons.blend --python-exit-code 1 --python tools/items/render.py -- --only id,id
  python3 tools/items/compose.py --only id,id

One object per gun in tools/blender/guns/manifest.json, named by its gunId (kind=weapon), every node joined as it
ships: the magazine in, a built-in scope on, a bipod folded. Each takes the shared diagonal pose, framing rule, light rig and
finish in gunpose.py, as the Kingpin's icon does. --only restages just those guns and keeps the others already in
gun_icons.blend. The Zapper is one of them (it used to be staged by icon_factions.py).
"""
import json
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gunpose  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MANIFEST = gunpose.MANIFEST
ONLY = [i for i in (argv[argv.index("--only") + 1].split(",") if "--only" in argv else []) if i] or list(MANIFEST)
OUT = os.path.join(ROOT, "spikes", "items")
BLEND = os.path.join(OUT, "gun_icons.blend")

if os.path.exists(BLEND) and len(ONLY) < len(MANIFEST):
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    for name in ONLY:
        if name in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
sp = os.path.join(OUT, "stats.json")
stats = json.load(open(sp)) if os.path.exists(sp) else {}
for gid in ONLY:
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "guns", gid + ".glb"))
    new = [o for o in scene.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    empties = [o.name for o in new if o.type != "MESH"]          # by name: join() frees the meshes it merges
    for o in scene.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.join()
    gun = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for name in empties:
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    gun.name = gid
    gun.rotation_mode = "XYZ"   # the glTF importer leaves QUATERNION mode, so render.py's rotation_euler would be ignored
    for k in list(gun.keys()):
        del gun[k]
    gun["kind"] = "weapon"
    lo, hi = gunpose.stretch(gid)
    # the glTF importer lands the bore (the gun's +z) on Blender's -Y, so the stretch lo..hi is y from -hi to -lo
    cx, cy, cz = MANIFEST[gid]["sockets"]["socket_muzzle"]["at"]            # gun (x, y, z) is Blender (x, -z, y)
    gunpose.pose(gun, -90.0, (cx, -cz, cy), (-10.0, -hi, -10.0, 10.0, -lo, 10.0))
    stats[gid] = {"name": MANIFEST[gid]["name"], "kind": "weapon", "tris": sum(len(p.vertices) - 2 for p in gun.data.polygons), "materials": len(gun.data.materials),
                  "dims_m": [round(v, 3) for v in gun.dimensions], "finish": gunpose.FINISH}
    print("@@ staged %-20s %5d tris  %s  stretch %.2f to %.2f of %.2f to %.2f" % (
        gid, stats[gid]["tris"], stats[gid]["dims_m"], lo, hi, MANIFEST[gid]["bounds"][0][2], MANIFEST[gid]["bounds"][1][2]))
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
json.dump(stats, open(sp, "w"), indent=1)
