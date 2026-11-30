"""Cut both shawl facings and the dress shirt out of the suit shell, using its original shoulder and hem."""
from bisect import bisect_right

from bv_common import M, REG, smooth


# Height, half width of the shirt, and outer edge of the shawl. Both ends close on the centre seam.
PATTERN = [(0.6044, 0, 0), (.6505, .007, .030), (.7000, .019, .100), (.7498, .036, .146),
           (.7983, .052, .173), (.8443, .065, .183), (.8858, .076, .177), (.9216, .081, .161),
           (.9517, .075, .137), (.9767, .062, .111), (.9966, 0, 0)]


def widths(z):
    if not PATTERN[0][0] < z < PATTERN[-1][0]:
        return 0, 0
    i = bisect_right(PATTERN, (z, float("inf"), float("inf"))) - 1
    a, b = PATTERN[i:i + 2]
    t = (z - a[0]) / (b[0] - a[0])
    return tuple(a[k] + (b[k] - a[k]) * t for k in (1, 2))


def dinner_jacket(mesh, size=0):
    mesh.calc_loop_triangles()
    shell, vertices, chest_faces = M(), {}, []

    def vertex(point):
        key = tuple(round(c, 5) for c in point)
        if key not in vertices:
            vertices[key] = len(shell.v)
            p = point.copy()
            if p.y < -.04:
                # The abdomen folds up to the tie blade in the roll. Flatten the front of the skirt
                # as well as the shirt, spreading the change across the whole panel.
                belly = (1 - smooth(.69, .84, p.z)) * smooth(.355, .44, p.z)
                shirt = smooth(.63, .72, p.z) * (1 - smooth(.928, .967, p.z))
                knot = (1 - smooth(.025, .090, abs(p.x))) * (1 - smooth(.022, .054, abs(p.z - .908)))
                breadth = .104 + .062 * smooth(.65, .76, p.z)
                taper = 1 - smooth(.063, breadth, abs(p.x))
                p.y *= 1 - ((.245 + size * .105) * belly + .087 * shirt) * taper
                # Fair the shirt between the waist fold and collar so the V stays smooth as the chest turns.
                placket = smooth(.70, .795, p.z) * (1 - smooth(.835, .895, p.z))
                p.y += .031 * placket * (1 - smooth(.065, .138, abs(p.x)))
                p.y += .044 * knot
                inner, outer = widths(p.z)
                if inner < abs(p.x) < outer:
                    across = (abs(p.x) - inner) / (outer - inner)
                    p.y -= .0014 * 4 * across * (1 - across) * smooth(.64, .72, p.z)
                # Shape the armhole where the suit sleeve folds across the upper chest.
                shoulder = smooth(.122, .168, abs(p.x)) * (1 - smooth(.036, .075, abs(p.z - .900)))
                shoulder *= smooth(.040, .114, -p.y)
                p.x *= 1 - .075 * shoulder
                p.y += .010 * shoulder
            shell.v.append(p)
        return vertices[key]

    def fan(points, region):
        face = list(dict.fromkeys(vertex(p) for p in points))
        if len(face) >= 3:
            for k in range(1, len(face) - 1):
                shell.f.append((face[0], face[k], face[k + 1]))
                shell.r.append(region)
                chest_faces.append(tri.normal.y < -.5)

    def split(poly, distance):
        low, high = [], []
        for i, a in enumerate(poly):
            b = poly[(i + 1) % len(poly)]
            da, db = distance(a), distance(b)
            if da <= 1e-5:
                low.append(a)
            if da >= -1e-5:
                high.append(a)
            if min(da, db) < -1e-5 and max(da, db) > 1e-5:
                edge = a.lerp(b, da / (da - db))
                low.append(edge)
                high.append(edge)
        return low, high

    def hem(p):
        # Rounded facing tips either side of the button. The central shirt ends at the top of the button.
        dx = min(1, abs(abs(p.x) - .018) / .018)
        return p.z - (.642 + .007 * dx * dx)

    def fold(p):
        return abs(p.x) - .064 * smooth(.38, .44, p.z) * (1 - smooth(.74, .85, p.z))

    def emit(points, region):
        # Continue cut edges across adjoining faces, including the plain cloth outside the V.
        for band, below in zip(split(points, hem), (True, False)):
            if not band:
                continue
            colour = region
            if below and region in (REG["shirt"], REG["suit2"]) and min(p.z for p in band) > .59:
                colour = REG["suit"]
            if max(p.y for p in band) <= -.04:
                for group in split(band, fold):
                    fan(group, colour)
            else:
                fan(band, colour)

    for tri in mesh.loop_triangles:
        points = [mesh.vertices[i].co.copy() for i in tri.vertices]
        reg = mesh.attributes["reg"].data[tri.polygon_index].value
        if reg != REG["suit"] or max(p.y for p in points) > -.035 or max(p.z for p in points) <= PATTERN[0][0]:
            emit(points, reg)
            continue
        # The source has a centre seam. Split each triangle at each facing edge, retaining its fitted depth.
        side = 1 if sum(p.x for p in points) > 0 else -1
        poly = []
        for p in points:
            inner, outer = widths(p.z)
            poly.append((p, *(side * p.x - w for w in (inner, (inner + outer) / 2, outer))))
        for axis, zone in ((1, "shirt"), (2, "suit2"), (3, "suit2")):
            inner, outer = [], []
            for i, a in enumerate(poly):
                b = poly[(i + 1) % len(poly)]
                da, db = a[axis], b[axis]
                if da <= 1e-5:
                    inner.append(a)
                if da >= -1e-5:
                    outer.append(a)
                if min(da, db) < -1e-5 and max(da, db) > 1e-5:
                    t = da / (da - db)
                    edge = (a[0].lerp(b[0], t), *(u + t * (v - u) for u, v in zip(a[1:], b[1:])))
                    inner.append(edge)
                    outer.append(edge)
            emit([v[0] for v in inner], REG[zone])
            poly = outer
        emit([v[0] for v in poly], reg)
    return shell, chest_faces
