#!/usr/bin/env python3
"""Movement-space metrics for a top-down walkability grid: how open or closed a level plays.

Input: an .npz with
  walk  uint8 HxW, 1 = walkable (the agent's centre may stand here)
  play  uint8 HxW, 1 = inside the playable area (the denominator)
  cell  float, metres per cell
  origin float[2], world x,z of the corner of cell [0,0] (row = z, column = x)
  roads uint8 HxW, optional, 1 = within a road corridor
  pois  float Nx2, optional, world xz of named places; poi_names str N, optional
  erode float, optional, agent radius already removed from `walk` (adds 2*erode to physical widths)

Output: JSON on stdout. Deterministic (fixed seed). numpy only; scipy is used when present.

Method notes (also in research/duckov-re/FOREST_FINDINGS.md):
- Two views. `fine` uses every blocked cell. `coarse` first fills blocked components no larger than
  --clutter-max (trunks, rocks, props), so its widths and clearings describe space between masses.
- Distances use an exact Euclidean distance transform (EDT) of the walkable mask; cells outside the
  raster count as blocked; the playable boundary is not a wall.
- axis_2d: width at a medial-axis cell = 2*D - cell, where D is the centre-to-centre distance to the
  nearest blocked cell (the half-cell correction makes an n-cell corridor measure n*cell).
- Medial axis = cells that are a strict local maximum of D along some direction, pruned with the
  feature-transform bisector test (the nearest blocked cells of p and a neighbour span > 120 degrees
  as seen from p). This drops corner spurs, keeps corridor centrelines. Equidistant features can be
  picked differently by scipy and the numpy fallback, so axis cell counts may differ by a few percent.
- axis_thickness / cells_thickness: local thickness (diameter of the largest clear disc containing
  the cell), sampled on the medial axis or on every walkable cell. Less sensitive to ragged edges.
- Classes: road = inside `roads`; offroad = outside it; trail = offroad and width < --trail-max.
- Clearings = local maxima of D with inscribed radius >= --clearing-min, merged when a centre lies
  inside a larger accepted disc or an earlier clearing's region; core area = cells grown from the
  centre with D >= 0.6 * its radius; grown area = that core dilated by 0.6 * radius.
- Path ratio = 8-connected grid shortest path (no corner cutting) over walkable cells of the playable
  (or --route-key) mask, divided by the straight line, and by the octile straight line to remove
  grid-metric bias. Pairs: pairs // 10 random sources with ten random targets each, fixed seed.
"""
import argparse
import heapq
import json
import math
import sys

import numpy as np

try:
    from scipy import ndimage as _ndi
    from scipy.sparse import csr_matrix as _csr
    from scipy.sparse.csgraph import dijkstra as _dijkstra
    HAVE_SCIPY = True
except ImportError:  # numpy fallbacks below
    HAVE_SCIPY = False

PERCENTILES = (10, 25, 50, 75, 90)
NEIGHBOURS8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description='Walkability grid metrics (JSON on stdout).')
    parser.add_argument('npz')
    parser.add_argument('--play-key', default='play', help='npz key holding the playable mask')
    parser.add_argument('--route-key', default=None,
                        help='npz key of the mask paths may use (default: the playable mask); pairs stay in play')
    parser.add_argument('--trail-max', type=float, default=8.0, help='narrow corridor width cap, m')
    parser.add_argument('--clearing-min', type=float, default=6.0, help='minimum inscribed radius, m')
    parser.add_argument('--clearing-grow', type=float, default=0.6, help='region-grow fraction of radius')
    parser.add_argument('--pairs', type=int, default=200)
    parser.add_argument('--pair-min', type=float, default=10.0, help='minimum straight-line pair distance, m')
    parser.add_argument('--pair-max', type=float, default=1e9, help='maximum straight-line pair distance, m')
    parser.add_argument('--seed', type=int, default=20261116)
    parser.add_argument('--bisector-deg', type=float, default=120.0)
    parser.add_argument('--mass-big', type=float, default=200.0, help='large blocked mass threshold, m2')
    parser.add_argument('--clutter-max', type=float, default=25.0,
                        help='blocked components up to this area (m2) are clutter; the coarse view fills them')
    parser.add_argument('--no-scipy', action='store_true', help='force the numpy fallbacks')
    parser.add_argument('--list-clearings', action='store_true', help='include every clearing in the JSON')
    return parser.parse_args(argv)


# ---------- small numeric helpers ----------

def pct(values, which=PERCENTILES):
    values = np.asarray(values, dtype=float)
    if values.size == 0:
        return {f'p{p}': None for p in which}
    return {f'p{p}': round(float(np.percentile(values, p)), 2) for p in which}


def summary(values):
    values = np.asarray(values, dtype=float)
    out = {'n': int(values.size)}
    out.update(pct(values))
    return out


def shift(a, dr, dc, fill):
    """a shifted so out[r, c] = a[r + dr, c + dc]; outside cells get `fill`."""
    out = np.full_like(a, fill)
    rows, cols = a.shape
    rs, re = max(0, -dr), min(rows, rows - dr)
    cs, ce = max(0, -dc), min(cols, cols - dc)
    out[rs:re, cs:ce] = a[rs + dr:re + dr, cs + dc:ce + dc]
    return out


# ---------- distance transform ----------

def edt(mask, indices=False, outside=False, limit=None):
    """Exact EDT in cells: distance from each True cell to the nearest False cell.
    Cells beyond the raster edge take the value `outside` (False = they are blocked, the default for
    walkability; True = they are ignored, which is what dilation of a mask needs).
    Optionally returns nearest-False (row, col). `limit` (cells) lets the numpy fallback stop early;
    distances above it are then only guaranteed to be > limit."""
    padded = np.pad(np.asarray(mask, dtype=bool), 1, constant_values=outside)
    if padded.all():
        return np.full(np.shape(mask), np.inf)
    if HAVE_SCIPY:
        result = _ndi.distance_transform_edt(padded, return_indices=indices)
    else:
        result = _edt_numpy(padded, indices, limit)
    if not indices:
        return result[1:-1, 1:-1]
    dist, idx = result
    return dist[1:-1, 1:-1], (idx[0][1:-1, 1:-1] - 1, idx[1][1:-1, 1:-1] - 1)


def _column_pass(mask):
    """Per column: distance (in rows) to and row index of the nearest False cell."""
    rows, cols = mask.shape
    big = rows + cols + 1
    dist = np.where(mask, big, 0).astype(np.int64)
    near = np.where(mask, -1, np.arange(rows)[:, None]).astype(np.int64)
    for r in range(1, rows):
        better = dist[r - 1] + 1 < dist[r]
        dist[r] = np.where(better, dist[r - 1] + 1, dist[r])
        near[r] = np.where(better, near[r - 1], near[r])
    for r in range(rows - 2, -1, -1):
        better = dist[r + 1] + 1 < dist[r]
        dist[r] = np.where(better, dist[r + 1] + 1, dist[r])
        near[r] = np.where(better, near[r + 1], near[r])
    return dist, near


def _edt_numpy(mask, indices, limit=None):
    """Two-pass exact EDT: column distances, then a row pass over growing column offsets k
    until k^2 exceeds every current squared distance (so the minimum is exact)."""
    gdist, gnear = _column_pass(mask)
    g2 = gdist.astype(np.float64) ** 2
    best = g2.copy()
    cols = np.arange(mask.shape[1])
    bestcol = np.broadcast_to(cols, mask.shape).copy()
    k = 1
    stop = mask.shape[1] if limit is None else min(mask.shape[1], int(math.ceil(limit)) + 1)
    while k < stop and k * k < best.max():
        for sign in (-1, 1):
            cand = shift(g2, 0, sign * k, np.inf) + k * k
            better = cand < best
            best = np.where(better, cand, best)
            bestcol = np.where(better, cols + sign * k, bestcol)
        k += 1
    dist = np.sqrt(best)
    if not indices:
        return dist
    rows = np.arange(mask.shape[0])[:, None]
    nearrow = gnear[np.broadcast_to(rows, mask.shape), bestcol]
    return dist, np.stack([nearrow, bestcol])


# ---------- connected components ----------

def label(mask, connectivity=8):
    """Connected-component labels (0 = background) and the count."""
    mask = np.asarray(mask, dtype=bool)
    if HAVE_SCIPY:
        structure = np.ones((3, 3), dtype=int) if connectivity == 8 else None
        return _ndi.label(mask, structure=structure)
    return _label_runs(mask, connectivity)


def _row_runs(mask):
    runs = []
    for r in range(mask.shape[0]):
        padded = np.concatenate([[0], mask[r].astype(np.int8), [0]])
        edges = np.flatnonzero(np.diff(padded))
        runs.append(list(zip(edges[0::2], edges[1::2] - 1)))
    return runs


def _find(parent, i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


def _label_runs(mask, connectivity):
    """Run-length union-find labelling (numpy fallback for scipy.ndimage.label)."""
    runs = _row_runs(mask)
    slack = 1 if connectivity == 8 else 0
    ids, parent, prev = [], [], []
    for row_runs in runs:
        current = []
        j = 0
        for start, end in row_runs:
            me = len(parent)
            parent.append(me)
            while j < len(prev) and prev[j][1] < start - slack:
                j += 1
            k = j
            while k < len(prev) and prev[k][0] <= end + slack:
                a, b = _find(parent, me), _find(parent, prev[k][2])
                parent[max(a, b)] = min(a, b)
                k += 1
            current.append((start, end, me))
        ids.append(current)
        prev = current
    return _paint_runs(mask.shape, ids, parent)


def _paint_runs(shape, ids, parent):
    out = np.zeros(shape, dtype=np.int64)
    remap = {}
    for r, row in enumerate(ids):
        for start, end, me in row:
            root = _find(parent, me)
            remap.setdefault(root, len(remap) + 1)
            out[r, start:end + 1] = remap[root]
    return out, len(remap)


def max_filter(a, radius):
    """Square-window maximum filter (window 2*radius+1)."""
    if HAVE_SCIPY:
        return _ndi.maximum_filter(a, size=2 * radius + 1, mode='constant', cval=-np.inf)
    out = a.copy()
    for k in range(1, radius + 1):
        out = np.maximum(out, np.maximum(shift(a, 0, k, -np.inf), shift(a, 0, -k, -np.inf)))
    rows = out.copy()
    for k in range(1, radius + 1):
        out = np.maximum(out, np.maximum(shift(rows, k, 0, -np.inf), shift(rows, -k, 0, -np.inf)))
    return out


# ---------- metric 1: walkable share ----------

def walkable_share(walk, play, cell):
    area = cell * cell
    play_cells = int(play.sum())
    walk_cells = int((walk & play).sum())
    return {
        'play_m2': round(play_cells * area, 1),
        'walkable_m2': round(walk_cells * area, 1),
        'blocked_m2': round((play_cells - walk_cells) * area, 1),
        'walkable_share': round(walk_cells / max(play_cells, 1), 4),
    }


# ---------- metric 3: corridor widths ----------

def medial_axis(dist, feat_rows, feat_cols, walk, bisector_deg):
    """Strict directional ridge of the EDT, kept only where the bisector angle is wide."""
    ridge = np.zeros(dist.shape, dtype=bool)
    for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
        before = shift(dist, -dr, -dc, 0.0)
        after = shift(dist, dr, dc, 0.0)
        ridge |= ((dist > before) & (dist >= after)) | ((dist >= before) & (dist > after))
    ridge &= walk & (dist >= 1.0)
    return ridge & wide_bisector(feat_rows, feat_cols, ridge, bisector_deg)


def wide_bisector(feat_rows, feat_cols, ridge, bisector_deg):
    """True where the nearest-blocked features of a cell and one of its 8 neighbours subtend more than
    bisector_deg as seen from the cell."""
    rr, cc = np.nonzero(ridge)
    v1 = np.stack([feat_rows[rr, cc] - rr, feat_cols[rr, cc] - cc], axis=1).astype(float)
    min_cos = np.ones(len(rr))
    rows, cols = ridge.shape
    for dr, dc in NEIGHBOURS8:
        nr, nc = np.clip(rr + dr, 0, rows - 1), np.clip(cc + dc, 0, cols - 1)
        v2 = np.stack([feat_rows[nr, nc] - rr, feat_cols[nr, nc] - cc], axis=1).astype(float)
        norms = np.maximum(np.linalg.norm(v1, axis=1) * np.linalg.norm(v2, axis=1), 1e-9)
        min_cos = np.minimum(min_cos, (v1 * v2).sum(1) / norms)
    keep = np.zeros(ridge.shape, dtype=bool)
    keep[rr, cc] = min_cos < math.cos(math.radians(bisector_deg))
    return keep


def local_thickness(dist, walk):
    """Local thickness in cells: for each walkable cell, the radius of the largest disc that fits in the
    walkable space and contains the cell (Hildebrand and Ruegsegger 1997). Computed as the largest
    integer radius r whose morphological opening (centres with D >= r, dilated by r) covers the cell."""
    thick = np.where(walk, 1.0, 0.0)
    top = int(np.floor(dist.max())) if walk.any() else 0
    for r in range(2, top + 1):
        centres = dist >= r
        covered = edt(~centres, outside=True, limit=r) <= r - 0.5
        thick = np.where(covered & walk, float(r), thick)
    return thick


def class_masks(axis_or_cells, play, roads, width, trail_max):
    on = axis_or_cells & play
    classes = {'overall': on}
    if roads is not None:
        classes['road'] = on & roads
        classes['offroad'] = on & ~roads
        classes['trail'] = on & ~roads & (width < trail_max)
    else:
        classes['trail'] = on & (width < trail_max)
    return classes


def corridor_widths(dist, axis, walk, play, roads, cell, erode, trail_max):
    """Widths in metres of walkable (agent-centre) space; add physical_width_add_m for wall-to-wall."""
    axis_width = 2.0 * dist * cell - cell
    thick = local_thickness(dist, walk)
    thick_width = 2.0 * thick * cell - cell
    out = {'axis_2d': {}, 'axis_thickness': {}, 'cells_thickness': {}}
    for name, mask in class_masks(axis, play, roads, axis_width, trail_max).items():
        out['axis_2d'][name] = summary(axis_width[mask])
    for name, mask in class_masks(axis, play, roads, thick_width, trail_max).items():
        out['axis_thickness'][name] = summary(thick_width[mask])
    for name, mask in class_masks(walk, play, roads, thick_width, trail_max).items():
        out['cells_thickness'][name] = summary(thick_width[mask])
    out['axis_length_m_approx'] = round(float((axis & play).sum()) * cell, 1)
    out['physical_width_add_m'] = round(2.0 * erode, 3)
    out['trail_max_m'] = trail_max
    return out, thick_width


# ---------- metric 4: clearings ----------

def clearing_centres(dist, walk_play, cell, min_radius):
    radius_cells = max(1, int(round(min_radius / cell)))
    peaks = (dist >= max_filter(dist, radius_cells)) & walk_play & (dist * cell >= min_radius)
    rr, cc = np.nonzero(peaks)
    order = np.lexsort((cc, rr, -dist[rr, cc]))
    accepted = []
    for i in order:
        r, c, d = int(rr[i]), int(cc[i]), float(dist[rr[i], cc[i]])
        if all(math.hypot(r - a[0], c - a[1]) > max(a[2], d) for a in accepted):
            accepted.append((r, c, d))
    return accepted


def grow_clearing(dist, claimed, centre, grow, cell):
    r, c, d = centre
    half = int(math.ceil(4 * d)) + 2
    r0, r1 = max(0, r - half), min(dist.shape[0], r + half + 1)
    c0, c1 = max(0, c - half), min(dist.shape[1], c + half + 1)
    window = (dist[r0:r1, c0:c1] >= grow * d) & ~claimed[r0:r1, c0:c1]
    labels, _ = label(window)
    region = labels == labels[r - r0, c - c0]
    if labels[r - r0, c - c0] == 0:
        region[:] = False
    claimed[r0:r1, c0:c1] |= region
    ring = edt(~region, outside=True, limit=grow * d) <= grow * d
    return int(region.sum()), int(ring.sum()), (r0, c0)


def clearings(dist, walk_play, roads, pois, cell, origin, args):
    centres = clearing_centres(dist, walk_play, cell, args.clearing_min)
    claimed = np.zeros(dist.shape, dtype=bool)
    road_dist = edt(~roads) * cell if roads is not None else None
    rows = []
    for r, c, d in centres:
        if claimed[r, c]:
            continue  # inside a larger clearing's grown region: merged
        core, grown, _ = grow_clearing(dist, claimed, (r, c, d), args.clearing_grow, cell)
        rows.append(clearing_row(r, c, d, core, grown, road_dist, pois, cell, origin))
    return rows


def clearing_row(r, c, d, core, grown, road_dist, pois, cell, origin):
    radius = d * cell - cell / 2.0
    x = origin[0] + (c + 0.5) * cell
    z = origin[1] + (r + 0.5) * cell
    row = {'x': round(x, 1), 'z': round(z, 1), 'radius_m': round(radius, 2),
           'core_area_m2': round(core * cell * cell, 1), 'grown_area_m2': round(grown * cell * cell, 1)}
    if road_dist is not None:
        row['road_dist_m'] = round(float(road_dist[r, c]), 1)
        row['off_road'] = bool(road_dist[r, c] > radius)
    if pois is not None and len(pois[0]):
        gaps = np.hypot(pois[0][:, 0] - x, pois[0][:, 1] - z)
        k = int(np.argmin(gaps))
        row['nearest_poi'] = str(pois[1][k])
        row['poi_dist_m'] = round(float(gaps[k]), 1)
    return row


def clearing_summary(rows, list_all):
    def block(sel):
        return {'count': len(sel), 'radius_m': summary([s['radius_m'] for s in sel]),
                'core_area_m2': summary([s['core_area_m2'] for s in sel]),
                'grown_area_m2': summary([s['grown_area_m2'] for s in sel]),
                'max_radius_m': max([s['radius_m'] for s in sel], default=None)}
    out = {'all': block(rows)}
    if rows and 'off_road' in rows[0]:
        out['off_road'] = block([s for s in rows if s['off_road']])
    near = [s for s in rows if 'poi_dist_m' in s and s['poi_dist_m'] <= s['radius_m'] + 15.0]
    best = {}
    for s in sorted(near, key=lambda s: -s['radius_m']):
        best.setdefault(s['nearest_poi'], s)
    out['poi_coincident_rule'] = 'nearest POI within inscribed radius + 15 m of the clearing centre'
    out['poi_coincident'] = list(best.values())
    if list_all:
        out['list'] = rows
    return out


# ---------- metric 5: blocked masses ----------

def blocked_components(walk, play):
    """Labels and areas (cells) of 8-connected blocked components inside the playable area."""
    labels, count = label(play & ~walk)
    sizes = np.bincount(labels.ravel(), minlength=count + 1)[1:]
    return labels, sizes


def blocked_masses(labels, sizes, cell, args):
    area = sizes * cell * cell
    total = float(area.sum())
    bins = [0.0, 2.0, args.clutter_max, args.mass_big, 1000.0, np.inf]
    classes = {}
    for lo, hi in zip(bins[:-1], bins[1:]):
        sel = (area > lo) & (area <= hi)
        share = round(float(area[sel].sum()) / max(total, 1e-9), 4)
        classes[f'{lo:g}-{hi:g}_m2'] = {'count': int(sel.sum()), 'area_share': share}
    return {
        'count': int(len(area)),
        'area_m2': summary(area),
        'total_m2': round(total, 1),
        'largest': largest_mass(labels, area, cell) if len(area) else None,
        'share_in_masses_gt_%g_m2' % args.mass_big: round(float(area[area > args.mass_big].sum()) / max(total, 1), 4),
        'size_classes': classes,
    }


def largest_mass(labels, area, cell):
    k = int(np.argmax(area)) + 1
    rr, cc = np.nonzero(labels == k)
    return {'area_m2': round(float(area[k - 1]), 1),
            'bbox_m': [round((int(rr.max()) - int(rr.min()) + 1) * cell, 1),
                       round((int(cc.max()) - int(cc.min()) + 1) * cell, 1)]}


def clutter_stats(labels, sizes, walk, play, cell, clutter_max):
    """Small blocked components (trunks, rocks, props): count, density per 1000 m2 of walkable ground,
    and nearest-neighbour spacing of their centroids."""
    small = np.flatnonzero(sizes * cell * cell <= clutter_max) + 1
    walk_m2 = float((walk & play).sum()) * cell * cell
    if not len(small):
        return {'count': 0}
    rr, cc = np.nonzero(np.isin(labels, small))
    ids = labels[rr, cc]
    counts = np.bincount(ids)
    cy = np.bincount(ids, rr)[small] / counts[small]
    cx = np.bincount(ids, cc)[small] / counts[small]
    return {'count': int(len(small)), 'per_1000_m2_walkable': round(1000.0 * len(small) / max(walk_m2, 1e-9), 2),
            'area_m2': summary(sizes[small - 1] * cell * cell),
            'nn_spacing_m': summary(nearest_neighbour(np.stack([cy, cx], axis=1)) * cell)}


def nearest_neighbour(points, bucket=64.0):
    """Nearest-neighbour distance for each point (grid-bucketed; points in cell units)."""
    keys = np.floor(points / bucket).astype(int)
    table = {}
    for i, key in enumerate(map(tuple, keys)):
        table.setdefault(key, []).append(i)
    out = np.full(len(points), np.inf)
    for i, (kr, kc) in enumerate(keys):
        near = [j for dr in (-1, 0, 1) for dc in (-1, 0, 1) for j in table.get((kr + dr, kc + dc), []) if j != i]
        if near:
            out[i] = np.min(np.hypot(*(points[near] - points[i]).T))
    return out[np.isfinite(out)]


def declutter(walk, labels, sizes, cell, clutter_max):
    """Coarse view: blocked components no larger than clutter_max become walkable."""
    small = np.flatnonzero(sizes * cell * cell <= clutter_max) + 1
    return walk | np.isin(labels, small)


# ---------- metric 6: path ratio ----------

def grid_graph(free):
    """8-connected graph over free cells, diagonal moves only when both orthogonal cells are free."""
    index = -np.ones(free.shape, dtype=np.int64)
    index[free] = np.arange(int(free.sum()))
    src, dst, cost = [], [], []
    for dr, dc in NEIGHBOURS8:
        ok = free & shift(free, dr, dc, False)
        if dr and dc:
            ok &= shift(free, dr, 0, False) & shift(free, 0, dc, False)
        rr, cc = np.nonzero(ok)
        src.append(index[rr, cc])
        dst.append(index[rr + dr, cc + dc])
        cost.append(np.full(len(rr), math.sqrt(2.0) if dr and dc else 1.0))
    return index, np.concatenate(src), np.concatenate(dst), np.concatenate(cost)


def shortest_from(graph, n, sources):
    src, dst, cost = graph
    if HAVE_SCIPY:
        matrix = _csr((cost, (src, dst)), shape=(n, n))
        return _dijkstra(matrix, directed=True, indices=sources)
    return np.stack([_dijkstra_heap(src, dst, cost, n, s) for s in sources])


def _dijkstra_heap(src, dst, cost, n, source):
    order = np.argsort(src, kind='stable')
    starts = np.searchsorted(src[order], np.arange(n + 1))
    nbr, wts = dst[order], cost[order]
    best = np.full(n, np.inf)
    best[source] = 0.0
    heap = [(0.0, source)]
    while heap:
        d, u = heapq.heappop(heap)
        if d > best[u]:
            continue
        for k in range(starts[u], starts[u + 1]):
            v, nd = nbr[k], d + wts[k]
            if nd < best[v]:
                best[v] = nd
                heapq.heappush(heap, (nd, v))
    return best


def main_component(free):
    labels, count = label(free)
    if not count:
        return np.zeros(free.shape, dtype=bool)
    return labels == (np.argmax(np.bincount(labels.ravel())[1:]) + 1)


def path_ratios(free, pairs, cell, args):
    """Shortest 8-connected paths over `free` for the given cell pairs (all inside one component)."""
    labels, _ = label(free)
    comp = labels == labels[pairs[0][0]]
    index, src, dst, cost = grid_graph(comp)
    sources = sorted({p[0] for p in pairs})
    dist = shortest_from((src, dst, cost), int(comp.sum()), [int(index[s]) for s in sources])
    row_of = {s: i for i, s in enumerate(sources)}
    return ratio_stats(pairs, dist, row_of, index, cell, comp, args)


def sample_pairs(main, args, cell):
    """Fixed-seed pairs: pairs // 10 sources, ten targets each, straight distance >= pair_min."""
    rng = np.random.default_rng(args.seed)
    rr, cc = np.nonzero(main)
    n_sources = max(1, args.pairs // 10)
    pairs = []
    for s in rng.choice(len(rr), size=n_sources, replace=False):
        found = 0
        while found < args.pairs // n_sources:
            t = int(rng.integers(len(rr)))
            if args.pair_min <= math.hypot(rr[t] - rr[s], cc[t] - cc[s]) * cell <= args.pair_max:
                pairs.append(((int(rr[s]), int(cc[s])), (int(rr[t]), int(cc[t]))))
                found += 1
    return pairs


def ratio_stats(pairs, dist, row_of, index, cell, main, args):
    euclid, octile, ratio_e, ratio_o = [], [], [], []
    for a, b in pairs:
        dr, dc = abs(a[0] - b[0]), abs(a[1] - b[1])
        straight = math.hypot(dr, dc)
        octo = max(dr, dc) + (math.sqrt(2.0) - 1.0) * min(dr, dc)
        path = float(dist[row_of[a], index[b]])
        euclid.append(straight * cell)
        octile.append(octo * cell)
        ratio_e.append(path / straight)
        ratio_o.append(path / octo)
    return {'pairs': len(pairs), 'seed': args.seed, 'pair_min_m': args.pair_min,
            'component_m2': round(float(main.sum()) * cell * cell, 1),
            'straight_m': summary(euclid),
            'ratio_path_over_straight': summary(ratio_e) | {'mean': round(float(np.mean(ratio_e)), 3)},
            'ratio_path_over_octile': summary(ratio_o) | {'mean': round(float(np.mean(ratio_o)), 3)},
            'share_ratio_gt_1_5': round(float(np.mean(np.asarray(ratio_o) > 1.5)), 3)}


# ---------- driver ----------

def load(path, play_key):
    data = np.load(path, allow_pickle=False)
    walk = data['walk'].astype(bool)
    play = data[play_key].astype(bool)
    roads = data['roads'].astype(bool) if 'roads' in data.files else None
    pois = None
    if 'pois' in data.files:
        names = data['poi_names'] if 'poi_names' in data.files else np.arange(len(data['pois'])).astype(str)
        pois = (np.asarray(data['pois'], dtype=float).reshape(-1, 2), names)
    erode = float(data['erode']) if 'erode' in data.files else 0.0
    return walk, play, float(data['cell']), np.asarray(data['origin'], dtype=float), roads, pois, erode


def view_metrics(walk, play, route, roads, pois, cell, origin, erode, pairs, args):
    """Width, clearing and path metrics for one walkability view."""
    dist, (feat_r, feat_c) = edt(walk, indices=True)
    axis = medial_axis(dist, feat_r, feat_c, walk, args.bisector_deg)
    widths, _ = corridor_widths(dist, axis, walk, play, roads, cell, erode, args.trail_max)
    rows = clearings(dist, walk & play, roads, pois, cell, origin, args)
    return {
        'walkable': walkable_share(walk, play, cell),
        'corridor_width_m': widths,
        'clearings': clearing_summary(rows, args.list_clearings),
        'path_ratio': path_ratios(walk & (play | route), pairs, cell, args),
    }


def run(args):
    walk, play, cell, origin, roads, pois, erode = load(args.npz, args.play_key)
    route = np.load(args.npz)[args.route_key].astype(bool) if args.route_key else play
    labels, sizes = blocked_components(walk, play)
    pairs = sample_pairs(main_component(walk & play), args, cell)
    coarse = declutter(walk, labels, sizes, cell, args.clutter_max)
    return {
        'input': {'npz': args.npz, 'play_key': args.play_key, 'route_key': args.route_key or args.play_key,
                  'shape': list(walk.shape), 'cell_m': cell,
                  'erode_m': erode, 'clutter_max_m2': args.clutter_max, 'scipy': HAVE_SCIPY},
        'blocked_masses': blocked_masses(labels, sizes, cell, args),
        'clutter': clutter_stats(labels, sizes, walk, play, cell, args.clutter_max),
        'fine': view_metrics(walk, play, route, roads, pois, cell, origin, erode, pairs, args),
        'coarse': view_metrics(coarse, play, route, roads, pois, cell, origin, erode, pairs, args),
    }


def main(argv=None):
    global HAVE_SCIPY
    args = parse_args(argv)
    if args.no_scipy:
        HAVE_SCIPY = False
    json.dump(run(args), sys.stdout, indent=2)
    sys.stdout.write('\n')


if __name__ == '__main__':
    main()
