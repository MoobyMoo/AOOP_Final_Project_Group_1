"""Cut the shawl and bib from the established jacket patterns, retaining their surface clearance."""

from collections import Counter

import bpy

from bv_common import M, REG


def trim(panel, outline):
    """Clip donor triangles in the pattern's x/z plane. Keep their fitted depth at every cut edge."""
    mesh = bpy.data.meshes.new("_pattern")
    mesh.from_pydata(panel.v, [], panel.f)
    mesh.calc_loop_triangles()
    out = M()
    indices = {}
    for tri in mesh.loop_triangles:
        poly = [panel.v[i] for i in tri.vertices]
        for j, (x, z) in enumerate(outline):
            nx, nz = outline[(j + 1) % len(outline)]
            clipped = []
            for k, a in enumerate(poly):
                b = poly[(k + 1) % len(poly)]
                da = (nx - x) * (a.z - z) - (nz - z) * (a.x - x)
                db = (nx - x) * (b.z - z) - (nz - z) * (b.x - x)
                if da >= 0:
                    clipped.append(a)
                if (da > 0) != (db > 0):
                    clipped.append(a.lerp(b, da / (da - db)))
            poly = clipped
        face = []
        for p in poly:
            key = tuple(round(c, 5) for c in p)
            if key not in indices:
                indices[key] = len(out.v)
                out.v.append(p)
            face.append(indices[key])
        if len(set(face)) >= 3:
            for j in range(1, len(face) - 1):
                f = (face[0], face[j], face[j + 1])
                if len(set(f)) == 3:
                    out.f.append(f)
                    out.r.append(panel.r[tri.polygon_index])
    bpy.data.meshes.remove(mesh)
    return out


def dinner_front(surf, shirt, button):
    shawl = [(0.068, 0.760), (0.077, 0.762), (0.085, 0.811),
             (0.104, 0.865), (0.110, 0.923), (0.093, 0.950), (0.075, 0.961), (0.055, 0.953),
             (0.046, 0.929), (0.049, 0.883), (0.060, 0.843)]
    bib = [(-0.011, 0.797), (0.011, 0.797), (0.044, 0.883), (-0.044, 0.883)]
    left = trim(shirt, shawl).reg("suit2")
    right = trim(shirt, [(-x, z) for x, z in reversed(shawl)]).reg("suit2")
    roll = left.add(right)
    for point in roll.v:
        # The lowest part of the shawl folds back onto the shirt below the breast.
        point.y += 0.003 * max(0, 1 - abs(point.z - 0.803) / 0.055)
        if point.z > 0.86:
            # The stock shirt sinks under the coat at its margins. Turn the facing out over the chest.
            surface, _ = surf.at(point.x, point.z)
            turn = 0.0046 * max(0, 1 - abs(point.z - 0.89) / 0.06)
            point.y = min(point.y, surface.y - 0.004) - turn
    # Turn the facing back at the neckline so the facing is sewn to the underlying jacket.
    edges = [(a, face[(i + 1) % len(face)]) for face in roll.f for i, a in enumerate(face)]
    counts = Counter(tuple(sorted(edge)) for edge in edges)
    seam = {}
    for a, b in edges:
        if counts[tuple(sorted((a, b)))] != 1 or min(roll.v[a].z, roll.v[b].z) < 0.932:
            continue
        for i in (a, b):
            if i not in seam:
                p = roll.v[i]
                turnback, _ = surf.at(p.x, p.z)
                turnback.y = max(turnback.y + 0.002, p.y + 0.003)
                seam[i] = len(roll.v)
                roll.v.append(turnback)
        roll.f.append((b, a, seam[a], seam[b]))
        roll.r.append(REG["suit2"])
    front = roll.add(trim(shirt, bib))
    return front.add(button)
