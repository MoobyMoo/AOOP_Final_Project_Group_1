"""List a character GLB's clips, or diff two GLBs' clips (plain Python, no Blender).

  python3 tools/blender/glb_clips.py public/models/gorilla.glb                       # name, seconds, frames, channels, hash
  python3 tools/blender/glb_clips.py HEAD:public/models/gorilla.glb public/models/gorilla.glb   # exits 1 if a clip of the first changed or is gone

A clip's hash covers its channel targets and every key time and value, so "same" means the same motion, sample for
sample. `REV:path` reads the file from git. Clips that exist only in the second file are listed as added.
"""
import hashlib
import json
import struct
import subprocess
import sys

CTYPE = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    if ":" in path and not path.startswith(("/", ".")):
        raw = subprocess.run(["git", "show", path], check=True, capture_output=True).stdout
    else:
        raw = open(path, "rb").read()
    jlen = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + jlen])
    return doc, raw[20 + jlen + 8:]


def clips(path):
    doc, blob = load(path)

    def acc(i):
        a = doc["accessors"][i]
        bv = doc["bufferViews"][a["bufferView"]]
        n = a["count"] * NCOMP[a["type"]]
        fmt = "<%d%s" % (n, CTYPE[a["componentType"]])
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        return blob[off:off + struct.calcsize(fmt)], a

    out = {}
    for an in doc.get("animations", []):
        h, dur, frames = hashlib.sha1(), 0.0, 0
        for ch in sorted(an["channels"], key=lambda c: (doc["nodes"][c["target"]["node"]]["name"], c["target"]["path"])):
            s = an["samplers"][ch["sampler"]]
            tb, ta = acc(s["input"])
            vb, _ = acc(s["output"])
            h.update(("%s/%s/%s" % (doc["nodes"][ch["target"]["node"]]["name"], ch["target"]["path"], s.get("interpolation", "LINEAR"))).encode())
            h.update(tb)
            h.update(vb)
            dur, frames = max(dur, ta["max"][0]), max(frames, ta["count"])
        out[an["name"]] = (round(dur, 4), frames, len(an["channels"]), h.hexdigest()[:12])
    return out


if __name__ == "__main__":
    a = clips(sys.argv[1])
    if len(sys.argv) == 2:
        for n, (d, f, c, h) in a.items():
            print("%-16s %6.3f s  %3d keys  %3d channels  %s" % (n, d, f, c, h))
        sys.exit(0)
    b = clips(sys.argv[2])
    bad = 0
    for n, v in a.items():
        state = "GONE" if n not in b else "same" if b[n] == v else "CHANGED %s -> %s" % (v, b[n])
        bad += state != "same"
        print("%-16s %6.3f s  %s" % (n, v[0], state))
    for n, v in b.items():
        if n not in a:
            print("%-16s %6.3f s  added (%d keys, %d channels)" % (n, v[0], v[1], v[2]))
    print("clip diff: %s (%d existing clips, %d added)" % ("FAIL" if bad else "existing clips unchanged", len(a), len(b) - len(set(a) & set(b))))
    sys.exit(1 if bad else 0)
