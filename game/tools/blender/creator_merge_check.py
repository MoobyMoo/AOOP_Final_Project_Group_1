"""Check the merged exports against the two approved source revisions, from the repository root."""
import struct
import sys

from glb_clips import clips, load


def positions(path, name):
    doc, blob = load(path)
    node = next(node for node in doc["nodes"] if node["name"] == name)
    result = []
    for primitive in doc["meshes"][node["mesh"]]["primitives"]:
        accessor = doc["accessors"][primitive["attributes"]["POSITION"]]
        assert accessor["type"] == "VEC3" and accessor["componentType"] == 5126 and "sparse" not in accessor
        view = doc["bufferViews"][accessor["bufferView"]]
        offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        stride = view.get("byteStride", 12)
        result.extend(struct.unpack_from("<3f", blob, offset + i * stride) for i in range(accessor["count"]))
    return result


def check(lead, creator):
    monkey = "public/models/monkey.glb"
    original = clips(f"{lead}:{monkey}")
    merged = clips(monkey)
    for name in sorted(original.keys() | merged.keys()):
        same = name in original and original[name] == merged.get(name)
        print(f"clip {name}: {'identical' if same else 'differs or missing'}")
    assert original and original == merged, "clip inventory or keyframe data changed"
    print(f"{len(original)} clips identical to {lead}")
    assets = {"monkey": ["p_torso_tux", "p_front_tux"], "wearables": ["c_round", "c_wide", "c_halfrim"]}
    for asset, names in assets.items():
        path = f"public/models/{asset}.glb"
        for name in names:
            actual = positions(path, name)
            assert actual == positions(f"{creator}:{path}", name), f"{name} vertex positions changed"
            low = tuple(map(min, zip(*actual)))
            high = tuple(map(max, zip(*actual)))
            print(f"{name}: {len(actual)} vertices, bounds {low} to {high}, identical to {creator}")


if __name__ == "__main__":
    check(*sys.argv[1:])
