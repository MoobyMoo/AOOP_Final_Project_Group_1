"""Fast clip iteration on a built character .blend: re-bake a few clips from the clip modules and render pose strips,
without the 40 s mesh build. The build scripts stay the source of the shipped GLBs; run them when the clips are right.

  blender -b tools/blender/build/gorilla.blend --python-exit-code 1 -P tools/blender/clip_preview.py -- gorilla <outdir> swipe:6,roar:8 [--view 30,55;150,55;20,15,11] [--save]
  blender -b tools/blender/build/monkey.blend  --python-exit-code 1 -P tools/blender/clip_preview.py -- monkey  <outdir> swim:8

Strips land in <outdir>/<clip>_<az>_<el>.png (a view is azimuth,elevation[,distance]). The default view is the gameplay angle (looking down at 55 degrees, from
the front quarter). --save writes build/<rig>_preview.blend with the re-baked clips as NLA tracks, for clip_check.py
and clear_check.py. The gorilla wears the boss's armour; swim clips get a water plane at the game's float line.
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bv_common as C  # noqa: E402
import bv_anim as A  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:]
which, out, specs = argv[0], argv[1], [s.split(":") for s in argv[2].split(",")]
views = [tuple(float(v) for v in s.split(",")) for s in argv[argv.index("--view") + 1].split(";")] if "--view" in argv else [(30.0, 55.0)]
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
if which == "gorilla":
    import gorilla_anim as GA
    solver = A.Solver(arm, GA.CFG)
    GA.tune(solver.base)
    clips = GA.boss_clips(solver.base)
    hide = ("p_vest", "p_sleepmask", "p_chain")
    centre, dist, res = (0, 0.3, 1.5), 15.5, (400, 400)
else:
    import monkey_anim as MA
    solver = A.Solver(arm, MA.CFG)
    fns, spaces = MA.clip_fns(solver)
    clips = {n: (MA.CLIPS[n][0], MA.CLIPS[n][1], fns[n], spaces.get(n, ("arm", "arm"))) for n in fns}
    show = set("p_" + n for n in ("head", "ears_round", "eyes_round", "lids_round", "brows_bold", "mouth_smile", "torso_suit", "front_two", "tie_tie", "hands", "feet_round", "tail"))
    hide = tuple(o.name for o in bpy.data.objects if o.type == "MESH" and o.name not in show)
    centre, dist, res = (0, 0, 1.05), 7.0, (360, 360)
for n in hide:
    bpy.data.objects[n].hide_render = True
ad = arm.animation_data
for tr in list(ad.nla_tracks):
    if tr.name in [s[0] for s in specs]:
        act = tr.strips[0].action
        ad.nla_tracks.remove(tr)
        bpy.data.actions.remove(act)
    else:
        tr.mute = True
C.setup_studio()
arm.hide_render = True
done = []
for clip, n in specs:
    fr, lp, fn, sp = clips[clip]
    sh, sf = (sp, sp) if isinstance(sp, str) else sp
    act = A.bake_clip(solver, clip, fr, fn, sh, sf, lp)
    done.append(act)
    stage = C.stage(MA.SWIM_FLOAT if which == "monkey" and clip.startswith("swim") else 0.0, water=which == "monkey" and clip.startswith("swim"))
    n = int(n)
    frames = [round(i * fr / (n - (0 if lp else 1))) for i in range(n)]
    for az, el, *d in views:
        C.render_strip(os.path.join(out, "%s_%d_%d.png" % (clip, az, el)), centre, d[0] if d else dist, az, el, frames, res=res)
    bpy.data.objects.remove(stage)
    print("@@ strip", clip, frames)
if "--save" in argv:
    for n in hide:
        bpy.data.objects[n].hide_render = False
    ad.action = None
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
    for act in done:
        tr = ad.nla_tracks.new()
        tr.name = act.name
        tr.strips.new(act.name, 0, act).name = act.name
        tr.mute = True
    path = os.path.join(HERE, "build", which + "_preview.blend")
    bpy.ops.wm.save_as_mainfile(filepath=path, copy=True)
    print("@@ saved", path)
