"""Render one creator review sheet from the built .blend files, using the game's socket transform and camera.

blender -b --factory-startup -P tools/blender/creator_review.py -- c_round  # or c_wide, c_halfrim, tux
"""
import math
import subprocess
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "factions"), str(HERE / "fauna")]
import bv_common as C
import fac_common as F
import shots

STYLE = sys.argv[sys.argv.index("--") + 1]
OUT = HERE.parents[1] / "research/look/creator"
WORK = HERE / "build/blend/creator" / STYLE
WORK.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
shots.stage((420, 380), ground=(0.76, 0.79, 0.75), samples=12)
panels = []


def panel(label, view, focus, dist, angle):
    shots.aim(view, focus, dist)
    scene.camera.data.angle_y = math.radians(angle)
    path = str(WORK / f"{len(panels)}.png")
    shots.shoot(path)
    panels.append((path, label))


def dress():
    parts = list(F.BUSINESSMAN)
    if STYLE == "tux":
        parts[parts.index("p_front_two")] = "p_front_tux"
        parts[parts.index("p_tie_tie")] = "p_tie_bowtie"
    actor = F.Actor(F.MONKEY_BLEND, parts, "mirror")
    for ob in actor.meshes():
        C.write_uv_and_col(ob, {"suit": "#274e75", "suit2": "#508c9e", "pants": "#244462", "tie": "#d94a35"})
    F.pose([actor], actor.clip("idle"))
    return actor


actor = dress()
if STYLE == "tux":
    for azimuth, label in [(0, "Front"), (-28, "Three-quarter"), (180, "Back")]:
        actor.rig.rotation_euler.z = math.radians(azimuth)
        F.pose([actor], actor.clip("idle"))
        panel(label, "front", (0, -0.09, 0.84), 3.5, 22)
    actor.rig.rotation_euler.z = 0
    for clip, moment, focus in [("run", 0.38, (0, -0.09, 1.0)), ("roll", 0.50, (0, 0, 0.80))]:
        frame = actor.clip(clip, moment)
        F.pose([actor], frame)
        panel(f"{clip.title()}   /   frame {frame}", "q34", focus, 5, 26)
else:
    gear = []
    for name in ("shades", STYLE):
        ob = actor.wear(name, "face")
        C.write_uv_and_col(ob, {"hat": "#175469", "lens": "#42305e"})
        gear.append(ob)
    actor.settle()
    for view in ("mirror", "raid"):
        for i, name in enumerate(("shades", STYLE)):
            for j, ob in enumerate(gear):
                ob.hide_render = i != j
            if view == "mirror":
                panel(f"{name}   /   mirror", "q34", (0, -0.12, 1.43), 3.3, 25)
            else:
                panel(f"{name}   /   raid crop", "raid", (0, -0.04, 1.29), 40, 2.45)

# Label outside the crop so every pixel of the silhouette stays visible.
args = ["magick", "montage", "-font", subprocess.check_output(["fc-match", "-f", "%{file}", "sans"], text=True), "-pointsize", "16", "-fill", "#f5f4ec"]
for path, label in panels:
    args.extend(["-label", label, path])
args.extend(["-tile", "3x2" if STYLE == "tux" else "2x2", "-geometry", "+3+5",
             "-background", "#27353c", str(OUT / f"{STYLE}.png")])
subprocess.run(args, check=True)
