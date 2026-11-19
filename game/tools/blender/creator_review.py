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
    for azimuth, label in [(0, "Front"), (-28, "Three-quarter   /   open neck"), (180, "Back")]:
        actor.obs["p_tie_bowtie"].hide_render = azimuth == -28
        actor.rig.rotation_euler.z = math.radians(azimuth)
        F.pose([actor], actor.clip("idle"))
        panel(label, "front", (0, -0.09, 0.84), 3.5, 22)
    actor.rig.rotation_euler.z = 0
    for clip, moment, focus in [("run", 0.38, (0, -0.09, 1.0)), ("roll", 0.40, (0, 0, 0.80))]:
        actor.rig.rotation_euler.z = math.radians(-55 if clip == "roll" else 0)
        frame = actor.clip(clip, moment)
        F.pose([actor], frame)
        panel(f"{clip.title()}   /   frame {frame}", "q34", focus, 5, 26)
    actor.rig.rotation_euler.z = 0
    actor.obs["p_tie_bowtie"].hide_render = True
    necktie = F.append(F.MONKEY_BLEND, ["p_tie_tie"])["p_tie_tie"]
    necktie.parent = actor.rig
    necktie.modifiers[0].object = actor.rig
    frame = actor.clip("melee", 0.56)
    F.pose([actor], frame)
    panel(f"Melee   /   long tie   /   frame {frame}", "q34", (0, -0.12, 0.92), 5, 25)
else:
    names = (STYLE, "shades", "banditmask", "goggles", "aviators")
    gear = [actor.wear(name, "face") for name in names]
    for ob, name in zip(gear, names):
        if name in (STYLE, "shades"):
            C.write_uv_and_col(ob, {"hat": "#175469", "lens": "#42305e"})
    actor.settle()

    def show(index):
        for j, ob in enumerate(gear):
            ob.hide_render = index != j
        actor.obs["p_brows_bold"].hide_render = names[index] == "banditmask"

    show(0)
    panel(f"{STYLE}   /   mirror", "q34", (0, -0.12, 1.43), 3.3, 25)
    panel("55°   /   enlarged crop", "raid", (0, -0.04, 1.29), 40, 2.45)
    scene.render.resolution_x, scene.render.resolution_y = 164, 144
    fov = math.degrees(2 * math.atan(math.tan(math.radians(12)) * 144 / 1080))
    for i, name in enumerate(names):
        show(i)
        panel(name, "raid", (0, -0.04, 1.0), 40, fov)

# Label outside the crop so every pixel of the silhouette stays visible.
font = subprocess.check_output(["fc-match", "-f", "%{file}", "sans"], text=True)
groups = [panels[:3], panels[3:]] if STYLE == "tux" else [panels[:2], panels[2:]]
rows = []
for i, group in enumerate(groups):
    row = str(WORK / f"row-{i}.png")
    args = ["magick", "montage", "-font", font, "-pointsize", "16", "-fill", "#f5f4ec"]
    for path, label in group:
        args.extend(["-label", label, path])
    args.extend(["-tile", f"{len(group)}x", "-geometry", "+3+5", "-background", "#27353c", row])
    subprocess.run(args, check=True)
    rows.append(row)
subprocess.run(["magick", *rows, "-append", str(OUT / f"{STYLE}.png")], check=True)
