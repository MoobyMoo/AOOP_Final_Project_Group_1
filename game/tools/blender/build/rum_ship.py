"""The Rum Runners' ship at anchor (research/look/boss/ASSETS_NEEDED.md, "The Rum Runners' ship at anchor"; LORE.md
"Regions own their factions"). Group `factions`; g_factions.build() calls prop_rum_ship().

  prop_rum_ship   a smugglers' cutter, 15.7 u from the bowsprit's tip to the rudder and 4.5 u in the beam. One mast
                  with a gaff mainsail set fore and aft (its face is broadside, so the camera sees the cloth and not its
                  edge) and a jib on the forestay to the bowsprit. Origin amidships on the waterline; the bow points
                  at -y here, three.js +z. The hull goes 0.9 u under the origin, so the swell never shows its bottom.

The deck is a real floor for the pirate region: level planks 1.0 u above the waterline, bulwarks 1.0 u high (cover
height) that rise at the bow and the stern, a 1.4 u gap in the port bulwark for a gangplank (point `gangplank`).
On it: a hatch with a grating, three rum barrels, a coil of rope, the wheel, a stern cabin with a red roof.

Nodes: `flag` (the red pennant at the masthead: pivot on the mast, it flaps about the vertical), `sail` (boom, gaff
and mainsail: pivot on the mast at the boom, for a slow sway about the vertical), `anchor_line` (the cable from the
port bow down into the water: pivot at the hawse), `lantern` (the stern lantern's glass, emissive: the only emissive
mesh), and `ensign` (the crew's black flag on the stern staff, the skull over crossed bananas the longboat flies:
pivot on the staff, flap it like the pennant). The camera looks at the port side (-x here): the gap, the cable and
the cloth's belly are on that side.
"""
from kit import *

G = "factions"
R_RED, R_RED_D = "#b8322a", "#9c2f26"                     # Rum Runner red: the coats, the stripe, the pennant
SAIL, SAIL2, PATCH = "#efe2bf", "#e4d4ab", "#c9a36a"
HULLC = ["#7a4f30", "#84573a", "#724a2c"]
BOTTOM, CAPRAIL, FILL = "#4a3528", "#e6d3a3", "#33251c"
DECK = ["#c9a878", "#bf9d6d", "#d2b385", "#c4a272"]
SPAR, R_ROPE = "#6b4a2e", "#c9a36a"
ZD = 0.95                                                 # the deck edge; the planks' tops are 5 cm above it
#        y    half-beam  keel z
ST = [(-6.8, 0.07, 0.5), (-6.1, 0.7, -0.2), (-4.9, 1.45, -0.65), (-3.0, 2.0, -0.85), (-0.5, 2.2, -0.9), (2.0, 2.2, -0.9), (4.2, 2.02, -0.85), (5.8, 1.75, -0.6), (6.8, 1.5, -0.25)]
US = [0, 0.32, 0.56, 0.7, 0.82, 0.95, 1.0]                # strake edges, keel to deck: the stripe is the fifth strake


def _beam_at(y):
    for (y0, b0, k0), (y1, b1, k1) in zip(ST, ST[1:]):
        if y0 <= y <= y1:
            return b0 + (b1 - b0) * (y - y0) / (y1 - y0)
    raise ValueError(y)


def _hull():
    """the hull and the deck under the planks as one closed solid. Tags: the strake (0 at the keel), 20 deck, 21 ends"""
    def sec(y, b, kz, u):
        ph = abs(u) * pi / 2
        return ((1 if u >= 0 else -1) * b * sin(ph) ** 0.72, y, kz + (ZD - kz) * (1 - cos(ph)) ** 1.12)
    us = [-u for u in reversed(US[1:])] + US
    n = len(us)
    V, F, Gt = [], [], []
    for y, b, kz in ST:
        V += [sec(y, b, kz, u) for u in us]
    for i in range(len(ST) - 1):
        for k in range(n - 1):
            F.append([i * n + k, (i + 1) * n + k, (i + 1) * n + k + 1, i * n + k + 1])
            Gt.append(len(US) - 2 - k if k < len(US) - 1 else k - (len(US) - 1))
        F.append([i * n + n - 1, (i + 1) * n + n - 1, (i + 1) * n, i * n]); Gt.append(20)
    for i, rev in ((0, False), (len(ST) - 1, True)):
        ring = [i * n + k for k in range(n)]
        c = len(V)
        V.append(tuple(sum(V[j][a] for j in ring) / n for a in range(3)))
        for k in range(n):
            a, b = ring[k], ring[(k + 1) % n]
            F.append([c, b, a] if rev else [c, a, b]); Gt.append(21)
    return V, F, Gt


def _wall(line, side, thick=0.14, proud=0.03):
    """a thick wall along (x, y, z0, z1) points: `side` (+1 / -1) is the way out in x at the first point. Closed solid.
    Tags: 0 outside, 1 top, 2 inside, 3 underside, 4 ends"""
    P = [Vector((x, y)) for x, y, z0, z1 in line]
    V, F, Gt = [], [], []
    for i, (x, y, z0, z1) in enumerate(line):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        nv = Vector((t.y, -t.x))
        if i == 0:
            flip = 1 if nv.x * side >= 0 else -1
        nv = nv * flip
        o, q = P[i] + nv * proud, P[i] - nv * (thick - proud)
        V += [(o.x, o.y, z0), (o.x, o.y, z1), (q.x, q.y, z1), (q.x, q.y, z0)]
    for i in range(len(line) - 1):
        for k in range(4):
            F.append([i * 4 + k, i * 4 + (k + 1) % 4, (i + 1) * 4 + (k + 1) % 4, (i + 1) * 4 + k]); Gt.append(k)
    F.append([3, 2, 1, 0]); Gt.append(4)
    b = (len(line) - 1) * 4
    F.append([b, b + 1, b + 2, b + 3]); Gt.append(4)
    return V, F, Gt


def _barrel(g, r, at, s=1.0, rz=0.0):
    wood = pick(r, ["#a8743e", "#9c6a38", "#b27e46"])
    prof = [(0.29, 0.0), (0.33, 0.15), (0.355, 0.24), (0.37, 0.42), (0.355, 0.6), (0.33, 0.69), (0.29, 0.84)]
    g.lathe(prof, at, (0, 0, rz), col={0: wood, 1: IRON, 2: shade(wood, 1.12)}, n=8, s=(s, s, s), tags=[0, 1, 0, 0, 1, 0], jit=0.04, smooth=45)
    g.cyl(0.045 * s, 0.04 * s, (at[0] + 0.12 * s, at[1] - 0.06 * s, at[2] + 0.83 * s), col=WOOD_D[0], n=5, b=0.0)       # the bung


def prop_rum_ship(name, seed):
    import g_factions as GF                               # the crew's mark and the flag's black (imported late: g_factions imports this file)
    a = Asset(name, G, footprint=2.4, blocksMove=True, blocksShot=False, tall=True, seed=seed, ground=False, ao_dist=2.0, ao_min=0.5, glow=2.2)
    g, r = a.mesh(), a.rng
    ZP = ZD + 0.05                                        # the planks' top: the walking level
    hull = {0: BOTTOM, 1: BOTTOM, 2: HULLC[2], 3: HULLC[0], 4: R_RED, 5: CAPRAIL, 20: FILL, 21: HULLC[1]}
    g.emit(_hull(), hull, None, smooth=50, jit=0.0, grad=(0.9, 1.04))
    # ---- bulwarks: 1 u amidships, rising to the bow and the stern; a gap to port for the gangplank; a solid block in the eyes of her
    top = lambda y: ZD + 1.0 + 0.42 * max(0.0, min(1.0, (-3.0 - y) / 3.1)) ** 1.5 + 0.2 * max(0.0, min(1.0, (y - 3.6) / 3.2))
    wcol = {0: HULLC[1], 1: CAPRAIL, 2: R_RED_D, 3: FILL, 4: HULLC[0]}
    ys = [s[0] for s in ST[1:]]
    GAP = (1.0, 2.4)
    runs = [(1, ys), (-1, [y for y in ys if y < GAP[0]] + [GAP[0]]), (-1, [GAP[1]] + [y for y in ys if y > GAP[1]])]
    for side, yy in runs:
        g.emit(_wall([(side * _beam_at(y), y, ZD - 0.02, top(y)) for y in yy], side), wcol, None, smooth=40, jit=0.0, grad=(0.9, 1.04))
    g.emit(_wall([(1.5, 6.8, ZD - 0.05, top(6.8) + 0.02), (-1.5, 6.8, ZD - 0.05, top(6.8) + 0.02)], 1, thick=0.16), {**wcol, 0: HULLC[2]}, None, jit=0.0)   # the taffrail (the way out is +y)
    for side in (-1, 1):                                  # timberheads inside the bulwarks, a pace apart
        for y in (-5.2, -4.1, -3.0, -1.9, -0.8, 0.3, 2.95, 4.0, 5.1, 6.2) + ((1.4,) if side > 0 else ()):
            b = _beam_at(y) - 0.13
            g.box(0.12, 0.13, top(y) - ZP - 0.05, (side * b, y, ZP - 0.02), (0, 0, -side * degrees(atan2(_beam_at(y + 0.2) - _beam_at(y - 0.2), 0.4))), col=HULLC[2], b=0.0, jit=0.05)
    g.emit(p_prism([(-0.74, -6.1), (0.74, -6.1), (0.07, -6.84), (-0.07, -6.84)], top(-6.1) + 0.03 - 0.8, 0.0, 0.8), {0: HULLC[0], 2: CAPRAIL}, None, jit=0.03)
    g.beam((0, -6.8, 0.25), (0, -7.02, top(-6.1) + 0.42), 0.17, 0.3, BOTTOM, b=0.03, jit=0.03)         # the stem post, proud of the bulwark
    # ---- the deck: fore-and-aft planks cut to the bulwarks, a hatch, the barrels, a coil, the wheel
    for i in range(10):
        x = -1.845 + 0.41 * i
        yy = [y / 20 for y in range(int(-6.1 * 20), int(6.6 * 20) + 1) if _beam_at(y / 20) - 0.12 >= abs(x) + 0.2]
        g.box(0.39, yy[-1] - yy[0], 0.08, (x, (yy[0] + yy[-1]) / 2, ZP - 0.08), col=pick(r, DECK), b=0.0, jit=0.05)
    g.box(1.5, 1.3, 0.26, (0, -3.6, ZP - 0.02), col=WOOD_D[1], b=0.03, jit=0.04)                      # the hatch coaming
    g.box(1.3, 1.1, 0.04, (0, -3.6, ZP + 0.215), col=FILL, b=0.0, jit=0)
    for k in range(5):
        g.box(1.24, 0.13, 0.05, (0, -3.6 - 0.44 + 0.22 * k, ZP + 0.225), col=pick(r, DECK), b=0.0, jit=0.05)
    _barrel(g, r, (1.32, -0.25, ZP - 0.01), 1.0, 20)
    _barrel(g, r, (1.4, 0.55, ZP - 0.01), 1.08, 70)
    _barrel(g, r, (0.72, 0.2, ZP - 0.01), 0.9, 140)
    g.lathe([(0.15, 0.0), (0.15, 0.09), (0.24, 0.14), (0.34, 0.14), (0.43, 0.09), (0.43, 0.0)], (-0.85, -0.55, ZP - 0.01), col=R_ROPE, n=10, cap0=False, cap1=False, jit=0.04, smooth=70)
    YW, ZW = 3.75, ZP + 0.98                              # the wheel on its pedestal, forward of the cabin
    g.box(0.3, 0.34, 0.82, (0, YW + 0.2, ZP - 0.02), col=HULLC[0], b=0.03, jit=0.04, taper=(0.8, 0.8))
    g.cyl(0.09, 0.26, (0, YW + 0.16, ZW), (90, 0, 0), col=SPAR, n=6, b=0.0)
    g.tube([(cos(radians(k * 36)) * 0.44, YW, ZW + sin(radians(k * 36)) * 0.44) for k in range(10)], 0.05, WOOD[0], n=4, closed=True, jit=0.04)
    for k in range(3):
        an = radians(k * 60 + 15)
        g.pole((-cos(an) * 0.62, YW + 0.006 * k, ZW - sin(an) * 0.62), (cos(an) * 0.62, YW + 0.006 * k, ZW + sin(an) * 0.62), 0.03, WOOD_PALE[0], n=4, b=0.0)
    # ---- the stern cabin: plank walls, a red roof with a pale edge, a door forward, a window a side
    YC0, YC1, HW, ZR = 4.5, 6.62, 1.2, ZP + 1.3
    g.box(2 * HW, YC1 - YC0, ZR - ZP + 0.02, (0, (YC0 + YC1) / 2, ZP - 0.02), col=HULLC[1], b=0.03, jit=0.03, grad=(0.88, 1.04))
    g.box(2 * HW + 0.34, YC1 - YC0 + 0.3, 0.14, (0, (YC0 + YC1) / 2 - 0.03, ZR - 0.01), col={0: R_RED, 1: CAPRAIL, 2: R_RED}, b=0.05, jit=0.02)
    g.box(0.62, 0.07, 1.06, (-0.35, YC0 - 0.02, ZP + 0.0), col=WOOD_D[0], b=0.012, jit=0.04)
    g.ball(0.04, (-0.14, YC0 - 0.07, ZP + 0.55), col="#cda55c", n=5, m=3, jit=0.02)
    for sx in (-1, 1):
        g.box(0.07, 0.62, 0.5, (sx * HW, 5.55, ZP + 0.52), col=CAPRAIL, b=0.012, jit=0.02)
        g.box(0.05, 0.46, 0.34, (sx * (HW + 0.02), 5.55, ZP + 0.6), col="#26333c", b=0.0, jit=0)
    # the stern lantern on an iron crook over the taffrail
    XL, YL, ZL = 0.0, 6.45, ZR + 0.95
    g.pole((XL, YL, ZR + 0.08), (XL, YL, ZL - 0.02), 0.035, IRON, n=5, b=0.0)
    g.cyl(0.15, 0.06, (XL, YL, ZL - 0.03), col=IRON, n=6, b=0.012)
    lan = a.part("lantern", (XL, YL, ZL + 0.19), "emissive")
    lan.cyl(0.11, 0.32, (XL, YL, ZL + 0.02), col=BULB, n=6, b=0.0, jit=0)
    for k in range(3):
        an = radians(30 + k * 120)
        g.pole((XL + cos(an) * 0.125, YL + sin(an) * 0.125, ZL + 0.01), (XL + cos(an) * 0.125, YL + sin(an) * 0.125, ZL + 0.36), 0.016, IRON, n=3, b=0.0)
    g.lathe([(0.17, ZL + 0.33), (0.1, ZL + 0.43), (0.035, ZL + 0.5), (0.0, ZL + 0.5)], (XL, YL, 0), col=IRON, n=6, jit=0.02)
    # ---- the rudder, the banana at her stem
    g.box(0.12, 0.46, 1.78, (0, 7.0, -0.9), col=BOTTOM, b=0.0, jit=0.03)
    banana(g, (0, -6.98, 1.22), (0, 0, 90), 2.1, col=GOLD)
    # ---- the mast, the bowsprit, the standing rigging
    YM, ZTOP = -1.3, 8.56
    g.pole((0, YM, ZP - 0.1), (0, YM, ZTOP), 0.19, SPAR, n=8, r2=0.1, b=0.02, jit=0.03)
    g.ball(0.13, (0, YM, ZTOP + 0.05), col=GOLD, n=6, m=3, jit=0.02)
    g.pole((-0.8, YM, 7.42), (0.8, YM, 7.42), 0.05, SPAR, n=4, b=0.0)                               # the crosstrees
    g.lathe([(0.0, 7.44), (0.3, 7.44), (0.38, 7.78), (0.33, 7.78), (0.27, 7.52), (0.0, 7.52)], (0, YM, 0), col=HULLC[2], n=8, jit=0.03, smooth=40)   # the lookout's tub
    tip = Vector((0, -8.5, 2.68))
    g.pole((0, -5.85, 1.9), tip, 0.115, SPAR, n=6, r2=0.06, b=0.0, cap=ENDGRAIN)
    stay0, stay1 = Vector((0, YM, 7.9)), tip - Vector((0, 0.03, 0.01))
    g.pole(stay0, stay1, 0.022, R_ROPE, n=3, b=0.0)
    for sx in (-1, 1):
        for y, zs in ((-2.1, 7.42), (-0.5, 7.42)):
            g.pole((sx * 0.78, YM, zs), (sx * (_beam_at(y) - 0.04), y, top(y) - 0.03), 0.02, R_ROPE, n=3, b=0.0)
    # the jib: on the stay, loose-footed, sheeted by the mast
    on_stay = lambda y: stay0.lerp(stay1, (y - stay0.y) / (stay1.y - stay0.y))
    t0, t1 = on_stay(-8.15), on_stay(-2.35)
    jib = [(t0.y, t0.z - 0.03), (-5.2, 2.76), (-2.05, 3.05), (-2.12, 5.0), (t1.y, t1.z - 0.03)]
    g.emit(p_prism(jib, 0.04), SAIL2, T(-0.02, 0, 0, 90, 0, 90), jit=0.02)
    # ---- the mainsail on its boom and gaff: one node, pivot on the mast at the boom
    ZB = ZP + 1.9
    sl = a.part("sail", (0, YM, ZB))
    b0, b1 = Vector((0, YM + 0.16, ZB)), Vector((0, 4.3, ZB + 0.16))
    g0, g1 = Vector((0, YM + 0.12, 7.0)), Vector((0, 2.65, 8.33))
    sl.pole(b0, b1, 0.085, SPAR, n=6, r2=0.07, b=0.0, cap=ENDGRAIN)
    sl.pole(g0, g1, 0.07, SPAR, n=6, r2=0.055, b=0.0, cap=ENDGRAIN)
    A, B, C, D = b0 + Vector((0, 0.04, 0.07)), b1 + Vector((0, -0.12, 0.06)), g1 + Vector((0, -0.1, -0.05)), g0 + Vector((0, 0.04, -0.06))
    R_, K_ = 6, 6
    grid, cells = [], {}
    for i in range(R_):
        row = []
        for k in range(K_):
            u, v = k / (K_ - 1), i / (R_ - 1)
            p = A.lerp(B, u).lerp(D.lerp(C, u), v)
            p.x = -0.34 * sin(pi * u) ** 0.8 * sin(pi * v) ** 0.8 - 0.05 * u * sin(v * 9)          # bellied to port, the leech a little loose
            row.append(p)
        grid.append(row)
    for i in range(R_ - 1):
        for k in range(K_ - 1):
            cells[(i, k)] = (grid[i][k] + grid[i + 1][k] + grid[i][k + 1] + grid[i + 1][k + 1]) / 4
    def cloth(c, tg):
        i, k = min(cells, key=lambda q: (cells[q] - c).length_squared)
        if tg == 1:
            return shade(SAIL2, 0.92)
        return PATCH if (i, k) == (1, 3) else (SAIL if k % 2 == 0 else SAIL2)
    sl.sheet(grid, cloth, 0.04, jit=0.0, smooth=70)
    # ---- the pennant at the masthead, the crew's flag on the stern staff, the cable
    fl = a.part("flag", (0, YM, ZTOP - 0.2))
    fl.emit(p_prism([(0.0, -0.26), (1.75, -0.1), (1.3, 0.0), (1.75, 0.1), (0.0, 0.26)], 0.03), R_RED, T(-0.015, YM + 0.06, ZTOP - 0.2, 90, 0, 90), jit=0.02)
    XS, YS_ = 0.86, 5.2                                  # on the cabin roof: the flag flies over it and stays inside her length
    g.pole((XS, YS_, ZR + 0.05), (XS, YS_ + 0.12, ZR + 2.35), 0.035, SPAR, n=5, b=0.0)
    g.ball(0.055, (XS, YS_ + 0.12, ZR + 2.37), col=GOLD, n=5, m=3, jit=0.02)
    zf = ZR + 1.3
    en = a.part("ensign", (XS, YS_ + 0.09, zf + 0.48))
    en.emit(p_prism([(0.0, 0.0), (1.5, 0.04), (1.36, 0.5), (1.5, 0.94), (0.0, 0.98)], 0.03), GF.FLAG, T(XS - 0.015, YS_ + 0.1, zf, 90, 0, 90), jit=0.02)
    for M_ in (RIGHT(XS + 0.015, YS_ + 0.78, zf + 0.5), LEFT(XS - 0.015, YS_ + 0.78, zf + 0.5)):
        GF.icon_skull(en, M_, 0.66, lift=0.004)
    hx, hy, hz = -(_beam_at(-5.5) - 0.02), -5.5, ZD + 0.42
    g.ball(0.13, (hx - 0.03, hy, hz), col=IRON, n=6, m=3, jit=0.02)                                 # the hawse
    al = a.part("anchor_line", (hx, hy, hz))
    al.tube([(hx, hy, hz), (hx - 0.28, hy - 1.0, hz - 0.85), (hx - 0.52, hy - 2.0, hz - 1.6), (hx - 0.7, hy - 2.85, hz - 2.2)], 0.045, R_ROPE, n=4, jit=0.03)
    a.point("gangplank", (-_beam_at(1.7), (GAP[0] + GAP[1]) / 2, ZP))                               # the middle of the gap, at deck level
    a.point("helm", (0, YW - 0.55, ZP))                                                             # where the helmsman stands
    a.meta["deck"], a.meta["length"], a.meta["beam"], a.meta["draft"] = round(ZP, 2), 15.7, 4.5, 0.9
    return a


def build():
    prop_rum_ship("prop_rum_ship", 78)
