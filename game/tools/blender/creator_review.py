"""Render one creator review sheet from the built .blend files, using the game's socket transform and camera.

blender -b --factory-startup -P tools/blender/creator_review.py -- c_round  # or c_wide, c_halfrim, tux
"""
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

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
        parts += ["p_torso_tux", "p_torso_vest", "p_tie_bowtie"]
        parts += ["p_front_" + cut for cut in ("double", "open", "vest", "tux")]
    actor = F.Actor(F.MONKEY_BLEND, parts, "mirror")
    for ob in actor.meshes():
        C.write_uv_and_col(ob, {"suit": "#274e75", "suit2": "#508c9e", "pants": "#244462", "tie": "#d94a35"})
    F.pose([actor], actor.clip("idle"))
    return actor


actor = dress()
if STYLE == "tux":
    def suit(cut, tie):
        torso = cut if cut in ("tux", "vest") else "suit"
        for name, ob in actor.obs.items():
            if name.startswith(("p_front_", "p_torso_", "p_tie_")):
                ob.hide_render = name not in ("p_front_" + cut, "p_torso_" + torso, "p_tie_" + tie)

    for azimuth, label, tie in [(0, "Front   /   bow tie", "bowtie"), (-28, "Three-quarter   /   open neck", "none"),
                                (180, "Back", "none"), (-50, "Long tie", "tie")]:
        suit("tux", tie)
        actor.rig.rotation_euler.z = math.radians(azimuth)
        F.pose([actor], actor.clip("idle"))
        panel(label, "front", (0, -0.09, 0.84), 3.5, 22)
    for clip, moment, yaw, tie in [("run", .38, 0, "bowtie"), ("roll", .45, -40, "tie")]:
        suit("tux", tie)
        actor.rig.rotation_euler.z = math.radians(yaw)
        frame = actor.clip(clip, moment)
        F.pose([actor], frame)
        panel(f"{clip.title()}   /   {tie}   /   frame {frame}", "q34", (0, -.05, .80), 4.5, 24)
    # The head and knees cover the tie during the tuck. Expose that same frame with only the trunk and neckwear.
    actor.rig.rotation_euler.z = 0
    F.pose([actor], frame)
    ob = actor.obs["p_torso_tux"]
    dg = bpy.context.evaluated_depsgraph_get()
    evaluated = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg, preserve_all_data_layers=True)
    bm = bmesh.new()
    bm.from_mesh(evaluated)
    piece = bm.verts.layers.int["piece"]
    trunk_id = min(v[piece] for v in bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[piece] != trunk_id], context="VERTS")
    bm.to_mesh(evaluated)
    bm.free()
    trunk = bpy.data.objects.new("Roll torso detail", evaluated)
    scene.collection.objects.link(trunk)
    trunk.matrix_world = ob.matrix_world
    visibility = {o: o.hide_render for o in actor.meshes()}
    for name, part in actor.obs.items():
        if part.type == "MESH":
            part.hide_render = name not in ("p_front_tux", "p_tie_tie")
    tie = actor.obs["p_tie_tie"]
    points = [tie.matrix_world @ v.co for v in tie.evaluated_get(dg).data.vertices]
    focus = sum(points, Vector()) / len(points)
    scene.camera.location = focus + Vector((.55, 1, .44)).normalized() * 2.8
    scene.camera.rotation_euler = (focus - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera.data.angle_y = math.radians(20)
    ground = bpy.data.objects["shot_ground"]
    ground.hide_render = True
    path = str(WORK / "roll-detail.png")
    shots.shoot(path)
    panels.append((path, f"Roll   /   exposed trunk and tie   /   frame {frame}"))
    bpy.data.objects.remove(trunk, do_unlink=True)
    ground.hide_render = False
    for part, hidden in visibility.items():
        part.hide_render = hidden
    actor.rig.rotation_euler.z = 0
    F.pose([actor], actor.clip("idle"))
    names = ("tux", "two", "double", "vest", "open")
    def show(index):
        suit(names[index], "bowtie")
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
groups = [panels[:4], panels[4:7], panels[7:]] if STYLE == "tux" else [panels[:2], panels[2:]]
rows = []
for i, group in enumerate(groups):
    row = str(WORK / f"row-{i}.png")
    args = ["magick", "montage", "-font", font, "-pointsize", "16", "-fill", "#f5f4ec"]
    for path, label in group:
        args.extend(["-label", label, path])
    args.extend(["-tile", f"{len(group)}x", "-geometry", "+3+5", "-background", "#27353c", row])
    subprocess.run(args, check=True)
    rows.append(row)
subprocess.run(["magick", *rows, "-background", "#27353c", "-gravity", "center", "-append", str(OUT / f"{STYLE}.png")], check=True)
