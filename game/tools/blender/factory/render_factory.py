"""Eevee review shots of the factory floor and the Fence's gambling props (Progression v0.2).

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/factory/render_factory.py -- <out_dir> [res] [--only lines,floor,fence,items]
  python3 tools/blender/factory/sheet_factory.py <out_dir> research/look/factory

Needs tools/blender/build/blend/vault.blend (build.py --group vault), tools/blender/build/monkey.blend and, for the
items, spikes/items/items_preview.blend (tools/items/build.py --only ...). Pieces stand where the game puts them: a
line at its footprint centre, the wheel and the coin on the Fence's counter at FENCE_PROPS (home/factory-models.ts).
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
OUT = argv[0] if argv else "/tmp/factory_shots"
RES = int(argv[1]) if len(argv) > 1 and argv[1].isdigit() else 600
ONLY = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
os.makedirs(OUT, exist_ok=True)
VAULT = os.path.join(F.BUILD, "blend", "vault.blend")
ITEMS = os.path.join(F.ROOT, "spikes", "items", "items_preview.blend")
FLOOR = (0.72, 0.64, 0.49)                                # the vault's cream marble
LINES = ["fac_ripen", "fac_bottler", "fac_scrappress", "fac_coupon"]
# three.js positions in the Fence's model (home/factory-models.ts FENCE_PROPS): x, y up, z toward the front
WHEEL_AT, COIN_AT = (1.42, 1.07, 0.22), (-0.98, 1.095, 0.3)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
O = bpy.data.objects


def want(name):
    return ONLY is None or name in ONLY


def stage(aspect=4 / 3, res=None, ground=FLOOR):
    for o in list(O):
        if o.name.startswith("shot_"):
            bpy.data.objects.remove(o)
    return shots.stage((int((res or RES) * aspect), res or RES), ground=ground, samples=48)


def clear():
    for o in list(O):
        if not o.name.startswith("shot_"):
            bpy.data.objects.remove(o, do_unlink=True)


def kit(keep):
    with bpy.data.libraries.load(VAULT, link=False) as (src, dst):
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
    return next(c for c in root.children_recursive if c.get("part") == part and c.get("kind") == "part")


def slots(root, n):
    """show the first n batches in the tray, as home/factory-models.ts showTray() does"""
    for i in range(6):
        node(root, "tray_slot%d" % i).hide_render = i >= n


def monkey(tag, at, yaw=0.0):
    a = F.Actor(F.MONKEY_BLEND, F.BUSINESSMAN, tag, at, yaw)
    a.frame = a.clip("idle")
    F.pose([a], a.frame)
    return a


def shoot(name, view, focus, dist, fov=None):
    shots.aim(view, focus, dist)
    if fov:
        sc.camera.data.angle_y = math.radians(fov)
    shots.shoot(os.path.join(OUT, name + ".png"))
    print("@@ shot", name)


if want("lines"):
    for name in LINES:
        stage()
        root = kit({name})[name]
        w = 4 if name == "fac_bottler" else 3
        slots(root, 6)
        monkey("s", (w / 2 + 0.75, -0.2, 0), math.radians(25))
        shoot(name + "_q34", "q34", (0.45, 0, 0.95), 9.6 if w == 3 else 11.2)
        shoot(name + "_raid", "raid", (0.45, 0.1, 0.7), 40, 7.2 if w == 3 else 8.4)
        clear()
        stage()
        root = kit({name})[name]
        slots(root, 2)
        root.rotation_euler = (0, 0, math.radians(180))
        shoot(name + "_rear", "q34", (0, 0, 0.95), 8.6 if w == 3 else 10.4)
        clear()

if want("floor"):
    stage(aspect=16 / 9)
    k = kit(set(LINES) | {"fac_generator", "fac_press"})
    for name, x, y, n in (("fac_ripen", -5.6, 1.6, 6), ("fac_bottler", -1.6, 1.6, 3), ("fac_scrappress", 2.4, 1.6, 4), ("fac_coupon", 5.9, 1.6, 1)):
        k[name].location = (x, y, 0)
        slots(k[name], n)
    k["fac_press"].location = (2.9, -1.2, 0)
    k["fac_generator"].location = (6.0, -1.3, 0)
    monkey("s", (-0.2, -1.3, 0), math.radians(15))
    shoot("floor_raid", "raid", (0.2, 0.4, 0.6), 40, 16)
    shoot("floor_q34", "q34", (0.2, 0.6, 0.9), 27, 30)
    clear()

if want("fence"):
    stage()
    k = kit({"fac_fence", "fence_roulette", "fence_coin"})
    g2b = lambda p: (p[0], -p[2], p[1])                    # three.js (x, y, z) -> Blender (x, -z, y)
    k["fence_roulette"].location = g2b(WHEEL_AT)
    k["fence_coin"].location = g2b(COIN_AT)
    k["fence_coin"].rotation_euler = (0, 0, math.radians(20))
    monkey("s", (0.2, -1.6, 0), math.radians(175))
    shoot("fence_raid", "raid", (0, -0.2, 1.0), 40, 9.5)
    shoot("fence_counter", "raid", (0.2, -0.25, 1.1), 40, 4.6)
    clear()
    stage(ground=(0.1, 0.24, 0.17))
    k = kit({"fence_roulette", "fence_coin"})
    shoot("wheel_top", "top", (0, 0, 0.1), 40, 1.05)
    shoot("wheel_q34", "raid", (0, 0, 0.1), 40, 1.1)
    node(k["fence_roulette"], "roulette_top").rotation_euler.z = math.radians(133)        # the rotor turned: the bowl stays
    shoot("wheel_spun", "raid", (0, 0, 0.1), 40, 1.1)
    k["fence_roulette"].location = (5, 5, 0)
    coin = k["fence_coin"]
    for name, rot, z in (("coin_heads", (0, 0, 0), 0.025), ("coin_tails", (math.pi, 0, 0), 0.025), ("coin_edge", (math.pi / 2, 0, math.radians(35)), 0.12)):
        coin.location, coin.rotation_euler = (0, 0, z), rot
        shoot(name, "raid", (0, 0, 0.05), 40, 0.62)
    clear()

if want("items") and os.path.exists(ITEMS):
    stage(aspect=16 / 9, ground=(0.79, 0.70, 0.51))
    names = ["lockbox_fine", "lockbox_uncommon", "lockbox_rare", "lockbox_epic", "paper", "ink", "premium_bunch", "machine_parts"]
    with bpy.data.libraries.load(ITEMS, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n in names]
    for o in dst.objects:
        sc.collection.objects.link(o)
        i = names.index(o.name)
        o.location = ((i % 4 - 1.5) * 0.42, -(i // 4) * 0.42 + 0.2, 0)
        o.rotation_euler = (0, 0, math.radians(-18))
    shoot("items_q34", "raid", (0, 0.0, 0.08), 40, 1.75)
    clear()
