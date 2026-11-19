"""Compare the five jacket cuts, in rig space, at every baked frame and all three creator builds.
Run on monkey.blend. Pass -- <swim monkey.blend> when the swim tracks live on the separate animation branch.
"""
import csv
import sys
from collections import Counter

import bpy
from mathutils.bvhtree import BVHTree

O = bpy.data.objects
CUTS = ("two", "double", "vest", "open", "tux")
rig = O["MonkeyRig"]
tracks = rig.animation_data.nla_tracks
missing = {"swim", "swimIdle", "swimSprint", "swimDrown"}.difference(t.name for t in tracks)
if missing:
    source = sys.argv[sys.argv.index("--") + 1]
    with bpy.data.libraries.load(source) as (src, dst):
        assert missing.issubset(src.actions), f"Missing swim actions: {missing.difference(src.actions)}"
        dst.actions = sorted(missing)
    for action in dst.actions:
        track = tracks.new()
        track.name = action.name
        track.strips.new(action.name, 0, action)


def bone_names(ob, vertex):
    return [ob.vertex_groups[g.group].name for g in vertex.groups]


fronts = {cut: O["p_front_" + cut] for cut in CUTS}
parts = {**fronts, "hands": O["p_hands"], "tie": O["p_tie_tie"], "bowtie": O["p_tie_bowtie"]}
triangles = {}
for kind in ("suit", "vest"):
    torso = O["p_torso_" + kind]
    torso.data.calc_loop_triangles()
    sleeves = {v.index for v in torso.data.vertices
               if any(n.startswith(("upperarm", "forearm", "hand")) for n in bone_names(torso, v))}
    chest = {v.index for v in torso.data.vertices if set(bone_names(torso, v)) <= {"hips", "spine", "chest"}}
    for label, indices in (("sleeve", sleeves), ("body", chest)):
        key = kind + "_" + label
        parts[key] = torso
        triangles[key] = [tuple(t.vertices) for t in torso.data.loop_triangles if all(i in indices for i in t.vertices)]
    # Exclude the sewn shoulder seams from the chest-contact follow-up. Use anterior trunk triangles only.
    parts[kind + "_chest"] = torso
    triangles[kind + "_chest"] = [
        tuple(t.vertices) for t in torso.data.loop_triangles
        if all(i in chest for i in t.vertices) and t.normal.y < -0.5
    ]
for key, ob in parts.items():
    if key not in triangles:
        ob.data.calc_loop_triangles()
        triangles[key] = [tuple(t.vertices) for t in ob.data.loop_triangles]



def pose_trees():
    dg = bpy.context.evaluated_depsgraph_get()
    vertices = {ob: [v.co for v in ob.evaluated_get(dg).data.vertices] for ob in set(parts.values())}
    return {key: BVHTree.FromPolygons(vertices[ob], triangles[key], all_triangles=True) for key, ob in parts.items()}


def touched(obstacle, garment):
    return {a for a, _ in obstacle.overlap(garment)}


def check_pose(trees, clip, frame, build):
    for kind in ("suit", "vest"):
        for item in ("chest", "tie", "bowtie"):
            garment = trees[kind + "_chest"] if item == "chest" else trees[item]
            for part, limb in (("sleeve", trees[kind + "_sleeve"]), ("hands", trees["hands"])):
                shared[clip, kind, item, part] += bool(limb.overlap(garment))

    for tie in ("tie", "bowtie"):
        if trees["tux"].overlap(trees[tie]):
            errors["tux vs " + tie, clip, build] += 1
    for part in ("sleeve", "hands"):
        baseline = set()
        for cut in CUTS:
            kind = "vest" if cut == "vest" else "suit"
            arm = trees[kind + "_sleeve"] if part == "sleeve" else trees["hands"]
            front_hits = touched(arm, trees[cut])
            counts[clip, cut, part] += bool(front_hits)
            if cut != "tux":
                if kind == "suit" or part == "hands":
                    baseline.update(front_hits)
                continue
            # Shared torso and neckwear are identical across suit cuts. Insist that each touched sleeve/hand
            # triangle is already touched in this exact pose by a stock front or the underlying jacket body.
            inherited = baseline | touched(arm, trees["suit_body"])
            for face in sorted(front_hits - inherited):
                errors["new " + part + " triangle", clip, build] += 1
                if len(examples) < 24:
                    examples.append((clip, frame, build, part, face))


shared = Counter()
counts = Counter()
errors = Counter()
examples = []
poses = Counter()
for build in (-1, 0, 1):
    for ob in set(parts.values()):
        if ob.data.shape_keys:
            key = ob.data.shape_keys.key_blocks["build"]
            key.slider_min = -1
            key.value = build
    for active in tracks:
        for track in tracks:
            track.mute = active.name != track.name
        start, end = active.strips[0].action.frame_range
        for frame in range(int(start), int(end) + 1):
            bpy.context.scene.frame_set(frame)
            check_pose(pose_trees(), active.name, frame, build)
            poses[active.name] += 1

for part in ("sleeve", "hands"):
    print(f"@@ {part} contact poses: clip, samples, " + ", ".join(CUTS))
    for clip, total in poses.items():
        row = [counts[clip, cut, part] for cut in CUTS]
        print("@@", clip, total, *row)
        if row[-1] > min(row[:-1]):
            errors["more " + part + " contact poses", clip, "all builds"] += row[-1] - min(row[:-1])
print(f"@@ {len(poses)} clips, {sum(poses.values())} poses, errors: {dict(errors)}, examples: {examples}")
if "--csv" in sys.argv:
    output = sys.argv[sys.argv.index("--csv") + 1]
    with open(output, "w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        pairs = [(item, limb) for item in ("chest", "tie", "bowtie") for limb in ("sleeve", "hands")]
        writer.writerow(["clip", "sampled_poses", "cut", "front_sleeve", "front_hands"]
                        + [item + "_" + limb for item, limb in pairs])
        for clip, total in poses.items():
            for cut in CUTS:
                kind = "vest" if cut == "vest" else "suit"
                writer.writerow([clip, total, cut, counts[clip, cut, "sleeve"], counts[clip, cut, "hands"]]
                                + [shared[clip, kind, item, limb] for item, limb in pairs])
if errors:
    raise SystemExit(1)
