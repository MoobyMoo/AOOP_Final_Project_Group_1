"""The demo's four tall landmarks (research/look/boss/ASSETS_NEEDED.md "Demo landmarks", DEMO_LEVEL_DESIGN.md section 3).
Group `landmarks`; g_landmarks.build() calls build() below.

  lighthouse     Gull Point Light, 12 u: a white tower with two red bands on a stone drum, an iron gallery, the lamp
                 room and a red cap with a banana weathervane. The door is on the landward side (+y here, three.js -z).
                 `lamp` is the glass on its own emissive node.
  beacon_tower   Signal Rock's beacon, 9 u to the flame: four splayed logs, girts and cross braces from 1.95 u up (you
                 walk under it), a deck with a rail, a fire basket on a hearth stone. `fire` is the flames (emissive, its
                 origin is the glow point in the basket), `flag` the half-furled red signal flag on the south-east leg.
  water_tower    the plantation's tank, 11 u: a stave tank 4 u across on four splayed timbers, a tin cone, the ladder up
                 the east side, the pipe down to the vat on the west. THRIFT &TRUST is stencilled on the south-west.
  sos_mast       8 u: two driftwood poles lashed end to end, a crosspiece, a striped shirt for a flag (`flag`), a bottle
                 over the tip, and S.O.S in stones at its foot (walk-over).

Each one's origin is the centre of its base, and nothing below 1.8 u leaves the collider the level was built with
(src/game/world/map/colliders.ts). The point `col` carries that collider as `circles`: a flat list of x, z, radius in
three.js axes. It is an empty, not a mesh: the kit loader draws every mesh node it is given.
The gameplay camera stands south-south-west (pitch 55, yaw -30), so the paint and the detail face -x and -y.
"""
from kit import *

G = "landmarks"
# the stand-ins' palette (src/game/world/landmarks.ts), which the level's captures were judged with
L_WHITE, L_RED, L_IRON, L_GLASS = "#efe8da", "#b8322a", "#2b2a28", "#f3e3a0"
TIMBER, TIMBER_D = ["#8b5a2b", "#96632f", "#80522a"], ["#5e3b1c", "#684220", "#553418"]
L_TIN, L_TIN_D, L_ROPE = "#8f9aa0", "#7b868c", "#c9a36a"
L_SHIRT, L_STRIPE, L_BOTTLE, L_STONE, L_FLAME = "#d8e2ea", "#4a6f9a", "#3f7a4a", "#8d877c", "#ffb347"
STENCIL = "#e9dcb8"


def _col(a, circles):
    """the collider the level uses, as the point `col`: [(x, y, r)] in this file's axes -> x, z, r in three.js"""
    a.point("col", (0, 0, 0), circles=[round(v, 3) for x, y, r in circles for v in (x, -y, r)])


def _tower(g, r, foot, top, z_top, legs, girts, levels, cross, wood, dark, leg):
    """four splayed legs with girts and braces. Returns onleg(sx, sy, z): the leg's centre line at height z.
    cross: the sides (as outward normals) that get a full X; the others get one diagonal."""
    def onleg(sx, sy, z):
        k = foot + (top - foot) * (z + 0.15) / (z_top + 0.15)
        return Vector((sx * k, sy * k, z))
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(onleg(sx, sy, -0.15), onleg(sx, sy, z_top))
    sides = (((-1, -1), (1, -1), (0, -1)), ((-1, 1), (1, 1), (0, 1)), ((-1, -1), (-1, 1), (-1, 0)), ((1, -1), (1, 1), (1, 0)))
    for z in girts:
        for p, q, n in sides:
            g.beam(onleg(*p, z), onleg(*q, z), 0.1, 0.15, pick(r, dark), b=0.0, ext=-legs, jit=0.05)
    for li, (za, zb) in enumerate(levels):
        for si, (p, q, n) in enumerate(sides):
            nv = Vector((n[0], n[1], 0))
            # the two halves of an X sit on either side of the face (10 cm apart): crossing boards never share a plane
            g.beam(onleg(*p, za) + nv * 0.05, onleg(*q, zb) + nv * 0.05, 0.06, 0.16, pick(r, wood), b=0.0, ext=-legs, jit=0.06)
            if n in cross:
                g.beam(onleg(*q, za) - nv * 0.05, onleg(*p, zb) - nv * 0.05, 0.06, 0.16, pick(r, wood), b=0.0, ext=-legs, jit=0.06)
    return onleg


def _ladder(g, p0, p1, w, step, col, out):
    """a cheap ladder (square rails and rungs, 12 triangles each) from p0 to p1; `out` is the side you climb from.
    Rails and rungs are boxes in one frame, so their faces are parallel and 1.5 cm apart: a rung turned a fraction of
    a degree against a leaning rail reads as one plane to the z-fight gate."""
    p0, p1 = Vector(p0), Vector(p1)
    z = (p1 - p0).normalized()
    x = z.cross(Vector(out)).normalized()
    y = z.cross(x)
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = p0
    L = (p1 - p0).length
    with g.at(M):
        for s in (-1, 1):
            g.box(0.07, 0.07, L, (s * w / 2, 0, 0), col=col, b=0.0, jit=0.04)
        n = int(L / step)
        for i in range(n):
            g.box(w * 1.1, 0.04, 0.04, (0, 0, L * (i + 0.6) / n), col=shade(col, 0.9), b=0.0, jit=0.04)


# ---------------------------------------------------------------- Gull Point Light
def lighthouse(name, seed):
    a = Asset(name, G, footprint=1.68, blocksMove=True, blocksShot=True, tall=True, seed=seed, ao_dist=2.6, ao_min=0.5)
    g, r = a.mesh(), a.rng
    g.LIFT_STEP = 0.0026
    N, R0, R1, Z0, ZG = 16, 1.6, 1.1, 0.3, 9.2            # the shaft: 3.2 across at the foot, 2.2 under the gallery
    rad = lambda z: R0 + (R1 - R0) * (z - Z0) / (ZG - Z0)
    g.cyl(1.65, 0.52, (0, 0, -0.14), col=L_STONE, n=N, b=0.07, jit=0.03, grad=(0.86, 1.05))         # the stone drum it stands on
    bands = [Z0, 2.8, 4.0, 6.2, 7.4, ZG + 0.05]
    g.lathe([(rad(z), z) for z in bands], col=lambda c, tg: L_RED if (2.8 < c.z < 4.0 or 6.2 < c.z < 7.4) else L_WHITE, n=N,
            jit=0.0, smooth=60, grad=(0.92, 1.03), cap0=False)
    for ang, z in ((236.25, 1.75), (213.75, 4.75), (258.75, 7.95)):         # three windows up the camera's side, each in the middle of a facet
        ra = rad(z) * cos(pi / N)
        with g.at(T(rz=ang + 90)):
            g.box(0.36, 0.14, 0.58, (0, -ra + 0.03, z), col="#26333c", b=0.0, jit=0)
            g.box(0.54, 0.2, 0.1, (0, -ra + 0.01, z - 0.08), col=L_STONE, b=0.0, jit=0.03)           # sill and lintel bite 2 cm into the pane
            g.box(0.48, 0.18, 0.1, (0, -ra + 0.02, z + 0.56), col=L_STONE, b=0.0, jit=0.03)
    with g.at(T(rz=180)):                                 # the door, landward
        g.box(1.0, 0.3, 1.95, (0, -1.42, 0.3), col=L_STONE, b=0.04, jit=0.03)
        g.box(0.66, 0.08, 1.58, (0, -1.57, 0.35), col=TIMBER_D[0], b=0.015, jit=0.04)
        for z in (0.72, 1.56):
            g.box(0.7, 0.03, 0.09, (0, -1.615, z), col=L_IRON, b=0.0, jit=0.02)
        g.ball(0.045, (0.2, -1.62, 1.12), col="#cda55c", n=5, m=3, jit=0.02)
        g.box(0.58, 0.2, 0.2, (0, -1.54, 0.2), col=shade(L_STONE, 0.9), b=0.03, jit=0.03)           # the step
    # the gallery: a corbel, an iron deck, a rail
    g.lathe([(rad(8.7) + 0.004, 8.7), (1.5, ZG + 0.02)], col=L_IRON, n=N, cap0=False, cap1=False, jit=0.02)
    g.cyl(1.6, 0.2, (0, 0, ZG), col=L_IRON, n=N, b=0.03, jit=0.02)
    ZR = ZG + 0.2
    for k in range(8):
        an = radians(22.5 + k * 45)
        g.pole((cos(an) * 1.48, sin(an) * 1.48, ZR - 0.02), (cos(an) * 1.48, sin(an) * 1.48, ZR + 0.92), 0.035, L_IRON, n=4, b=0.0, jit=0.02)
    g.tube([(cos(radians(k * 22.5)) * 1.48, sin(radians(k * 22.5)) * 1.48, ZR + 0.92) for k in range(16)], 0.045, L_IRON, n=4, closed=True, jit=0.02)
    g.tube([(cos(radians(k * 22.5)) * 1.48, sin(radians(k * 22.5)) * 1.48, ZR + 0.47) for k in range(16)], 0.028, L_IRON, n=3, closed=True, jit=0.02)
    # the lamp room: a white kerb, the glass (its own node), six iron mullions, the red cap
    g.cyl(0.96, 0.24, (0, 0, ZR - 0.01), col=L_WHITE, n=12, b=0.03, jit=0.02)
    lamp = a.part("lamp", (0, 0, ZR + 0.75), "emissive")
    lamp.cyl(0.78, 1.06, (0, 0, ZR + 0.22), col=L_GLASS, n=12, b=0.0, jit=0)
    for k in range(6):
        an = radians(k * 60)
        g.pole((cos(an) * 0.8, sin(an) * 0.8, ZR + 0.2), (cos(an) * 0.8, sin(an) * 0.8, ZR + 1.3), 0.04, L_IRON, n=4, b=0.0, jit=0.02)
    ZC = ZR + 1.27
    g.lathe([(0.0, ZC), (1.04, ZC), (1.1, ZC + 0.07), (0.52, ZC + 0.56), (0.15, ZC + 0.82), (0.0, ZC + 0.84)], col=L_RED, n=N, jit=0.02, smooth=50, grad=(0.92, 1.06))
    g.ball(0.17, (0, 0, ZC + 0.9), col=L_IRON, n=8, m=4, jit=0.02)
    g.pole((0, 0, ZC + 1.0), (0, 0, ZC + 1.2), 0.03, L_IRON, n=4, b=0.0)
    banana(g, (0, 0, ZC + 1.15), (0, 0, 28), 1.2, col=BANANA)                                       # the weathervane
    _col(a, [(0, 0, 1.68)])
    return a


# ---------------------------------------------------------------- Signal Rock's beacon
def beacon_tower(name, seed):
    a = Asset(name, G, footprint=1.5, blocksMove=True, blocksShot=True, tall=True, seed=seed, ao_dist=2.2, ao_min=0.5, glow=2.2)
    g, r = a.mesh(), a.rng
    PH, ZT = 7.3, 8.3                                     # the deck's top; the legs run on above it as the rail's corner posts
    onleg = _tower(g, r, 1.35, 0.98, ZT, 0.09, (1.95, 4.65), ((2.07, 4.53), (4.77, 7.05)), ((0, -1), (-1, 0)), TIMBER, TIMBER_D,
                   lambda p0, p1: log(g, p0, p1, 0.16, r2=0.12, n=6, col=pick(r, TIMBER_D)))
    for sy in (-1, 1):                                    # two joists, then the deck across them
        g.pole((-1.5, sy * 0.8, PH - 0.15), (1.5, sy * 0.8, PH - 0.15), 0.09, pick(r, TIMBER_D), n=6, b=0.0, cap=ENDGRAIN)
    for i in range(7):
        x = -1.29 + 0.43 * i
        plank(g, (x, -1.3, PH - 0.035), (x, 1.3, PH - 0.035), 0.4, 0.07, wob=0.012, pal=TIMBER + ["#a06c38"])
    for p, q in (((-1, 1), (1, 1)), ((-1, -1), (-1, 1)), ((1, -1), (1, 1))):                         # the rail: north, west and east
        for z, w in ((ZT - 0.14, 0.09), (PH + 0.48, 0.07)):
            g.beam(onleg(*p, z), onleg(*q, z), w, w, pick(r, TIMBER), b=0.0, ext=-0.08, jit=0.05)
    for sx in (-1, 1):                                    # the south side is open at the ladder: two stubs
        g.beam(onleg(sx, -1, ZT - 0.14), onleg(sx, -1, ZT - 0.14) + Vector((-sx * 0.5, 0, 0)), 0.09, 0.09, pick(r, TIMBER), b=0.0, jit=0.05)
    # the ladder hangs from the deck to the first girt: nothing of it is lower than 1.9 u
    _ladder(g, (0, -1.345, 1.9), (0, -1.36, PH + 0.75), 0.56, 0.45, TIMBER[1], (0, -1, 0))
    # the hearth stone, the basket on three feet, the stack
    g.box(1.0, 1.0, 0.1, (0, 0, PH - 0.01), col=L_STONE, b=0.03, jit=0.03)
    ZB = PH + 0.3
    for k in range(3):
        an = radians(90 + k * 120)
        g.pole((cos(an) * 0.32, sin(an) * 0.32, PH + 0.06), (cos(an) * 0.2, sin(an) * 0.2, ZB + 0.05), 0.035, L_IRON, n=4, b=0.0)
    g.lathe([(0.0, 0.0), (0.26, 0.0), (0.5, 0.42), (0.56, 0.47), (0.5, 0.5), (0.3, 0.16), (0.0, 0.14)], (0, 0, ZB), col=L_IRON, n=8, jit=0.02, smooth=40)
    for k in range(3):
        an = radians(20 + k * 60)
        g.pole((cos(an) * 0.4, sin(an) * 0.4, ZB + 0.3 + 0.02 * k), (-cos(an) * 0.34, -sin(an) * 0.34, ZB + 0.62 + 0.03 * k), 0.07, "#3d2b20", n=5, b=0.0, cap="#2a1f18")
    em = a.mesh("emissive")
    em.lathe([(0.37, 0.0), (0.26, 0.11), (0.0, 0.16)], (0, 0, ZB + 0.3), col=FLAME[2], n=6, jit=0, cap0=False)       # the coals
    fire = a.part("fire", (0, 0, ZB + 0.45), "emissive")
    for (x, y, s, c) in ((0, 0, 1.0, FLAME[2]), (0.15, -0.07, 0.7, FLAME[1]), (-0.11, 0.08, 0.58, FLAME[1])):
        prof = [(0.0, 0.0), (0.22 * s, 0.12 * s), (0.27 * s, 0.34 * s), (0.17 * s, 0.68 * s), (0.07 * s, 1.0 * s), (0.0, 1.22 * s)]
        fire.lathe(prof, (x, y, ZB + 0.4 + 0.013 * s), (0, 0, 47 * s), col=c, n=6, jit=0, warp=lambda v: Vector((v.x + 0.05 * sin(v.z * 5), v.y + 0.04 * cos(v.z * 4), v.z)))
    # the signal flag on a staff lashed to the south-east leg: gathered along the staff, a loose tail left to flap
    sx, sy = 1, -1
    s0, s1 = onleg(sx, sy, ZT - 0.5) + Vector((0.14, -0.02, 0)), Vector((1.14, -1.0, 9.62))
    g.pole(s0, s1, 0.04, TIMBER_D[1], n=5, b=0.0)
    lashing(g, onleg(sx, sy, ZT - 0.2) + Vector((0.07, 0, 0)), (0, 0, 1), 0.17, col=L_ROPE, turns=1, rr=0.045)
    fl = a.part("flag", tuple(s1 - Vector((0, 0, 0.2))))
    d = (s1 - s0).normalized()
    top = s1 - d * 0.08
    fl.emit(p_lathe([(0.0, 0.0), (0.085, 0.06), (0.13, 0.5), (0.1, 0.95), (0.0, 1.08)], 6), L_RED, along(top - d * 1.08, top), jit=0.03, smooth=50)
    for t in (0.3, 0.72):
        fl.emit(p_lathe([(0.118, -0.03), (0.15, 0.0), (0.118, 0.03)], 6, cap0=False, cap1=False), L_ROPE, along(top - d * 1.08 + d * t, top), jit=0.03)
    fl.sheet([[(top.x + 0.05 + 0.36 * i, top.y + 0.04 * sin(i * 1.5), top.z - 0.12 - 0.3 * k - 0.06 * i * k) for k in range(3)] for i in range(3)], shade(L_RED, 1.06), 0.03)
    g.pole(s1 - d * 0.02, onleg(sx, sy, PH + 0.5) + Vector((0.1, 0, 0)), 0.014, L_ROPE, n=3, b=0.0)      # the halyard
    _col(a, [(sx_ * 1.35, sy_ * 1.35, 0.3) for sx_ in (-1, 1) for sy_ in (-1, 1)])
    return a


# ---------------------------------------------------------------- the plantation's water tower
def water_tower(name, seed):
    a = Asset(name, G, footprint=2.3, blocksMove=True, blocksShot=True, tall=True, seed=seed, ao_dist=2.6, ao_min=0.5)
    g, r = a.mesh(), a.rng
    g.LIFT_STEP = 0.0026
    ZL, ZD, R, N = 6.3, 6.6, 2.0, 24                      # leg tops; the deck's top; the tank
    onleg = _tower(g, r, 2.0, 1.45, ZL, 0.12, (2.0, 4.2), ((2.12, 4.08), (4.32, 6.12)), ((0, -1), (-1, 0)), TIMBER, TIMBER_D,
                   lambda p0, p1: g.beam(p0, p1, 0.3, 0.3, pick(r, TIMBER_D), b=0.03, roll=45, jit=0.05, grad=(0.86, 1.04)))
    for y in (-1.45, 0.0, 1.45):                          # three bearers on the legs, the deck across them
        g.beam((-2.05, y, ZL + 0.1), (2.05, y, ZL + 0.1), 0.22, 0.24, pick(r, TIMBER_D), b=0.02, jit=0.05)
    for i in range(9):
        x = -1.82 + 0.455 * i
        plank(g, (x, -2.05, ZD - 0.05), (x, 2.05, ZD - 0.05), 0.43, 0.1, wob=0.01, pal=TIMBER, b=0.0)
    # the tank: staves, three hoops, the tin cone
    ZT0, ZT1 = ZD - 0.05, 9.45
    staves = [shade(pick(r, TIMBER), r.uniform(0.94, 1.08)) for _ in range(N)]
    g.lathe([(R, ZT0), (R, ZT1)], col=lambda c, tg: staves[int((atan2(c.y, c.x) % (2 * pi)) / (2 * pi) * N) % N], n=N, jit=0.0, smooth=30, grad=(0.88, 1.04), cap0=False, cap1=False)
    for z in (7.0, 8.07, 9.12):
        g.lathe([(R - 0.004, z - 0.075), (R + 0.035, z - 0.04), (R + 0.035, z + 0.04), (R - 0.004, z + 0.075)], col=L_IRON, n=N, cap0=False, cap1=False, jit=0.02)
    tin = [L_TIN, L_TIN_D]
    ZE = ZT1 - 0.03
    g.lathe([(R - 0.08, ZE), (R + 0.38, ZE), (R + 0.38, ZE + 0.06), (0.22, ZE + 1.32), (0.0, ZE + 1.32)],
            col=lambda c, tg: tin[int((atan2(c.y, c.x) % (2 * pi)) / (2 * pi) * N) % 2] if c.z > ZE + 0.05 else L_TIN_D, n=N, jit=0.0, smooth=25, grad=(0.94, 1.06), cap0=False)
    g.ball(0.16, (0, 0, ZE + 1.4), col=L_IRON, n=8, m=4, jit=0.02)
    # the brand, stencilled a letter to a stave where the camera looks (south-south-west), sun-faded
    paint = mix(STENCIL, TIMBER[0], 0.3)
    ap, da = R * cos(pi / N), 360.0 / N
    for line, zc in (("THRIFT", 8.36), ("&TRUST", 7.32)):
        for i, ch in enumerate(line):
            ang = (13 + i + 0.5) * da                     # facets 13..18: centred on 240 degrees
            g.paint_text(ch, 0.44, T(rz=ang + 90) @ FRONT(0, -ap, zc), paint, w=0.08)
    icon_banana(g, T(rz=(11 + 0.5) * da + 90) @ FRONT(0, -ap, 7.75), 0.42, col=mix(BANANA, TIMBER[0], 0.25))
    # the ladder up the east side to the eave, tied back to the girts
    _ladder(g, (2.12, 0, -0.05), (2.075, 0, ZT1 - 0.02), 0.46, 0.5, TIMBER[2], (1, 0, 0))
    for z in (2.0, 4.2):
        for sy in (-1, 1):
            g.beam((onleg(1, 1, z).x - 0.02, sy * 0.23, z + 0.11), (2.1, sy * 0.23, z + 0.11), 0.05, 0.05, TIMBER_D[0], b=0.0)
    # the pipe down to the vat, with its stop valve above head height
    g.tube([(-1.1, -0.6, ZD - 0.08), (-1.1, -0.6, 6.0), (-1.5, -0.6, 1.2), (-1.55, -0.6, 0.42), (-1.61, -0.6, 0.22), (-1.75, -0.6, 0.2)], 0.13, L_IRON, n=6, jit=0.02)
    g.cyl(0.2, 0.05, (-1.425, -0.83, 2.1), (90, 0, 0), col=L_RED, n=8, b=0.012, jit=0.02)
    g.pole((-1.425, -0.62, 2.1), (-1.425, -0.84, 2.1), 0.035, L_IRON, n=4, b=0.0)
    _col(a, [(sx * 2.0, sy * 2.0, 0.32) for sx in (-1, 1) for sy in (-1, 1)] + [(1.95, 0, 0.34), (-1.55, -0.6, 0.26)])
    return a


# ---------------------------------------------------------------- the SOS mast
def _walk(pts, step, closed=False):
    """points every `step` along a polyline (both ends kept on an open one)"""
    P = [Vector(p) for p in pts] + ([Vector(pts[0])] if closed else [])
    L = sum((P[i + 1] - P[i]).length for i in range(len(P) - 1))
    n = max(2, round(L / step))
    out, i, acc = [], 0, 0.0
    for k in range(n if closed else n + 1):
        d = L * k / n
        while i < len(P) - 2 and acc + (P[i + 1] - P[i]).length < d:
            acc += (P[i + 1] - P[i]).length; i += 1
        seg = (P[i + 1] - P[i]).length
        out.append(P[i].lerp(P[i + 1], min(1.0, (d - acc) / seg)))
    return out


def sos_mast(name, seed):
    a = Asset(name, G, footprint=0.3, blocksMove=True, blocksShot=False, tall=True, seed=seed, ao_dist=1.2, ao_min=0.55)
    g, r = a.mesh(), a.rng
    # two driftwood poles lashed where they overlap, a crosspiece, a bottle over the tip
    g.tube([(0.0, 0.0, -0.3), (0.05, 0.0, 2.2), (-0.03, 0.02, 4.3), (0.04, 0.0, 5.2)], [0.15, 0.135, 0.115, 0.11], TIMBER[0], n=5, jit=0.05)
    g.tube([(0.17, 0.03, 3.5), (0.12, 0.0, 5.4), (0.02, 0.0, 7.72)], [0.105, 0.09, 0.06], TIMBER_D[0], n=5, jit=0.05)
    g.emit(p_lathe([(0.165, 0.0), (0.2, 0.3), (0.165, 0.6)], 6, cap0=False, cap1=False), L_ROPE, T(0.085, 0.01, 4.0), jit=0.04)     # the lashing where they overlap
    ZX = 6.35
    g.pole((-0.95, 0.09, ZX - 0.03), (1.75, 0.09, ZX + 0.05), 0.055, TIMBER[2], n=5, b=0.0, cap=ENDGRAIN)
    lashing(g, (0.075, 0.03, ZX - 0.04), (0, 0, 1), 0.115, col=L_ROPE, turns=1, rr=0.05)
    g.lathe([(0.0, 0.0), (0.045, 0.0), (0.05, 0.1), (0.11, 0.21), (0.115, 0.42), (0.0, 0.46)], (0.02, 0.0, 7.6), (0, 7, 0), col=L_BOTTLE, n=6, jit=0.03, smooth=50)   # neck down over the tip
    # the shirt: pegged to the crosspiece by its shoulders, sleeves out along it, five stripes, a torn hem. It turns about the mast.
    fl = a.part("flag", (0.08, 0.05, ZX))
    X0, X1, ZS = 0.52, 1.36, ZX - 0.01
    hem = (0.0, 0.08, -0.05, 0.11)
    rows = 6
    grid = [[(X0 + (X1 - X0) * k / 3, 0.15 + 0.035 * sin(1.3 * k + 0.6 * i), ZS - 1.2 * i / (rows - 1) - (hem[k] if i == rows - 1 else 0)) for k in range(4)] for i in range(rows)]
    fl.sheet(grid, lambda c, tg: L_STRIPE if int((ZS - c.z) / (1.2 / (rows - 1)) + 0.02) % 2 == 1 else L_SHIRT, 0.03, jit=0.02)
    for sx, x in ((-1, X0), (1, X1)):
        fl.sheet([[(x - sx * 0.03 + sx * 0.33 * k, 0.158 + 0.015 * k, ZS - 0.005 - 0.07 * k - 0.34 * i * (1 - 0.12 * k)) for k in range(2)] for i in range(2)], shade(L_SHIRT, 0.95), 0.03, jit=0.02)
    # S.O.S in stones in front of the mast, read from the south; every stone touches the next, the O touches the cairn
    def stone(x, y, s):
        h = s * r.uniform(0.36, 0.48)
        g.lathe([(s * 0.5, -0.07), (s * 0.36, h * 0.74), (0.0, h)], (x, y, 0), (0, 0, r.uniform(0, 360)), col=shade(L_STONE, r.uniform(0.9, 1.1)), n=4,
                s=(1, r.uniform(0.92, 1.0), 1), cap0=False, smooth=35, jit=0.03)
    W, H, Y0 = 1.1, 1.7, -2.32
    arc = lambda cx, cy, rx, ry, a0, a1, n: [(cx + rx * cos(radians(a0 + (a1 - a0) * k / n)), cy + ry * sin(radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]
    S = arc(0.5, 0.75, 0.42, 0.25, 20, 270, 8) + arc(0.5, 0.25, 0.42, 0.25, 90, -160, 8)[1:]
    O = arc(0.5, 0.5, 0.44, 0.5, 0, 360, 16)[:-1]
    letters = []
    for x0, path, closed in ((-2.1, S, False), (-0.55, O, True), (1.0, S, False)):
        pts = _walk([(x0 + px * W, Y0 + py * H, 0) for px, py in path], 0.285, closed)
        letters.append(pts)
        for p in pts:
            stone(p.x, p.y, r.uniform(0.41, 0.45))
    for A, B in ((letters[0], letters[1]), (letters[1], letters[2])):     # the full stops: a stone between the feet of two letters
        pa = max((p for p in A if p.y < Y0 + 0.5), key=lambda p: p.x)
        pb = min((p for p in B if p.y < Y0 + 0.5), key=lambda p: p.x)
        m = (pa + pb) / 2
        stone(m.x, m.y, max(0.36, (pb - pa).length - 0.22))
    for ang in (265, 30, 150):                            # the cairn that wedges the foot
        stone(cos(radians(ang)) * 0.27, sin(radians(ang)) * 0.27, 0.44)
    _col(a, [(0, 0, 0.28)])
    return a


def build():
    lighthouse("lighthouse", 92)
    beacon_tower("beacon_tower", 93)
    water_tower("water_tower", 94)
    sos_mast("sos_mast", 95)
