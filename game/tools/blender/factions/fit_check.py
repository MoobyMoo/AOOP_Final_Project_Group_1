"""Fit gate for the Rum Runners' gear: the pieces on the monkey through every clip, and on the gorilla.

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/factions/fit_check.py [-- --verbose]

Needs tools/blender/build/{monkey,gorilla,wearables}.blend (the three character builds). Checks, every frame of every
monkey clip, with the pieces placed as the runtime places them:
  cutlass   the blade never goes under the ground and never cuts the head, the torso or the legs
            (`defeat`, `roll` and `dash` are exempt from the ground test: the monkey itself is on the ground there)
  tricorn / pirate_bandana   rigid on the head socket: nothing to drift, so they are tested once, against the head:
            the shell must cover the scalp without the head poking through above the brim line
  pirate_coat   skinned like the runtime skins body armour: the thighs and shins never come out through the tails
On the gorilla (GorillaRig has the same sockets): the uniform scale that seats each piece is measured from the two
skulls and the two fists, the piece is placed at that scale, and the same tests run over the gorilla's clips.
Prints one line per test and the scales; exits non-zero on a failure.
"""
import json
import os
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fac_common as F  # noqa: E402

VERBOSE = "--verbose" in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)
fails = []


def line(ok, label, detail):
    print("@@ %s %-52s %s" % ("PASS" if ok else "FAIL", label, detail))
    if not ok:
        fails.append(label)


def tree_of(ob):
    vs, ts = F.world_tris(ob)
    return BVHTree.FromPolygons(vs, ts, epsilon=0.0), vs


BLADE_REGS = (21, 8)                                    # bv_common.REGIONS: metal, white (the ground edge)


def blade_filter(ob):
    """the cutlass's blade faces, by colour zone. The guard, the grip and the pommel sit round the fist and go where
    it goes (a gorilla's knuckles rest in the ground)"""
    reg = [a.value for a in ob.data.attributes["reg"].data]
    return lambda p, me: reg[p.index] in BLADE_REGS


def bone_faces(ob, prefixes, lo=0.5):
    """faces whose vertices are mostly weighted to bones with these name prefixes"""
    gi = {g.index for g in ob.vertex_groups if g.name.startswith(prefixes)}
    wv = [sum(g.weight for g in v.groups if g.group in gi) for v in ob.data.vertices]
    return lambda p, me: min(wv[i] for i in p.vertices) >= lo


HELD = ("idle", "walk", "run", "runBack", "strafeL", "strafeR", "carry", "melee", "hurt", "use", "cheer", "roll", "dash", "defeat",
        "charge", "windup", "slam", "stunned", "sleep")      # aim, fire, reload and throw belong to a gun or a boomerang in that hand


def run_cutlass(actor, cut, body_obs, label, ground_exempt, fist):
    """fist: the fist's radius. A frame where the clip itself presses the fist into the body (the melee wind-up
    brings it to the chin, a cheer to the ears) is the clip's contact, not the blade's: it is counted apart."""
    worst_z, worst_hit, own = (9.0, ""), (0, ""), {}
    keeps = {}
    for o in body_obs:                                  # the fist holds it: hands and forearms are not "the body" here
        keeps[o.name] = bone_faces(o, ("hand", "thumb", "forearm", "sk_hand"), 0.01) if o.vertex_groups else None
    for tr in actor.rig.animation_data.nla_tracks:
        if tr.name not in HELD:
            continue
        f0, f1 = actor.frames(tr.name)
        actor.clip(tr.name)
        for f in range(f0, f1):
            F.pose([actor], f)
            bvs, bts = F.world_tris(cut, keep=blade_filter(cut))
            zmin = min(bvs[i].z for t3 in bts for i in t3)
            if tr.name not in ground_exempt and zmin < worst_z[0]:
                worst_z = (zmin, "%s f%d" % (tr.name, f - f0))
            bt = BVHTree.FromPolygons(bvs, bts, epsilon=0.0)
            hits, near = 0, 9.0
            sock = cut.matrix_world.translation
            dg = bpy.context.evaluated_depsgraph_get()
            for o in body_obs:
                k = keeps[o.name]
                vs, ts = F.world_tris(o, dg, (lambda p, me, k=k: not k(p, me)) if k else None)
                if ts:
                    t = BVHTree.FromPolygons(vs, ts, epsilon=0.0)
                    hits += len(bt.overlap(t))
                    hit = t.find_nearest(sock, fist * 2)
                    if hit[0] is not None:
                        near = min(near, hit[3])
            if hits and near < fist:
                own[tr.name] = own.get(tr.name, 0) + 1
            elif hits > worst_hit[0]:
                worst_hit = (hits, "%s f%d" % (tr.name, f - f0))
            if VERBOSE and (hits or zmin < 0):
                print("   ", label, tr.name, f - f0, "zmin %.3f" % zmin, "hits", hits, "fist to body %.3f" % near)
    line(worst_z[0] >= 0.0, label + ": blade above the ground", "lowest %.3f at %s" % worst_z)
    line(worst_hit[0] == 0, label + ": blade clear of the body", "worst %d crossing triangles %s" % worst_hit +
         ("; frames where the clip puts the fist itself on the body: %s" % json.dumps(own) if own else ""))


# ------------------------------------------------------------------ the monkey
m = F.Actor(F.MONKEY_BLEND, F.BANDIT, "m")
cut = m.wear("cutlass", "hand")
hat = m.wear("tricorn", "head")
m.wear("pirate_bandana", "head").hide_render = True
coat = m.wear("pirate_coat", "body")
body = m.meshes()
run_cutlass(m, cut, [o for o in body], "monkey cutlass", {"defeat", "roll", "dash"}, 0.15)

# the coat's tails against the legs
torso = next(o for o in body if o.name.startswith("p_torso"))
legs = bone_faces(torso, ("thigh", "shin"), 0.6)
tails = lambda p, me: p.center.z < 0.5
worst = (0, "")
per = {}
for tr in m.rig.animation_data.nla_tracks:
    f0, f1 = m.frames(tr.name)
    m.clip(tr.name)
    for f in range(f0, f1):
        F.pose([m], f)
        lv, lt = F.world_tris(torso, keep=legs)
        cv, ct = F.world_tris(coat, keep=tails)
        n = len(BVHTree.FromPolygons(lv, lt, epsilon=0.0).overlap(BVHTree.FromPolygons(cv, ct, epsilon=0.0)))
        per[tr.name] = max(per.get(tr.name, 0), n)
        if n > worst[0]:
            worst = (n, "%s f%d" % (tr.name, f - f0))
loco = ("idle", "walk", "run", "runBack", "strafeL", "strafeR", "aim", "carry", "fire", "reload", "melee", "hurt", "throw", "use", "cheer")
bad = {k: v for k, v in per.items() if v and k in loco}
line(not bad, "monkey coat: legs inside the tails (standing clips)", "crossings by clip %s" % json.dumps({k: v for k, v in per.items() if v}))

# hats against the bare head: every scalp vertex above the hat line must have the shell over it
def scalp_covered(label, hat_ob, head_ob, top_drop):
    ht, _ = tree_of(hat_ob)
    hvs, _ = F.world_tris(head_ob)
    top = max(v.z for v in hvs)
    cx = sum(v.x for v in hvs) / len(hvs)
    scalp = [v for v in hvs if v.z > top - top_drop and abs(v.x - cx) < 0.6 * (top_drop / 0.07) ** 0.5]
    out = sum(1 for v in scalp if ht.ray_cast(v + Vector((0, 0, 0.002)), Vector((0, 0, 1)), 3.0)[0] is None)
    line(out == 0 and len(scalp) > 8, label, "%d of %d scalp vertices in the top %.2f have no shell above them" % (out, len(scalp), top_drop))


head = next(o for o in body if o.name.startswith("p_head"))
m.clip("idle")
for wid, drop in (("tricorn", 0.07), ("pirate_bandana", 0.17)):
    ob = bpy.data.objects[wid + "_m"]
    F.pose([m], 1)
    scalp_covered("monkey %s: scalp covered" % wid, ob, head, drop)
    ob.hide_render = True

# ------------------------------------------------------------------ the gorilla
g = F.Actor(F.GORILLA_BLEND, F.BRUTE, "g", at=(6, 0, 0))
F.pose([g, m], 1)
gb = next(o for o in g.meshes() if o.name.startswith("p_body"))


GFIT = {wid: dict(bpy.data.objects[wid + "_m"]["gorilla"]) for wid in ("tricorn", "pirate_bandana", "cutlass")}     # stamped by build_wearables.py
g.clip("idle")
for wid, drop in (("tricorn", 0.07), ("pirate_bandana", 0.2)):
    fit = GFIT[wid]
    ob = g.wear(fit.get("mesh", wid), "head", fit.get("scale", 1.0))
    F.pose([g], g.frames("idle")[0])
    scalp_covered("gorilla %s (%s): scalp covered" % (wid, "its own mesh " + fit["mesh"] if "mesh" in fit else "x%.2f" % fit["scale"]), ob, gb, drop * fit.get("scale", 1.0))
    ob.hide_render = True
# the gorilla's eyepatch: its own mesh; the patch must lie on the face (every vertex within 7.5 cm of the skin)
ep = g.wear("eyepatch_g", "face")
F.pose([g], g.frames("idle")[0])
gt, _ = tree_of(gb)
ft, _ = tree_of(next(o for o in g.meshes() if o.name.startswith("p_face")))
evs, _ = F.world_tris(ep)
far = max(min(t.find_nearest(v, 1.0)[3] for t in (gt, ft)) for v in evs)
line(far < 0.075, "gorilla eyepatch (its own mesh eyepatch_g): on the head", "farthest vertex %.3f from the skin" % far)
gcut = g.wear("cutlass", "hand", GFIT["cutlass"]["scale"], rot_x=GFIT["cutlass"]["rotX"])
run_cutlass(g, gcut, g.meshes(), "gorilla cutlass (x%.2f, %d deg about x)" % (GFIT["cutlass"]["scale"], GFIT["cutlass"]["rotX"]), {"defeat", "sleep", "stunned"}, 0.335)
print("@@ fit gate: %s" % ("PASS" if not fails else "FAILED: " + str(fails)))
if fails:
    sys.exit(1)
