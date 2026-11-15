"""QA gate for the Rum Runners' wearables: the asset QA gate and the game's z-fight rule, piece by piece.

  blender -b tools/blender/build/wearables.blend --python-exit-code 1 -P tools/blender/factions/qa_wear.py [-- --only id,id] [--skill-dir DIR]

Per piece: blender-asset-qa qa_check.py, profile "game" (UV checks off: the UV channel carries region id + AO; "not
resting on the ground" dropped: the origin is a socket), then the game's coplanar rule through
tools/blender/build/coplanar_check.py --strict (two same-facing triangles within 2 mm of one plane that overlap by
2 cm2). tools/blender/qa.sh runs the first test on every wearable; this adds the second for the faction pieces.
"""
import bpy, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default): return argv[argv.index(name) + 1] if name in argv else default
sys.path.insert(0, arg("--skill-dir", os.path.expanduser("~/.agents/skills/blender-asset-qa/scripts")))
import qa_check  # noqa: E402

_src = open(os.path.join(HERE, "..", "build", "coplanar_check.py")).read().split('\nif "--glb" in argv:')[0]
_argv, sys.argv = sys.argv, ["coplanar_check", "--", "--strict", "--list", arg("--list", "6")]
CP = {}
exec(compile(_src, "coplanar_check.py", "exec"), CP)
sys.argv = _argv

ONLY = [i for i in arg("--only", "tricorn,pirate_bandana,pirate_coat,cutlass,pirate_bandana_g,eyepatch_g").split(",") if i]
failed = []
for name in ONLY:
    ob = bpy.data.objects[name]
    res = qa_check.run(objects=[name], profile="game", uv=False)
    warns = [w for w in res["warnings"] if "not resting on ground plane" not in w]
    class R:
        children_recursive = [ob]
    hits = CP["coplanar"](CP["tris_of"](R, None, 0))
    if hits: CP["report"](name, hits)
    ok = not res["errors"] and not hits
    n = sum(o["tris"] for o in res["objects"].values())
    print(f"@@ {'PASS' if ok else 'FAIL'} {name:18s} tris {n:5d}  errors {json.dumps(res['errors'])}  coplanar pairs {len(hits)}" + (f"  warnings {json.dumps(warns)}" if warns else ""))
    if not ok: failed.append(name)
print(f"@@ QA gate: {'PASS' if not failed else 'FAILED: ' + str(failed)}")
if failed: sys.exit(1)
