"""After a group build that ADDS pieces: put every committed piece back exactly as committed.

  python3 tools/blender/build/keep_committed.py <group> [--except a,b]

Groups with rocks or debris hulls do not rebuild byte-identical (README, "Which groups rebuild byte-identical"), so a
rebuild to add a piece quietly reshapes the old ones. This takes the fresh public/models/build/<group>.glb, grafts
every asset that is in HEAD's manifest back in from HEAD's file (glb_graft.py), restores those assets' manifest entries
and fixes the file size. --except names committed assets the build was meant to change: they keep the fresh version.
Then check with: python3 tools/blender/build/glb_diff.py HEAD:public/models/build/<group>.glb public/models/build/<group>.glb
"""
import json, os, shutil, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.abspath(os.path.join(here, "..", "..", ".."))
group = sys.argv[1]
keep_new = set(sys.argv[sys.argv.index("--except") + 1].split(",")) if "--except" in sys.argv else set()
glb, man = f"public/models/build/{group}.glb", f"tools/blender/build/manifest/{group}.json"
head_glb = subprocess.run(["git", "show", "HEAD:" + glb], capture_output=True, check=True, cwd=root).stdout
head_man = json.loads(subprocess.run(["git", "show", "HEAD:" + man], capture_output=True, check=True, cwd=root).stdout)
fresh = json.load(open(os.path.join(root, man)))
old = [a for a in head_man["assets"] if a in fresh["assets"] and a not in keep_new]
tmp_head, tmp_new = f"/tmp/keep_{group}_head.glb", f"/tmp/keep_{group}_new.glb"
open(tmp_head, "wb").write(head_glb)
shutil.move(os.path.join(root, glb), tmp_new)
subprocess.run([sys.executable, os.path.join(here, "glb_graft.py"), tmp_new, tmp_head, os.path.join(root, glb)] + old, check=True, cwd=root)
for a in old:
    fresh["assets"][a] = head_man["assets"][a]
fresh["glb_bytes"] = os.path.getsize(os.path.join(root, glb))
json.dump(fresh, open(os.path.join(root, man), "w"), indent=1)
print(f"[keep] {group}: {len(old)} committed assets restored, {len(fresh['assets']) - len(old)} new or rebuilt: {', '.join(a for a in fresh['assets'] if a not in old)}")
