"""Factions v0.2 (LORE.md): what the new factions leave on the island. Original designs, no real-franchise looks.

  prop_longboat    the Rum Runners' landing boat, beached: bow on the sand, stern in the water. Seats four on two
                   thwarts, four oars shipped along them, a pennant on the stern, a grapnel run out up the beach.
                   Origin = where the forefoot of the keel rests on the sand; the bow points at -y (three.js +z).
  cont_treasure    their treasure chest: banded planks under a barrel lid, the skull and crossed bananas on a plate on
                   the crown. `lid` (hinge at the back, axis x) and `mark`, like every typed container.
  npc_robot_r1     Prototype R-1, the warden's first robot guard: a chunky tin monkey in prison-guard navy and banana
                   yellow, switched off and slumped against the lid of its shipping crate, its tail a power cord with
                   the plug pulled. `panel` = the chest hatch, hinged along its top edge on the x axis: the standard
                   lid rotation (rotation.x 0 -> CRATE_LID_OPEN) lifts it up and out. `eye` = the two lenses on their
                   own material `r1_eye`, dark: swap in a lit material for the gag (root extra `eyeOn` = its colour).
  prop_saucer      a retro flying saucer, 6 m across, that came in nose first: half buried at 24 degrees in a berm of
                   scorched earth. `lights` = the three portlights that still work (material `saucer_glow`).
  prop_rum_ship    the Rum Runners' cutter at anchor off Smuggler's Cove: rum_ship.py.
  cont_alien_pod   a sealed pod thrown clear of it: a finned capsule with a glowing seam and porthole (material
                   `pod_glow`), the dome is the `lid`; the novelty ray-gun lies in its cradle inside.

A piece's parts that must be found by name are listed in tools/blender/factions/check_glb.mjs.
"""
from kit import *
from g_containers import _hinges, _shell, gear_outline, hand, INSIDE, BRASS
import rum_ship

G = "factions"
Geo.LIFT_STEP = 0.0026                      # stacked paint steps 2.6 mm: the game's z-fight gate takes 2 mm as one plane
NAVY, NAVY_D, NAVY_L = "#2b4170", "#1f3054", "#3a5690"          # the warden's livery (the riot helmet and the kevlar)
TIN, TIN_D, TIN_L = "#9aa5aa", "#5d676d", "#c3ccd0"
HULL, HULL_D, HULL_L = "#d6e0cf", "#a9b6a6", "#eef3e6"          # the saucer and its pod: pale mint enamel
ALIEN_RED, ALIEN_RED_D = "#d7402f", "#a52c22"
ALIEN_GLASS = "#4fb7b0"
POD_GLOW = "#5dffb0"
SCORCH, SCORCH_D, CHAR = "#4a3d33", "#33291f", "#221c18"
FLAG = "#2a2630"
BONE = "#efe3c5"
EYE_OFF, EYE_ON = "#3a1512", "#ff5533"


# ---------------------------------------------------------------- the Rum Runners' mark: a skull over crossed bananas
def _crescent(s, n=8):
    """a banana crescent about s long, lying along x, as a quad strip"""
    out, inn = [], []
    for i in range(n + 1):
        t = i / n
        a = radians(200 + 140 * t)
        out.append((cos(a) * 0.5 * s, sin(a) * 0.5 * s + 0.3 * s))
        k = sin(pi * (0.05 + 0.9 * t)) ** 0.7              # never zero: the tips are blunt, like a banana's
        inn.append((cos(a) * 0.5 * s * (1 - 0.3 * k), sin(a) * 0.5 * s * (1 - 0.38 * k) + 0.3 * s))
    V, F = [], []
    for i in range(n + 1):
        V.append((out[i][0], out[i][1], 0)); V.append((inn[i][0], inn[i][1], 0))
    for i in range(n):
        F.append([2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1])
    return V, F, [0] * len(F)


def icon_skull(g, M, s=1.0, bone=BONE, dark=CHAR, banana_col=BANANA, lift=0.006):
    """the skull and crossed bananas, about s across. Every layer is its own plane, 3.5 mm above the last, so it can
    lie on a level face too (the z-fight gate counts level faces under 2 mm apart as one plane)."""
    for k, rz in enumerate((40, -40)):
        g.decal(_crescent(1.1 * s), M @ T(0, -0.02 * s, 0, 0, 0, rz) @ T(0, 0.075 * s, 0), banana_col, lift=lift + 0.0035 * k)
    r = 0.25 * s
    skull = [(cos(radians(a)) * r, sin(radians(a)) * r + 0.1 * s) for a in range(-35, 216, 25)]
    skull += [(-0.15 * s, -0.08 * s), (-0.13 * s, -0.23 * s), (0.13 * s, -0.23 * s), (0.15 * s, -0.08 * s)]
    g.paint_poly(skull, M, bone, lift=lift + 0.007)
    for sx in (-1, 1):
        g.paint_poly(circle(0.068 * s, 8, cx=sx * 0.105 * s, cy=0.1 * s), M, dark, lift=lift + 0.0105)
        g.paint_poly([(sx * 0.04 * s - 0.016 * s, -0.215 * s), (sx * 0.04 * s + 0.016 * s, -0.215 * s), (sx * 0.04 * s + 0.016 * s, -0.115 * s), (sx * 0.04 * s - 0.016 * s, -0.115 * s)], M, dark, lift=lift + 0.0105)
    g.paint_poly([(0, 0.0), (-0.035 * s, -0.065 * s), (0.035 * s, -0.065 * s)], M, dark, lift=lift + 0.0105)


def _arch(g, x0, x1, z, ry, rz, col, n=8, y=0.0, **kw):
    """a barrel vault along x from x0 to x1 (a closed solid): half-ellipse section ry deep, rz high, standing on z"""
    rings = [[(x, y + ry * cos(pi * k / n), z + rz * sin(pi * k / n)) for k in range(n + 1)] for x in (x0, x1)]
    kw.setdefault("smooth", 50)
    kw.setdefault("jit", 0.02)
    g.loft(rings, col=col, **kw)


# ---------------------------------------------------------------- treasure chest
def cont_treasure(name, seed, w=1.36, d=0.86, hb=0.5):
    a = Asset(name, G, footprint=0.8, blocksMove=True, blocksShot=True, seed=seed)
    g, r = a.mesh(), a.rng
    z0, t = 0.07, 0.07
    zt = z0 + hb
    for sx in (-1, 1):                                    # contact base: four turned feet
        for sy in (-1, 1):
            g.cyl(0.095, 0.09, (sx * (w / 2 - 0.15), sy * (d / 2 - 0.14), 0), col=WOOD_D[1], n=6, b=0.02)
    g.box(w - 0.1, d - 0.1, hb - 0.2, (0, 0, z0 + 0.03), col=INSIDE, b=0.0, jit=0)
    zc = zt - 0.19                                        # the hoard: a heap of coins, a hand of bananas, two gems
    g.lathe([(0.56, 0.0), (0.5, 0.07), (0.3, 0.14), (0.0, 0.17)], (0, 0, zc), col=GOLD, n=10, s=(1, 0.6, 1), smooth=40, jit=0.04, grad=(0.82, 1.1))
    for x, y, rx_, rz_, dz in ((-0.34, -0.1, 14, 20, 0.08), (0.3, 0.12, -18, 70, 0.1), (0.1, -0.16, 22, 130, 0.12), (-0.12, 0.14, -10, 10, 0.14)):
        g.cyl(0.075, 0.022, (x, y, zc + dz), (rx_, 0, rz_), col=GOLD_L, n=6, b=0.0, jit=0.03)
    hand(g, (-0.05, 0.0, zc + 0.19), (0, 0, 24), 0.62, 3)
    g.ball(0.07, (0.3, -0.04, zc + 0.16), col=RED, n=5, m=3, jit=0.02, smooth=20)
    g.ball(0.055, (-0.4, 0.1, zc + 0.11), col="#3f9a94", n=5, m=3, jit=0.02, smooth=20)
    nb, bh = 3, hb / 3                                    # the body: three planks a side, front and back; one board on each end
    for k in range(nb):
        for sy in (-1, 1):
            g.box(w, t, bh - 0.008, (0, sy * (d / 2 - t / 2), z0 + k * bh), col=pick(r, WOOD), b=0.02, jit=0.06, grad=(0.9, 1.04))
    for sx in (-1, 1):
        g.box(t, d - 2 * t + 0.02, hb - 0.008, (sx * (w / 2 - t / 2), 0, z0), col=pick(r, WOOD), b=0.02, jit=0.05, grad=(0.86, 1.04))
    g.box(w + 0.06, d + 0.06, 0.11, (0, 0, z0 - 0.025), col=WOOD_D[0], b=0.03)                # plinth
    XB = w * 0.31                                         # two iron bands over body and lid
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.box(0.12, 0.026, hb - 0.1, (sx * XB, sy * (d / 2 + 0.008), z0 + 0.085), col=IRON, b=0.0, jit=0.02)
    g.box(0.24, 0.04, 0.25, (0, -d / 2 - 0.016, zt - 0.3), col=BRASS, b=0.014, hl=1.2)           # lock plate
    m = FRONT(0, -d / 2 - 0.037, zt - 0.175)
    g.paint_poly(circle(0.036, 8, cy=0.02), m, CHAR, lift=0.004)
    g.paint_poly([(-0.016, -0.065), (0.016, -0.065), (0.016, -0.01), (-0.016, -0.01)], m, CHAR, lift=0.0075)
    for sx in (-1, 1):                                    # ring handles on the ends
        x = sx * (w / 2 + 0.02)
        g.box(0.05, 0.13, 0.07, (x, 0, zt - 0.2), col=IRON, b=0.0)
        g.tube([(x + sx * 0.03, cos(radians(k * 45)) * 0.11, zt - 0.27 + sin(radians(k * 45)) * 0.11) for k in range(8)], 0.022, IRON, n=4, closed=True, jit=0.02)
    _hinges(g, (-XB, XB), d / 2 + 0.03, zt + 0.01, r=0.04, L=0.16, col=IRON)
    # the lid: a rim, a barrel of eight planks, the bands carried over it, a hasp, the plate with the mark
    lid = a.part("lid", (0, d / 2, zt))
    lid.box(w + 0.05, d + 0.05, 0.075, (0, 0, zt - 0.01), col=WOOD_D[1], b=0.025, jit=0.03)
    ry, rz, zv = d / 2 + 0.005, 0.3, zt + 0.045
    planks = [pick(r, WOOD) for _ in range(8)]
    _arch(lid, -w / 2 - 0.004, w / 2 + 0.004, zv, ry, rz, lambda c, tg: WOOD_D[2] if tg == 2 else planks[min(7, int((atan2(c.z - zv, c.y) / pi) * 8))], grad=(0.92, 1.05))
    for sx in (-1, 1):
        _arch(lid, sx * XB - 0.06, sx * XB + 0.06, zv - 0.03, ry + 0.016, rz + 0.016, IRON, jit=0.02)
        for k in (1, 3, 5, 7):                            # studs on the bands
            an = pi * k / 8
            p = Vector((sx * XB, (ry + 0.016) * cos(an), zv - 0.03 + (rz + 0.016) * sin(an)))
            rivets(lid, [p], 0.03, TIN_L, (0, cos(an), sin(an)))
    lid.box(0.13, 0.045, 0.2, (0, -d / 2 - 0.034, zt - 0.09), col=BRASS, b=0.014, hl=1.2)        # hasp, over the lock plate
    lid.box(0.6, 0.5, 0.05, (0, 0, zv + rz - 0.034), col=IRON, b=0.016, jit=0.02)              # the plate on the crown
    icon_skull(lid, TOP(0, 0.01, zv + rz + 0.016), 0.4)
    a.point("mark", (0, 0, zv + rz + 0.75))
    return a


# ---------------------------------------------------------------- longboat
BOAT_PITCH, BOAT_HEEL = 4.5, 5.0            # degrees: bow up the beach, heeled to starboard
#          y     half-beam  keel z  sheer z
STATIONS = [(-0.95, 0.03, 0.80, 1.20), (-0.62, 0.48, 0.38, 1.10), (-0.2, 0.88, 0.09, 1.01), (0.55, 1.14, 0.0, 0.93), (1.75, 1.27, 0.0, 0.87),
            (3.05, 1.3, 0.0, 0.85), (4.35, 1.22, 0.01, 0.87), (5.4, 1.04, 0.05, 0.93), (6.05, 0.85, 0.15, 0.99)]
YS = STATIONS[-1][0]                        # the transom
NK = 4                                      # strakes a side


def _station(y, b, kz, sz, u):
    """a point on the hull's section at a station: u = -1 port gunwale, 0 keel, 1 starboard gunwale"""
    ph = abs(u) * pi / 2
    return Vector(((1 if u >= 0 else -1) * b * sin(ph) ** 0.72, y, kz + (sz - kz) * (1 - cos(ph)) ** 1.12))


def _hull_prim(thick=0.07):
    """the open hull as one thick shell. Tags: 10 + strake (outside, keel outward), 3 inside, 4 the cut edges"""
    cols = 2 * NK + 1
    P = [[_station(y, b, kz, sz, (k - NK) / NK) for k in range(cols)] for y, b, kz, sz in STATIONS]
    R = len(P)
    N = [[None] * cols for _ in range(R)]
    for i in range(R):
        for k in range(cols):
            n = (P[min(i + 1, R - 1)][k] - P[max(i - 1, 0)][k]).cross(P[i][min(k + 1, cols - 1)] - P[i][max(k - 1, 0)])
            N[i][k] = n.normalized() if n.length > 1e-9 else Vector((0, 0, -1))
    V, F, Gt = [], [], []
    out = [[0] * cols for _ in range(R)]; inn = [[0] * cols for _ in range(R)]
    for i in range(R):
        for k in range(cols):
            out[i][k] = len(V); V.append(tuple(P[i][k] + N[i][k] * thick * 0.5))
            inn[i][k] = len(V); V.append(tuple(P[i][k] - N[i][k] * thick * 0.5))
    for i in range(R - 1):
        for k in range(cols - 1):
            F.append([out[i][k], out[i + 1][k], out[i + 1][k + 1], out[i][k + 1]]); Gt.append(10 + abs(k - NK + (0 if k >= NK else 1)))
            F.append([inn[i][k], inn[i][k + 1], inn[i + 1][k + 1], inn[i + 1][k]]); Gt.append(3)
    for k in range(cols - 1):
        F.append([out[0][k], out[0][k + 1], inn[0][k + 1], inn[0][k]]); Gt.append(4)
        F.append([out[R - 1][k + 1], out[R - 1][k], inn[R - 1][k], inn[R - 1][k + 1]]); Gt.append(4)
    for i in range(R - 1):
        F.append([out[i + 1][0], out[i][0], inn[i][0], inn[i + 1][0]]); Gt.append(4)
        F.append([out[i][cols - 1], out[i + 1][cols - 1], inn[i + 1][cols - 1], inn[i][cols - 1]]); Gt.append(4)
    return (V, F, Gt), P


def _lerp_station(y):
    for (y0, b0, k0, s0), (y1, b1, k1, s1) in zip(STATIONS, STATIONS[1:]):
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            return b0 + (b1 - b0) * t, k0 + (k1 - k0) * t, s0 + (s1 - s0) * t
    raise ValueError(y)


def prop_longboat(name, seed):
    a = Asset(name, G, footprint=1.2, blocksMove=True, blocksShot=False, seed=seed, ground=False, ao_dist=1.6, ao_min=0.5)
    g, r = a.mesh(), a.rng
    MB = T(0, 0, 0, -BOAT_PITCH, 0, 0) @ T(0, 0, 0, 0, BOAT_HEEL, 0)       # the forefoot stays on the origin
    prim, P = _hull_prim()
    TAR = ["#5a4030", "#634734", "#523a2c", "#6b4d38"]
    hull_col = {3: WOOD[0], 4: WOOD_PALE[1]}
    for s in range(NK + 1):
        hull_col[10 + s] = RED_D if s == NK else TAR[s % 4]
    hull_col[0] = TAR[0]
    with g.at(MB):
        g.emit(prim, hull_col, None, smooth=50, jit=0.0)
        cols = 2 * NK + 1
        for k in (0, cols - 1):                           # gunwale rails
            g.tube([p + Vector((0, 0, 0.02)) for p in (row[k] for row in P)], 0.062, WOOD_PALE[0], n=5, jit=0.03)
        keel = [Vector((0, y, kz - 0.035)) for y, b, kz, sz in STATIONS]
        g.tube([Vector((0, -1.0, 1.3))] + keel + [Vector((0, YS + 0.06, 1.08))], 0.07, WOOD_D[1], n=4, jit=0.03)      # stem, keel, sternpost
        yS, bS, kS, sS = STATIONS[-1]                     # the transom
        sec = [_station(0, bS, kS, sS, (k - NK) / NK) for k in range(cols)]
        g.emit(p_prism([(p.x * 0.985, p.z + 0.004) for p in sec], 0.085), {0: TAR[1], 2: TAR[3]}, T(0, yS + 0.02, 0, 90, 0, 0), jit=0.03)
        seats = []
        for i, y in enumerate((1.9, 3.55)):              # two thwarts, two monkeys abreast on each
            b, kz, sz = _lerp_station(y)
            zs = sz - 0.34
            plank(g, (-b * 0.93, y, zs), (b * 0.93, y, zs), 0.4, 0.075, col=pick(r, WOOD_PALE), b=0.02, wob=0.0)
            g.box(0.09, 0.09, zs - 0.2, (0, y, 0.18), col=WOOD_D[0], b=0.0)                    # the post under it
            seats += [(-0.58, y, zs + 0.075), (0.58, y, zs + 0.075)]
        for x in (-0.4, 0.0, 0.4):                        # bottom boards
            plank(g, (x, 0.7, 0.2), (x, YS - 0.4, 0.2 + 0.03), 0.36, 0.05, col=pick(r, WOOD), b=0.0, wob=0.0)
        for i, x in enumerate((-0.86, -0.7, 0.7, 0.86)):                # four oars shipped along the thwarts, blades forward
            zo = 0.87 - 0.34 + 0.075 + 0.045 + (0.012 if i % 2 else 0.0)
            g.pole((x, 4.75, zo), (x, 1.1, zo + 0.05), 0.04, WOOD_PALE[2], n=5, b=0.01)
            g.box(0.19, 0.74, 0.035, (x, 0.82, zo + 0.045), (4, 0, 0), col=WOOD_PALE[0] if i % 2 else RED, b=0.012, taper=(1.0, 1.0))
        for sx in (-1, 1):                                # thole pins
            for y in (1.3, 2.95):
                b, kz, sz = _lerp_station(y)
                for dy in (-0.07, 0.07):
                    g.box(0.05, 0.05, 0.17, (sx * (b - 0.015), y + dy, sz + 0.03), col=WOOD_D[2], b=0.0)
        g.emit(p_prism([(-0.86, 0.0), (0.86, 0.0), (0.47, -0.42), (0.0, -0.74), (-0.47, -0.42)], 0.05, 0.012), {0: WOOD_PALE[1], 1: WOOD_PALE[2], 2: WOOD_PALE[1]},
               T(0, -0.2, 0.93, -14, 0, 0), jit=0.03)                                           # the bow sheets: a step ashore
        g.tube([(0.0, -0.9 + 0.11 * cos(radians(k * 60)), 1.06 + 0.11 * sin(radians(k * 60))) for k in range(6)], 0.026, IRON, n=4, closed=True)      # the painter's ring
        zf = 1.03                                         # the pennant's staff, in the starboard quarter
        yf = YS - 0.1
        g.pole((0.46, yf, zf - 0.2), (0.46, yf + 0.06, zf + 1.7), 0.035, WOOD_PALE[0], n=5, b=0.01)
        g.ball(0.055, (0.46, yf + 0.06, zf + 1.72), col=GOLD, n=5, m=3, jit=0.02)
    fl = a.part("flag", tuple(MB @ Vector((0.46, yf + 0.06, zf + 1.6))))
    with fl.at(MB):
        fl.emit(p_prism([(0.0, 0.0), (1.25, -0.24), (0.0, -0.74)], 0.03), FLAG, T(0.475, yf + 0.075, zf + 1.62, 90, 0, 90), jit=0.02)
        for M_, sgn in ((RIGHT(0.4755, yf + 0.43, zf + 1.28), 1), (LEFT(0.4445, yf + 0.43, zf + 1.28), -1)):
            icon_skull(fl, M_ @ T(sgn * 0.02, 0, 0), 0.4, lift=0.004)
    # the grapnel, run out up the beach on the painter
    ring = MB @ Vector((0, -1.01, 1.06))
    rope(g, [ring, (0.25, -1.75, 0.06), (0.6, -2.5, 0.05), (0.42, -3.05, 0.09)], 0.035, seg=4, sag=0.0)
    with g.at(T(0.42, -3.05, 0.07, 0, 78, 115)):
        g.pole((0, 0, 0), (0, 0, 0.62), 0.04, IRON, n=5, b=0.01)
        for k in range(3):
            an = radians(k * 120)
            g.tube([(0, 0, 0.6), (cos(an) * 0.2, sin(an) * 0.2, 0.62), (cos(an) * 0.3, sin(an) * 0.3, 0.44)], 0.032, IRON, n=4)
    for i, (x, y, z) in enumerate(seats):
        a.point("seat%d" % i, tuple(MB @ Vector((x, y, z))))
    a.point("chest", tuple(MB @ Vector((0, 4.85, 0.26))))                                 # the stern sheets: where cont_treasure rides
    a.point("land", (0.0, -1.9, 0.0))                                                      # where the party steps ashore
    a.point("stern", tuple(MB @ Vector((0, YS, 0.6))))
    a.meta["pitch"], a.meta["heel"], a.meta["length"], a.meta["beam"], a.meta["draft"] = BOAT_PITCH, BOAT_HEEL, round(YS + 1.0, 2), 2.72, round(-(MB @ Vector((0, YS, 0.12))).z, 2)
    return a


# ---------------------------------------------------------------- R-1
def npc_robot_r1(name, seed):
    a = Asset(name, G, footprint=0.95, blocksMove=True, blocksShot=True, seed=seed, ao_dist=1.0)
    g, r = a.mesh(), a.rng
    a.meta["eyeOn"] = EYE_ON
    W, D, H, t = 0.92, 0.62, 0.86, 0.07
    MT = T(0, 0.1, 0.2, -35, 0, 0)                        # the torso, reclined: its top is back against the crate lid
    # --- the crate lid it was propped against, and the pallet board it sits on
    for i, x in enumerate((-0.47, 0.0, 0.47)):
        g.box(0.44, 0.075, 1.27 - 0.05 * (i == 2), (x, 0.93, 0.03), (-4, 0, 0), col=pick(r, WOOD_PALE), b=0.0, jit=0.06, grad=(0.86, 1.04))
    for z in (0.3, 1.02):                                 # battens, let 1 cm into the boards
        g.box(1.44, 0.05, 0.13, (0, 0.93 - 0.0375 - 0.015 + 0.07 * (z - 0.03), z), (-4, 0, 0), col=WOOD_D[0], b=0.0, jit=0.04)
    g.box(1.5, 1.82, 0.07, (0, 0.12, 0.0), col=pick(r, WOOD_GREY), b=0.016, jit=0.04)
    ZF = 0.07                                             # the floor it sits on
    # --- pelvis, legs
    g.box(0.8, 0.52, 0.3, (0, 0.06, ZF - 0.005), col=TIN_D, b=0.06, jit=0.03)
    for sx in (-1, 1):
        hip, knee, ank = Vector((sx * 0.27, -0.14, ZF + 0.17)), Vector((sx * 0.42, -0.66, ZF + 0.15)), Vector((sx * 0.5, -1.12, ZF + 0.14))
        g.pole(hip, knee, 0.135, NAVY, n=6, b=0.03, jit=0.03)
        g.ball(0.15, tuple(knee), col=TIN, n=6, m=3, jit=0.03)
        g.pole(knee, ank, 0.115, TIN_L, n=6, b=0.02, jit=0.03)
        with g.at(along(ank + Vector((0, 0.06, -0.03)), ank + Vector((sx * 0.25, 0.02, 1.0)))):      # boots: toes up and fallen outward
            g.box(0.3, 0.26, 0.44, (0, 0, -0.1), col=NAVY_D, b=0.06, jit=0.03)
            g.box(0.31, 0.27, 0.1, (0, 0, 0.27), col=BANANA, b=0.03, jit=0.02)
    # --- the torso: a tin box open at the chest, the works inside
    with g.at(MT):
        g.box(W, t, H, (0, D / 2 - t / 2, 0), col=NAVY, b=0.03, jit=0.02, grad=(0.86, 1.04))
        for sx in (-1, 1):
            g.box(t, D - 2 * t + 0.02, H, (sx * (W / 2 - t / 2), 0, 0), col=NAVY, b=0.03, jit=0.02, grad=(0.86, 1.04))
            g.box(0.215, t, H, (sx * (W / 2 - 0.1075), -D / 2 + t / 2, 0), col=NAVY, b=0.03, jit=0.02, grad=(0.86, 1.04))
        g.box(W - 0.39, t, 0.2, (0, -D / 2 + t / 2 + 0.003, H - 0.2), col=NAVY, b=0.0, jit=0.02)
        g.box(W - 0.39, t, 0.22, (0, -D / 2 + t / 2 + 0.003, 0.0), col=NAVY, b=0.0, jit=0.02)
        g.box(W + 0.03, D + 0.03, 0.09, (0, 0, H - 0.05), col=NAVY_L, b=0.035, jit=0.02)        # shoulder plate
        g.box(W + 0.035, D + 0.035, 0.1, (0, 0, 0.07), col=BANANA, b=0.03, jit=0.02)           # the yellow belt
        g.box(W - 0.15, D / 2 - 0.02, H - 0.2, (0, D / 4 - 0.03, 0.1), col=INSIDE, b=0.0, jit=0)
        yb = -0.045                                       # the back of the cavity: rare factory parts
        g.emit(p_prism(gear_outline(0.105, 0.15, 8), 0.05), {0: GOLD_D, 2: GOLD}, T(-0.1, yb, 0.52, 90, 0, 0), jit=0.03)
        g.emit(p_prism(gear_outline(0.07, 0.105, 6), 0.05), {0: TIN_D, 2: TIN_L}, T(0.085, yb, 0.4, 90, 0, 20), jit=0.03)
        g.cyl(0.03, 0.09, (-0.1, yb - 0.03, 0.52), (90, 0, 0), col=TIN_D, n=6, b=0.0)
        g.lathe([(0.05, 0.0), (0.075, 0.02), (0.05, 0.04), (0.075, 0.06), (0.05, 0.08), (0.075, 0.1), (0.05, 0.12), (0.075, 0.14), (0.05, 0.16)], (0.12, yb - 0.09, 0.56), (0, 0, 0), col=TIN_L, n=6, cap0=True, cap1=True, jit=0.03)   # a spring
        g.cyl(0.062, 0.2, (-0.14, yb - 0.1, 0.27), (0, 90, 0), col=RED, n=6, b=0.012, jit=0.03)                    # a power cell
        g.cyl(0.03, 0.03, (0.06, yb - 0.1, 0.27), (0, 90, 0), col=BRASS, n=6, b=0.0)
        g.tube([(0.09, yb - 0.1, 0.27), (0.17, yb - 0.12, 0.3), (0.16, yb - 0.1, 0.4)], 0.016, BANANA, n=4)
    hinge = MT @ Vector((0, -D / 2 - 0.012, H - 0.185))
    pn = a.part("panel", tuple(hinge))
    with pn.at(MT):
        pn.box(0.58, 0.04, 0.5, (0, -D / 2 - 0.016, H - 0.685), col=NAVY_L, b=0.014, jit=0.02)
        pn.box(0.2, 0.03, 0.06, (0, -D / 2 - 0.045, H - 0.675), col=BANANA, b=0.01)            # the pull
        m = FRONT(0, -D / 2 - 0.037, H - 0.42)
        pn.paint_text("R-1", 0.17, m @ T(0, 0.045, 0), BANANA, w=0.036)
        for k in range(5):                                # hazard chevrons under the number
            x = -0.2 + k * 0.1
            pn.paint_poly([(x - 0.04, -0.17), (x + 0.012, -0.17), (x + 0.05, -0.1), (x - 0.002, -0.1)], m, BANANA, lift=0.004)
    with g.at(MT):                                        # the tape printer's slot, on the chest beside the hatch (story plant: ASSET LOCATED)
        g.box(0.085, 0.03, 0.03, (0.335, -D / 2 - 0.012, 0.49), col=GOLD_D, b=0.0, jit=0.02)
        g.box(0.06, 0.012, 0.008, (0.335, -D / 2 - 0.03, 0.501), col=CHAR, b=0.0, jit=0)
    a.point("tape_slot", tuple(MT @ Vector((0.335, -D / 2 - 0.036, 0.505))))
    with g.at(MT):
        for x in (-0.19, 0.19):                           # hinge knuckles
            g.cyl(0.03, 0.12, (x - 0.06, -D / 2 - 0.012, H - 0.185), (0, 90, 0), col=TIN_D, n=6, b=0.0)
    # --- neck, head (fallen forward and to its right)
    MH = MT @ T(0, -0.03, H + 0.07, 36, 13, 0)
    with g.at(MT):
        g.lathe([(0.15, 0.0), (0.19, 0.03), (0.15, 0.06), (0.19, 0.09), (0.15, 0.12)], (0, -0.02, H + 0.015), col=TIN_D, n=8, cap0=False, cap1=False, jit=0.02)
    eye = a.part("eye", tuple(MH @ Vector((0, -0.4, 0.3))))
    eye.matname = "r1_eye"
    with g.at(MH):
        g.lathe([(0.3, 0.0), (0.39, 0.04), (0.4, 0.3), (0.36, 0.42)], col=TIN_L, n=10, cap1=False, smooth=70, jit=0.02, grad=(0.9, 1.04))     # the tin head
        g.lathe([(0.4, 0.36), (0.415, 0.38), (0.415, 0.45), (0.37, 0.53), (0.24, 0.61), (0.0, 0.64)], col=NAVY, n=10, cap0=True, smooth=70, jit=0.02)   # the guard's cap
        g.lathe([(0.418, 0.385), (0.428, 0.4), (0.428, 0.44), (0.418, 0.455)], col=BANANA, n=10, cap0=False, cap1=False, jit=0.02)
        g.box(0.4, 0.2, 0.2, (0, -0.33, 0.02), col=TIN, b=0.07, jit=0.02)                        # the muzzle
        for z in (0.075, 0.115, 0.155):
            g.box(0.2, 0.02, 0.022, (0, -0.432, z), col=CHAR, b=0.0, jit=0)
        g.ball(0.035, (0, -0.435, 0.2), col=CHAR, n=5, m=3, jit=0)                               # nose bolt
        for sx in (-1, 1):
            c = Vector((sx * 0.155, -0.37, 0.3))
            g.emit(p_lathe([(0.085, 0.0), (0.125, 0.0), (0.125, 0.06), (0.085, 0.075)], 8, cap0=False, cap1=False), TIN_D, along(c, c + Vector((0, -1, 0))), jit=0.02)
            g.cyl(0.19, 0.08, (sx * 0.38, 0.02, 0.16), (0, sx * 90, 0), col=TIN, n=8, b=0.02, jit=0.02)       # round ears
            g.cyl(0.12, 0.03, (sx * 0.455, 0.02, 0.16), (0, sx * 90, 0), col=NAVY, n=8, b=0.0, jit=0.02)
        g.tube([(0.12, 0.05, 0.6), (0.14, 0.06, 0.82), (0.26, 0.1, 0.96)], 0.018, TIN_D, n=4)    # bent aerial
        g.ball(0.045, (0.26, 0.1, 0.96), col=RED, n=5, m=3, jit=0.02)
    with eye.at(MH):
        for sx in (-1, 1):
            c = Vector((sx * 0.155, -0.37, 0.3))
            eye.emit(p_lathe([(0.0, 0.035), (0.09, 0.035), (0.075, 0.062), (0.0, 0.07)], 8, cap0=False, cap1=False), EYE_OFF, along(c, c + Vector((0, -1, 0))), jit=0.0, smooth=70)
    # --- arms: limp, the hands on the pallet
    for sx in (-1, 1):
        sh = MT @ Vector((sx * (W / 2 + 0.07), 0.0, H - 0.17))
        el = Vector((sx * 0.82, sh.y - 0.2, 0.42))
        hd = Vector((sx * 0.78, -0.3, ZF + 0.1))
        g.ball(0.16, tuple(sh), col=BANANA, n=6, m=3, jit=0.02)
        g.pole(sh, el, 0.095, TIN_L, n=6, b=0.02, jit=0.03)
        g.ball(0.115, tuple(el), col=TIN, n=6, m=3, jit=0.03)
        g.pole(el, hd + Vector((0, 0.07, 0.03)), 0.125, NAVY, n=6, r2=0.14, b=0.03, jit=0.03)
        g.ball(0.155, tuple(hd), col=TIN_L, n=6, m=3, s=(1, 1, 0.66), jit=0.03)
        g.ball(0.07, (hd.x - sx * 0.1, hd.y - 0.1, hd.z - 0.02), col=TIN, n=5, m=3, jit=0.02)   # thumb
    # --- the tail: a power cord with the plug pulled
    cord = [(-0.25, 0.3, ZF + 0.12), (-0.62, 0.42, ZF + 0.05), (-1.0, 0.25, ZF + 0.045), (-1.12, -0.15, ZF + 0.045), (-0.98, -0.5, ZF + 0.045), (-1.1, -0.82, ZF + 0.05)]
    rope(g, cord, 0.045, col=CHAR, n=4, seg=2, sag=0.0)
    with g.at(T(-1.1, -0.82, ZF + 0.012, 0, 0, 200)):
        g.box(0.15, 0.2, 0.09, (0, 0.03, 0), col=BANANA, b=0.02, jit=0.02)
        for x in (-0.04, 0.04):
            g.box(0.022, 0.12, 0.03, (x, 0.18, 0.03), col=BRASS, b=0.0)
    a.point("mark", (0, 0.2, 2.25))
    return a


# ---------------------------------------------------------------- crash site
def prop_saucer(name, seed, R=3.0):
    a = Asset(name, G, footprint=3.0, blocksMove=True, blocksShot=True, tall=True, seed=seed, ao_dist=2.4, glow=2.4)
    g, r = a.mesh(), a.rng
    MS = T(0, 0.15, 0.25, 24, 6, 0)                        # nose (at -y) dug in, the tail up
    with g.at(MS):
        prof = [(0.0, -0.62), (1.0, -0.56), (2.0, -0.34), (2.78, -0.08), (R, 0.0), (2.9, 0.1), (2.74, 0.13), (2.2, 0.31), (2.05, 0.33), (1.3, 0.46), (1.12, 0.5), (0.0, 0.5)]
        tags = [5, 5, 5, 6, 6, 7, 8, 7, 0, 6, 0]
        g.lathe(prof, col={0: HULL, 5: HULL_D, 6: TIN, 7: HULL_L, 8: ALIEN_RED}, n=20, tags=tags, smooth=50, jit=0.0)
        g.ball(1.0, (0, 0, 0.47), col=ALIEN_GLASS, n=12, m=4, z0=0.0, z1=1.0, s=(1, 1, 0.82), jit=0.02, smooth=70, grad=(0.9, 1.12))    # the canopy
        g.lathe([(1.02, 0.47), (1.1, 0.5), (1.1, 0.57), (1.0, 0.6)], col=TIN_L, n=12, cap0=False, cap1=False, jit=0.02)
        g.tube([(0, 0, 1.25), (0.0, 0.03, 1.6), (0.14, 0.12, 1.86)], 0.03, TIN_D, n=4)             # bent aerial
        for k in range(10):                               # portlights round the deck
            an = radians(k * 36 + 18)
            p = Vector((cos(an) * 1.68, sin(an) * 1.68, 0.4))
            n_ = Vector((cos(an) * 0.2, sin(an) * 0.2, 1)).normalized()
            if k in (1, 2, 8):
                continue
            g.emit(p_cyl(0.13, 0.06, 6, b=0.0), "#e0a53a" if k % 3 else "#8a6a3a", along(p - n_ * 0.03, p + n_), jit=0.03)
        for an_, ln in ((70, 1.25), (118, 1.1)):          # two landing legs out on the raised side
            an = radians(an_)
            p0 = Vector((cos(an) * 1.9, sin(an) * 1.9, -0.3))
            p1 = p0 + Vector((cos(an) * 0.45, sin(an) * 0.45, -ln))
            g.pole(p0, p1, 0.07, TIN_D, n=5, b=0.01)
            g.ball(0.2, tuple(p1), col=TIN, n=6, m=3, s=(1, 1, 0.5), jit=0.02)
        g.emit(p_prism([(-0.5, -0.4), (0.5, -0.4), (0.42, 0.42), (-0.42, 0.42)], 0.05), CHAR, T(0.0, 2.35, 0.2, 14, 0, 0), jit=0.0)          # a blown hatch: a dark opening on the tail deck
    lights = a.part("lights", tuple(MS @ Vector((0, 0, 0.4))), mat="emissive")
    lights.matname = "saucer_glow"
    with lights.at(MS):
        for k in (1, 2, 8):
            an = radians(k * 36 + 18)
            p = Vector((cos(an) * 1.68, sin(an) * 1.68, 0.4))
            n_ = Vector((cos(an) * 0.2, sin(an) * 0.2, 1)).normalized()
            lights.emit(p_cyl(0.13, 0.06, 6, b=0.0), POD_GLOW, along(p - n_ * 0.03, p + n_), jit=0.0)
    # the hatch cover, thrown clear; hull plates torn off on the way in
    g.emit(p_prism([(-0.5, -0.4), (0.5, -0.4), (0.42, 0.42), (-0.42, 0.42)], 0.06, 0.015), {0: HULL, 1: HULL_L, 2: HULL}, T(3.3, 2.2, 0.03, 9, -6, 40), jit=0.02)
    g.emit(p_prism([(-0.4, -0.2), (0.45, -0.3), (0.3, 0.3), (-0.3, 0.22)], 0.05, 0.012), {0: HULL_D, 1: HULL, 2: HULL_D}, T(-3.0, 2.6, 0.18, 52, 10, -30), jit=0.02)
    # scorched earth: a burnt halo on the ground, a berm of thrown-up soil where the nose went in, the furrow it came down
    ring = [(cos(radians(k * 30)) * (4.25 + 0.32 * sin(k * 2.3)), 0.2 + sin(radians(k * 30)) * (3.95 + 0.3 * cos(k * 1.7))) for k in range(12)]
    g.paint_poly(ring, TOP(0, 0, 0), SCORCH, lift=0.006)
    g.paint_poly([(x * 0.84, y * 0.84 - 0.1) for x, y in ring], TOP(0, 0, 0), SCORCH_D, lift=0.0095)
    for k, (an_, rr, sx_, sy_, h) in enumerate(((-150, 2.75, 1.25, 0.7, 0.5), (-118, 2.95, 1.35, 0.8, 0.62), (-88, 3.05, 1.45, 0.85, 0.7), (-58, 2.95, 1.3, 0.8, 0.6), (-28, 2.75, 1.2, 0.68, 0.48))):
        an = radians(an_)
        g.ball(1.0, (cos(an) * rr, 0.15 + sin(an) * rr, -0.03 - 0.004 * k), (0, 0, an_ + 90), col=pick(r, [SCORCH, "#55463a", SCORCH_D]), n=8, m=3, s=(sx_, sy_, h), z0=0.0, z1=1.0, jit=0.03, hl=1.0, grad=(0.9, 1.06))
    for sx in (-1, 1):
        g.ball(1.0, (sx * 1.15, 4.3, -0.03 - 0.004 * (6 + sx)), (0, 0, sx * 8), col=SCORCH, n=8, m=3, s=(0.42, 1.5, 0.3), z0=0.0, z1=1.0, jit=0.03, hl=1.0, grad=(0.9, 1.06))
    g.paint_poly([(-0.75, 3.3), (0.75, 3.3), (0.6, 5.6), (-0.6, 5.6)], TOP(0, 0, 0), CHAR, lift=0.013)
    a.point("pod", (3.9, -2.6, 0.0))                       # where cont_alien_pod landed, clear of the halo
    a.point("smoke", tuple(MS @ Vector((0.0, 2.35, 0.5))))
    a.point("light", tuple(MS @ Vector((0.0, 0.0, 1.6))))
    return a


def cont_alien_pod(name, seed):
    a = Asset(name, G, footprint=0.6, blocksMove=True, blocksShot=True, seed=seed, glow=2.6)
    g, r = a.mesh(), a.rng
    ZR = 0.6                                              # the rim of the lower shell
    g.lathe([(0.24, 0.0), (0.31, 0.03), (0.31, 0.12), (0.26, 0.15)], col=TIN_D, n=12, jit=0.02)       # the foot
    prof = [(0.26, 0.13), (0.4, 0.24), (0.5, 0.42), (0.52, ZR - 0.02), (0.5, ZR), (0.43, ZR), (0.41, 0.45), (0.0, 0.43)]
    g.lathe(prof, col={0: HULL, 5: HULL_D, 6: TIN, 7: INSIDE}, n=12, tags=[5, 0, 0, 6, 6, 7, 7], cap0=False, smooth=60, jit=0.0)
    for k in range(3):                                    # three fins it stands on
        fin = [(0.3, 0.0), (0.74, 0.0), (0.7, 0.1), (0.5, 0.5), (0.36, 0.56), (0.3, 0.4)]
        g.emit(p_prism(fin, 0.07, 0.014), {0: ALIEN_RED, 1: "#e8604e", 2: ALIEN_RED}, T(0, 0, 0, 0, 0, 90 + k * 120) @ T(0, 0.035, 0, 90, 0, 0), jit=0.02)
    glow = a.part("glow", (0, 0, ZR - 0.08), mat="emissive")
    glow.matname = "pod_glow"
    glow.lathe([(0.5, ZR - 0.2), (0.56, ZR - 0.18), (0.56, ZR - 0.06), (0.5, ZR - 0.04)], col=POD_GLOW, n=12, cap0=False, cap1=False, jit=0.0)       # the seam
    glow.cyl(0.33, 0.03, (0, 0, 0.425), col=POD_GLOW, n=12, b=0.0, jit=0.0)                       # the light in the cradle
    # the ray-gun in its cradle (a stand-in shape: the gun itself is guns/zapper.glb)
    with g.at(T(0, 0, 0.47, 0, 0, 28)):
        g.box(0.5, 0.2, 0.05, (0, 0, 0), col=TIN_D, b=0.012)
        g.cyl(0.055, 0.34, (-0.1, 0, 0.105), (0, 90, 0), col=ALIEN_RED, n=6, b=0.012)
        g.cyl(0.075, 0.05, (0.2, 0, 0.105), (0, 90, 0), col=HULL_L, n=6, b=0.0)
        g.box(0.09, 0.07, 0.12, (-0.13, 0, 0.0), (0, 14, 0), col=HULL, b=0.012)
    yh = 0.52                                             # hinge at the back of the rim
    _hinges(g, (-0.13, 0.13), yh + 0.02, ZR + 0.012, r=0.036, L=0.13, col=TIN_D)
    lid = a.part("lid", (0, yh, ZR + 0.005))
    lid.lathe([(0.545, ZR + 0.006), (0.545, ZR + 0.05), (0.5, ZR + 0.075), (0.49, ZR + 0.2), (0.42, ZR + 0.36), (0.28, ZR + 0.47), (0.1, ZR + 0.525), (0.0, ZR + 0.53)],
              col={0: HULL, 6: TIN, 8: ALIEN_RED}, n=12, tags=[6, 6, 8, 0, 0, 0, 0], cap0=True, smooth=60, jit=0.0)
    pw, nw = Vector((0, -0.468, ZR + 0.25)), Vector((0, -0.9, 0.42)).normalized()                 # the porthole
    lid.emit(p_lathe([(0.15, 0.0), (0.2, 0.0), (0.2, 0.05), (0.15, 0.065)], 10, cap0=False, cap1=False), TIN_L, along(pw - nw * 0.03, pw + nw), jit=0.02)
    lid.pole((0, 0, ZR + 0.5), (0, 0, ZR + 0.66), 0.025, TIN_D, n=5, b=0.0)                      # a knob to lift it by
    lid.ball(0.06, (0, 0, ZR + 0.68), col=ALIEN_RED, n=6, m=3, jit=0.02)
    for sx in (-1, 1):                                    # two clamps hold it shut
        lid.box(0.1, 0.05, 0.16, (sx * 0.3, -0.455, ZR - 0.05), (0, 0, sx * -33), col=ALIEN_RED, b=0.014)
    lg = a.part("lid", (0, yh, ZR + 0.005), mat="emissive")
    lg.matname = "pod_glow"
    lg.emit(p_lathe([(0.0, 0.02), (0.155, 0.02), (0.13, 0.05), (0.0, 0.06)], 10, cap0=False, cap1=False), POD_GLOW, along(pw - nw * 0.03, pw + nw), jit=0.0, smooth=70)
    a.point("mark", (0, 0, ZR + 0.53 + 0.8))
    a.point("voucher_slot", (-0.05, -0.24, 0.456))        # on the lit floor of the cradle, in front of the ray-gun: where prop_voucher lies
    return a


# ---------------------------------------------------------------- story plants that ride on these (research/story/PLANT_MODELS.md rows 8, 9)
R1_LEAN = 35.0                               # npc_robot_r1's recline: the tape lies down its chest


def tape_strip(name, seed):
    """R-1's printout: 4 cm of receipt paper, 0.6 long, out of the slot beside its hatch, down the chest, over the belt
    and curling at the end. Origin at the slot (npc_robot_r1's `tape_slot`), unrotated: it is cut to R-1's lean.
    tape_label is the flat run on the chest, for the game's text."""
    a = Asset(name, G, footprint=0.1, seed=seed, ground=False, ao_dist=0.2, ao_min=0.7)
    g = a.mesh()
    th = radians(R1_LEAN)
    u, n = Vector((0, -sin(th), -cos(th))), Vector((0, -cos(th), sin(th)))       # down the chest, and out of it
    run = [(0.0, 0.0), (0.03, 0.012), (0.3, 0.012), (0.34, 0.036), (0.44, 0.036)]
    run += [(0.44 + 0.036 * sin(radians(q)), 0.072 - 0.036 * cos(radians(q))) for q in range(40, 320, 45)]
    g.sheet([[u * s_ + n * h + Vector((x, 0, 0)) for x in (-0.02, 0.02)] for s_, h in run], PAPER, thick=0.003, jit=0.0, smooth=70)
    c = u * 0.165 + n * 0.0165
    a.label("tape_label", Matrix.Translation(c) @ T(rx=90 - R1_LEAN), 0.036, 0.25, col=PAPER)
    return a


def voucher(name, seed):
    """the saucer's laminated voucher: a card, 0.15 x 0.10, lying flat. Origin under its centre."""
    a = Asset(name, G, footprint=0.1, seed=seed, ground=False, ao_dist=0.2, ao_min=0.7)
    g = a.mesh()
    g.box(0.15, 0.1, 0.006, (0, 0, 0), col=CREAM, b=0.0, jit=0.0)
    M = TOP(0, 0, 0.006)
    g.paint_poly([(-0.07, 0.018), (0.07, 0.018), (0.07, 0.044), (-0.07, 0.044)], M, "#3f9a94", lift=0.003)
    g.paint_poly(circle(0.016, 8, cx=-0.045, cy=-0.014), M, BANANA, lift=0.003)
    for k in range(3):
        g.paint_line([(-0.018, 0.0 - k * 0.014), (0.062 - 0.02 * (k == 2), 0.0 - k * 0.014)], 0.006, M, "#8f8676", lift=0.003)
    g.paint_line([(-0.07, -0.045), (0.07, -0.045), (0.07, 0.045), (-0.07, 0.045)], 0.004, M, "#bfe6f2", closed=True, lift=0.0066)      # the laminate's edge
    return a


def build():
    prop_longboat("prop_longboat", 71)
    cont_treasure("cont_treasure", 72)
    npc_robot_r1("npc_robot_r1", 73)
    prop_saucer("prop_saucer", 74)
    cont_alien_pod("cont_alien_pod", 75)
    tape_strip("prop_tape_strip", 76)
    voucher("prop_voucher", 77)
    rum_ship.prop_rum_ship("prop_rum_ship", 78)


REVIEW = dict(cols=3, cell=9.0, dist=44)
