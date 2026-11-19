#!/usr/bin/env python3
"""Our nav grid (written as JSON by tools/levelcheck.mjs) as the .npz tools/navmetrics.py reads, so the demo slice is
measured exactly the way research/duckov-re/FOREST_FINDINGS.md measured Ground Zero.

Usage: python3 tools/navgrid_npz.py <grid.json> <out.npz>
JSON keys: w, h, cell, x0, z0, walk, play, inland, roads (flat row-major 0/1 lists, row = z), erode, pois [[x, z], ...].
"""
import json
import sys

import numpy as np


def main():
    src, dst = sys.argv[1], sys.argv[2]
    with open(src, encoding="utf8") as f:
        g = json.load(f)
    shape = (g["h"], g["w"])
    np.savez(
        dst,
        walk=np.asarray(g["walk"], dtype=np.uint8).reshape(shape),
        play=np.asarray(g["play"], dtype=np.uint8).reshape(shape),
        roads=np.asarray(g["roads"], dtype=np.uint8).reshape(shape),
        inland=np.asarray(g["inland"], dtype=np.uint8).reshape(shape),
        cell=np.float64(g["cell"]),
        origin=np.asarray([g["x0"], g["z0"]], dtype=np.float64),
        erode=np.float64(g["erode"]),
        pois=np.asarray(g["pois"], dtype=np.float64),
    )


if __name__ == "__main__":
    main()
