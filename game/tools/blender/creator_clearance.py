"""Compare the five jacket cuts, in rig space, at every baked frame and all three creator builds.
Run on monkey.blend. Pass -- <swim monkey.blend> when the swim tracks live on the separate animation branch.
"""
import csv
import sys
from collections import Counter

import bpy
import numpy as np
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
    return [ob.vertex_groups[g.group].name for g in vertex.groups if g.weight > 0]


fronts = {cut: O["p_front_" + cut] for cut in CUTS}
parts = {**fronts, "hands": O["p_hands"], "tie": O["p_tie_tie"], "bowtie": O["p_tie_bowtie"]}
triangles = {}
for kind in ("suit", "vest", "tux"):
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
    stock_chest = torso.data.attributes.get("stock_chest")
    parts[kind + "_chest"] = torso
    triangles[kind + "_chest"] = [
        tuple(t.vertices) for t in torso.data.loop_triangles
        if all(i in chest for i in t.vertices) and (stock_chest.data[t.polygon_index].value if stock_chest else t.normal.y < -0.5)
    ]
for key, ob in parts.items():
    if key not in triangles:
        ob.data.calc_loop_triangles()
        triangles[key] = [tuple(t.vertices) for t in ob.data.loop_triangles]


def pose_trees():
    dg = bpy.context.evaluated_depsgraph_get()
    vertices = {ob: [v.co for v in ob.evaluated_get(dg).data.vertices] for ob in set(parts.values())}
    trees = {key: BVHTree.FromPolygons(vertices[ob], triangles[key], all_triangles=True) for key, ob in parts.items()}
    return trees, vertices


def touched(obstacle, garment):
    return {a for a, _ in obstacle.overlap(garment)}


TORSO = {"two": "suit", "double": "suit", "vest": "vest", "open": "suit", "tux": "tux"}


def sleeve_keys(kind):
    ob = parts[kind + "_sleeve"]
    return [tuple(sorted(tuple(ob.data.vertices[i].co) for i in tri)) for tri in triangles[kind + "_sleeve"]]


# The suit and tux have identical sleeve geometry. Address triangles by their rest vertices.
sleeves = {kind: sleeve_keys(kind) for kind in ("suit", "tux")}
assert set(sleeves["suit"]) == set(sleeves["tux"])


def inside(surface, point):
    # Winding number of the closed posed trunk. This is insensitive to rays grazing a shared edge.
    rays = surface - point
    rays /= np.maximum(np.linalg.norm(rays, axis=2, keepdims=True), 1e-12)
    a, b, c = rays.transpose(1, 0, 2)
    signed = (a * np.cross(b, c)).sum(axis=1)
    scale = 1 + (a * b + b * c + c * a).sum(axis=1)
    return abs(np.arctan2(signed, scale).sum()) > np.pi


def island_samples(ob):
    neighbors = [set() for _ in ob.data.vertices]
    for edge in ob.data.edges:
        i, j = edge.vertices
        neighbors[i].add(j)
        neighbors[j].add(i)
    unseen = set(range(len(neighbors)))
    while unseen:
        seed = unseen.pop()
        yield seed
        stack = [seed]
        while stack:
            adjacent = neighbors[stack.pop()] & unseen
            unseen.difference_update(adjacent)
            stack.extend(adjacent)


tri_indices = {k: np.asarray(triangles[k + "_body"]) for k in ("suit", "vest", "tux")}
samples = {tie: list(island_samples(parts[tie])) for tie in ("tie", "bowtie")}


def check_pose(geometry, clip, frame, build):
    trees, vertices = geometry
    surfaces = {k: np.asarray(vertices[parts[k + "_body"]])[tri_indices[k]] for k in tri_indices}
    for kind in surfaces:
        for item in ("chest", "tie", "bowtie"):
            garment = trees[kind + "_chest"] if item == "chest" else trees[item]
            for part, limb in (("sleeve", trees[kind + "_sleeve"]), ("hands", trees["hands"])):
                overlap = limb.overlap(garment)
                shared[clip, kind, item, part] += bool(overlap)
                pairs_total[clip, kind, item, part] += len(overlap)

    for tie, seeds in samples.items():
        enclosed = {kind: any(inside(surface, vertices[parts[tie]][i]) for i in seeds)
                    for kind, surface in surfaces.items()}
        for cut, kind in TORSO.items():
            body = trees[kind + "_body"]
            intersects = bool(body.overlap(trees[tie]) or trees[cut].overlap(trees[tie]))
            neckwear[clip, cut, tie] += intersects or enclosed[kind]
            if cut == "tux" and (intersects or enclosed[kind]):
                errors["tux vs " + tie, clip, build] += 1
    for part in ("sleeve", "hands"):
        baseline = set()
        for cut, kind in TORSO.items():
            arm = trees[kind + "_sleeve"] if part == "sleeve" else trees["hands"]
            front = touched(arm, trees[cut])
            chest = touched(arm, trees[kind + "_chest"])
            counts[clip, cut, part] += bool(front)
            combined[clip, cut, part] += bool(front | chest)
            if kind == "vest" and part == "sleeve":
                continue
            hits = front | touched(arm, trees[kind + "_body"])
            keys = {sleeves[kind][i] for i in hits} if part == "sleeve" else hits
            if cut != "tux":
                baseline.update(keys)
            elif keys - baseline:
                # A limb triangle entirely inside the closed stock trunk has no surface crossing.
                # Its contact already exists. With no crossing, one interior point classifies the triangle.
                new = set()
                for i in hits:
                    identity = sleeves[kind][i] if part == "sleeve" else i
                    if identity in baseline:
                        continue
                    key = kind + "_sleeve" if part == "sleeve" else "hands"
                    point = vertices[parts[key]][triangles[key][i][0]]
                    if not inside(surfaces["suit"], point):
                        new.add(identity)
                if not new:
                    continue
                errors["new " + part + " triangles", clip, build] += len(new)
                if len(examples) < 30:
                    examples.append((clip, frame, build, part, next(iter(new))))


pairs_total = Counter()
neckwear = Counter()
combined = Counter()
shared = Counter()
counts = Counter()
errors = Counter()
examples = []
poses = Counter()
# Rest-pose .blend files have muted tracks. Assign each action directly so frame_set advances the rig.
for track in tracks:
    track.mute = True
for build in (-1, 0, 1):
    for ob in set(parts.values()):
        if ob.data.shape_keys:
            key = ob.data.shape_keys.key_blocks["build"]
            key.slider_min = -1
            key.value = build
    for active in tracks:
        action = active.strips[0].action
        rig.animation_data.action = action
        rig.animation_data.action_slot = action.slots[0]
        start, end = action.frame_range
        first_hand = None
        for frame in range(int(start), int(end) + 1):
            bpy.context.scene.frame_set(frame)
            geometry = pose_trees()
            if active.name == "run":
                hand = geometry[1][parts["hands"]][0]
                if frame == int(start):
                    first_hand = hand.copy()
                elif frame == int(start) + 6:
                    assert (hand - first_hand).length > 0.001, "clearance sampled a frozen run pose"
            check_pose(geometry, active.name, frame, build)
            poses[active.name] += 1

for part in ("sleeve", "hands"):
    print(f"@@ {part} contact poses: clip, samples, " + ", ".join(CUTS))
    for clip, total in poses.items():
        row = [counts[clip, cut, part] for cut in CUTS]
        print("@@", clip, total, *row)
        if row[-1] > min(row[:-1]):
            errors["more " + part + " contact poses", clip, "all builds"] += row[-1] - min(row[:-1])
        row = [combined[clip, cut, part] for cut in CUTS]
        if row[-1] > min(row[:-1]):
            errors["more chest/front " + part + " poses", clip, "all builds"] += row[-1] - min(row[:-1])
print(f"@@ {len(poses)} clips, {sum(poses.values())} poses, errors: {dict(errors)}, examples: {examples}")
if "--csv" in sys.argv:
    output = sys.argv[sys.argv.index("--csv") + 1]
    with open(output, "w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        pairs = [(item, limb) for item in ("chest", "tie", "bowtie") for limb in ("sleeve", "hands")]
        writer.writerow(["clip", "sampled_poses", "cut", "front_sleeve", "front_hands", "front_or_chest_sleeve", "front_or_chest_hands"]
                        + [item + "_" + limb for item, limb in pairs]
                        + ["chest_sleeve_triangle_pairs", "tie_vs_jacket", "bowtie_vs_jacket"])
        for clip, total in poses.items():
            for cut in CUTS:
                kind = TORSO[cut]
                writer.writerow([clip, total, cut, counts[clip, cut, "sleeve"], counts[clip, cut, "hands"],
                                 combined[clip, cut, "sleeve"], combined[clip, cut, "hands"]]
                                + [shared[clip, kind, item, limb] for item, limb in pairs]
                                + [pairs_total[clip, kind, "chest", "sleeve"], neckwear[clip, cut, "tie"], neckwear[clip, cut, "bowtie"]])
if errors:
    raise SystemExit(1)
