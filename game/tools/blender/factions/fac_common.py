"""Shared by the factions fit check and review renders: dress a monkey (or a gorilla) from the built .blend files
exactly as the runtime does (src/game/actors/rig.ts).

Wearables are authored in socket space with the character's axes (Blender: +x the character's left, -y forward, +z
up). A socket is a bone whose local Y runs up and local Z forward, so a wearable point (x, y, z) is the bone-space
point (x, z, -y): FIX below. Head, face, back and hand pieces ride their socket bone rigidly; a body piece is skinned
with the torso's weights by height (hips / spine / chest), the formula in rig.ts armorPart().
"""
import math
import os

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
BUILD = os.path.join(ROOT, "tools", "blender", "build")
MONKEY_BLEND = os.environ.get("MONKEY_BLEND", os.path.join(BUILD, "monkey.blend"))
GORILLA_BLEND = os.environ.get("GORILLA_BLEND", os.path.join(BUILD, "gorilla.blend"))
WEAR_BLEND = os.path.join(BUILD, "wearables.blend")
FIX = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
SOCKET = {"head": "sk_head", "face": "sk_face", "back": "sk_back", "hand": "sk_hand_R", "hand_l": "sk_hand_L"}
BODY0 = Vector((0, 0, 0.78))
BUSINESSMAN = ["MonkeyRig", "p_head", "p_hands", "p_tail", "p_ears_round", "p_eyes_round", "p_lids_round", "p_brows_bold", "p_mouth_smile", "p_torso_suit", "p_front_two", "p_tie_tie",
               "p_feet_round"]
BANDIT = ["MonkeyRig", "p_head", "p_hands", "p_tail", "p_ears_round", "p_eyes_round", "p_lids_round", "p_brows_bold", "p_mouth_smirk", "p_torso_tee", "p_feet_round"]
BRUTE = ["GorillaRig", "p_body", "p_face"]


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def append(blend, names, suffix=""):
    """append objects from a .blend, linked to the scene. Returns {name: object} and renames them with the suffix."""
    with bpy.data.libraries.load(blend, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n in names]
    out = {}
    for o in dst.objects:
        bpy.context.scene.collection.objects.link(o)
        out[o.name.split(".")[0]] = o
        if suffix:
            o.name = o.name.split(".")[0] + suffix
    return out


class Actor:
    """a character from monkey.blend / gorilla.blend, at `at` facing `yaw` (radians about z), wearing rigid pieces on
    its sockets and one skinned body piece"""

    def __init__(self, blend, parts, tag, at=(0, 0, 0), yaw=0.0, scale=1.0):
        self.obs = append(blend, parts, "_" + tag)
        self.rig = next(o for o in self.obs.values() if o.type == "ARMATURE")
        self.rig.location, self.rig.rotation_euler, self.rig.scale = at, (0, 0, yaw), (scale,) * 3
        self.rig.hide_render = True
        self.worn = []                                   # (object, bone, fit matrix in socket space)
        self.body = []
        self.tag = tag

    def clip(self, name, t=0.0):
        """pose at fraction t (0..1) of a clip; returns the frame"""
        ad = self.rig.animation_data
        f = 1
        for tr in ad.nla_tracks:
            tr.mute = tr.name != name
            if tr.name == name:
                s = tr.strips[0]
                f = int(round(s.frame_start + t * (s.frame_end - 1 - s.frame_start)))
        return f

    def frames(self, name):
        tr = next(t for t in self.rig.animation_data.nla_tracks if t.name == name)
        return int(tr.strips[0].frame_start), int(tr.strips[0].frame_end)

    def wear(self, wid, slot, scale=1.0, src=None, rot_x=0.0):
        """rot_x: degrees about the socket's x axis (the gorilla's cutlass hold)"""
        ob = (src or append(WEAR_BLEND, [wid]))[wid]
        ob.name = "%s_%s" % (wid, self.tag)
        if slot == "body":
            ob.data.transform(Matrix.Translation(BODY0))
            groups = {n: ob.vertex_groups.new(name=n) for n in ("hips", "spine", "chest")}
            for v in ob.data.vertices:
                y = v.co.z
                h, c = 1 - smooth(0.45, 0.63, y), smooth(0.66, 0.86, y)
                for n, w in (("hips", h), ("spine", max(0.0, 1 - h - c)), ("chest", c)):
                    if w > 1e-4:
                        groups[n].add([v.index], w, "REPLACE")
            ob.parent = self.rig
            ob.matrix_parent_inverse = Matrix.Identity(4)
            ob.modifiers.new("arm", "ARMATURE").object = self.rig
            self.body.append(ob)
        else:
            self.worn.append((ob, SOCKET[slot], Matrix.Rotation(math.radians(rot_x), 4, "X") @ Matrix.Scale(scale, 4)))
        return ob

    def settle(self):
        """put the rigid pieces on their sockets for the current frame"""
        bpy.context.view_layer.update()
        for ob, bone, fit in self.worn:
            ob.matrix_world = self.rig.matrix_world @ self.rig.pose.bones[bone].matrix @ FIX @ fit
        bpy.context.view_layer.update()

    def meshes(self):
        return [o for o in self.obs.values() if o.type == "MESH"]


def pose(actors, frame):
    bpy.context.scene.frame_set(frame)
    for a in actors:
        a.settle()


def world_tris(ob, dg=None, keep=None):
    """evaluated world-space vertices and triangles of an object (keep(polygon, mesh) filters faces)"""
    dg = dg or bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    mw = ev.matrix_world
    vs = [mw @ v.co for v in me.vertices]
    ts = []
    for p in me.polygons:
        if keep and not keep(p, me):
            continue
        ix = list(p.vertices)
        for i in range(1, len(ix) - 1):
            ts.append((ix[0], ix[i], ix[i + 1]))
    ev.to_mesh_clear()
    return vs, ts


def bvh(obs, keep=None):
    dg = bpy.context.evaluated_depsgraph_get()
    V, T = [], []
    for ob in obs:
        vs, ts = world_tris(ob, dg, keep)
        b = len(V)
        V += vs
        T += [(a + b, c + b, d + b) for a, c, d in ts]
    return BVHTree.FromPolygons(V, T, epsilon=0.0) if T else None, V
