"""The vault's factory floor and the Fence's gambling props (Progression v0.2; the node contract is
src/game/home/factory-models.md). Vault kit style: green enamel, cast iron, brass, mahogany.

Four production lines, one layout so they read as a family from the bunker camera: the hopper at the back left (what
goes in shows in it), a roller conveyor across the front, the output tray at the front right, the line's own machine
along the back. Origin on the floor at the footprint centre, front -y (three.js +z), inside w x d metres.

Nodes (each a direct child of the asset, found by its part name; the files hold them as fac_<id>__<part>):
  every line     hopper, conveyor, roller_0..n (each on its own axle: spin about the front-back axis, three.js z),
                 output_tray, tray_slot0..5 (one finished batch each: hidden until the tray fills), machine
  fac_ripen      ripening_racks, heat_lamp (emissive: its scale pulses)
  fac_bottler    bottle_line, filler_nozzle (bobs down 0.08 from its rest height)
  fac_scrappress press_bed, press_ram (bobs down 0.22 from its rest height: the rod stays inside the crosshead)
  fac_coupon     printer_roller_0..1 (spin about the left-right axis, three.js x), coupon_stack, ink_tank
  fence_roulette roulette_top (the rotor: 37 pockets, spins about the vertical axis). Origin under its foot.
  fence_coin     no parts: the whole asset is the coin, origin at its centre, heads (+z, the banana) up.
"""
from vault_fac import *

ZD = 0.097                                   # the top of a line's deck
DARK_RUBBER = "#2c2b30"
B_GREEN, B_MID, B_RIPE = "#7fb23a", "#c9d13f", "#f5cf3d"
SMOOTHIE, SMOOTHIE_D = "#f39ac0", "#d9709d"
COUPON, COUPON_D = "#7fd36a", "#4f9e48"
INK_GREEN = "#2f8a52"
R_RED, R_BLACK, R_GREEN = "#c8392a", "#26232a", "#2f9a52"


def L(name, seed, w, d, **kw):
    """a line: like F(), but its parts keep the asset's prefix in the file (four lines share their part names)"""
    a = F(name, seed, w, d, **kw)
    a.bare = False
    return a


# ---------------------------------------------------------------- what the lines make and move
def nana(g, at, rz=0.0, s=1.0, col=B_RIPE, tilt=0.0):
    """a light banana (4 sides, 4 rings): lying along x, bowed toward +y, tips up a little"""
    Ln = 0.26 * s
    pts, rs = [], []
    for i in range(4):
        t = i / 3
        an = (t - 0.5) * 1.7
        pts.append((sin(an) * Ln * 0.6, (cos(an) - 0.8) * Ln * 0.45, 0.035 * s + abs(t - 0.5) * 0.03 * s))
        rs.append(0.036 * s * (0.5 + 0.5 * sin(pi * (0.12 + 0.76 * t))))
    g.emit(p_tube(pts, rs, 4), lambda c, tg: BANANA_D if abs(c.x) > Ln * 0.25 and col == B_RIPE else col, T(*at, tilt, 0, rz), jit=0.03)


def bunch2(g, at, rz=0.0, s=1.0, col=B_RIPE, band=None):
    nana(g, (at[0], at[1] + 0.03 * s, at[2]), rz + 8, s, col)
    nana(g, (at[0], at[1] - 0.035 * s, at[2] + 0.004), rz - 6, s, col)
    if band:                                              # the Premium band round the stalks
        g.box(0.05 * s, 0.12 * s, 0.05 * s, (at[0] + 0.105 * s * cos(radians(rz)), at[1] + 0.105 * s * sin(radians(rz)), at[2] + 0.008), (0, 0, rz), col=band, b=0.0, jit=0.02)


def bottle(g, at, s=1.0, col=SMOOTHIE):
    prof = [(0.06 * s, 0.0), (0.06 * s, 0.13 * s), (0.03 * s, 0.185 * s), (0.042 * s, 0.2 * s), (0.042 * s, 0.228 * s)]
    g.emit(p_lathe(prof, 5, tags=[0, 3, 4, 4]), {0: col, 3: shade(col, 1.12), 4: CREAM, 2: CREAM}, T(*at), jit=0.02, smooth=50)


def rounds(g, at, rz=0.0, n=3):
    """a clip of rifle rounds lying side by side, noses toward +x"""
    with g.at(T(*at, 0, 0, rz)):
        for k in range(n):
            y = (k - (n - 1) / 2) * 0.05
            g.pole((-0.08, y, 0.023), (0.045, y, 0.023), 0.023, GOLD, n=5, b=0.0, cap=GOLD_D, jit=0.03)
            g.pole((0.04, y, 0.023), (0.105, y, 0.023), 0.019, COPPER, n=3, r2=0.005, b=0.0, jit=0.03)


def cog(g, at, r=0.085, h=0.035, rot=(0, 0, 0), col=STEELB_L, teeth=6):
    pts = []
    for k in range(teeth * 2):
        rr = r if k % 2 else r * 0.74
        pts.append((cos(pi * k / teeth) * rr, sin(pi * k / teeth) * rr))
    g.emit(p_prism(pts, h), {0: col, 2: shade(col, 1.12)}, T(*at, *rot), jit=0.03)


def coupons(g, at, rz=0.0, w=0.17, d=0.1, h=0.05):
    with g.at(T(*at, 0, 0, rz)):
        g.box(w, d, h, (0, 0, 0), col=COUPON, b=0.0, jit=0.03)
        g.box(0.04, d + 0.01, h + 0.008, (0, 0, -0.004), col=CREAM, b=0.0, jit=0.02)      # the band: 4 mm proud all round, and under


# ---------------------------------------------------------------- the shared base of a line
def deck(a, W, D):
    g = a.mesh()
    g.box(W, D, 0.07, (0, 0, 0), col=CAST, b=0.02)
    g.box(W - 0.1, D - 0.1, 0.035, (0, 0, 0.062), col=ENAMEL_D, b=0.0, jit=0.02)
    return g, a.mesh("gloss")


def hopper(a, x, y, fill):
    """a brass funnel on an enamel pedestal; fill(part, x, y, z of the funnel's mouth) puts in what the line eats"""
    h, hb = a.part("hopper", (x, y, ZD)), a.part("hopper", (x, y, ZD), "gloss")
    h.box(0.56, 0.5, 0.5, (x, y, ZD - 0.012), col=ENAMEL, b=0.04, grad=(0.86, 1.05))
    z0 = ZD + 0.46
    hb.emit(p_lathe([(0.15, 0.0), (0.2, 0.05), (0.39, 0.4), (0.39, 0.46), (0.33, 0.46), (0.13, 0.1)], 8), BRASS, T(x, y, z0, 0, 0, 22.5), smooth=40, jit=0.02)
    h.cyl(0.3, 0.05, (x, y, z0 + 0.3), col=INSIDE_H, n=8, b=0.0, jit=0)
    fill(h, x, y, z0 + 0.35)
    crest(hb, (x, y - 0.262, ZD + 0.24), r=0.11, n=8)
    return z0 + 0.46


INSIDE_H = "#221a16"


def conveyor(a, x0, x1, yc, goods):
    """a roller conveyor from x0 to x1: mahogany rails with brass caps on cast legs, the dark return belt under the
    rollers; goods(part, z of the roller tops, the rollers' x) puts the work in progress on it, each piece over a
    roller (one that stood over a gap would float). Returns the roller count."""
    c, cb = a.part("conveyor", ((x0 + x1) / 2, yc, ZD)), a.part("conveyor", ((x0 + x1) / 2, yc, ZD), "gloss")
    zr = 0.585                                            # roller axles
    for x in (x0 + 0.06, x1 - 0.06):
        for sy in (-1, 1):
            c.box(0.07, 0.07, 0.47, (x, yc + sy * 0.25, ZD - 0.012), col=CAST, b=0.0)
    for sy in (-1, 1):
        c.box(x1 - x0, 0.06, 0.13, ((x0 + x1) / 2, yc + sy * 0.25, 0.52), col=MAHOG[1], b=0.02, jit=0.04)
        cb.box(x1 - x0 + 0.01, 0.07, 0.022, ((x0 + x1) / 2, yc + sy * 0.25, 0.648), col=BRASS, b=0.0)
    c.box(x1 - x0 - 0.06, 0.4, 0.03, ((x0 + x1) / 2, yc, 0.49), col=DARK_RUBBER, b=0.0, jit=0)
    n = max(3, round((x1 - x0) / 0.33))
    step = (x1 - x0 - 0.1) / n
    xs = [x0 + 0.05 + (i + 0.5) * step for i in range(n)]
    for i, x in enumerate(xs):
        r = a.part("roller_%d" % i, (x, yc, zr))
        r.emit(p_cyl(0.052, 0.42, 8, b=0.0), lambda p, tg: BRASS_D if tg == 2 else (CAST if int((atan2(p.y, p.x) % (2 * pi)) / (pi / 4)) % 4 == 0 else STEELB_L),
               T(x, yc - 0.21, zr, -90, 0, 0), jit=0.0, smooth=50)
    goods(c, zr + 0.052, xs)
    return n


def tray(a, x, y, slot):
    """the output tray on a mahogany stand, a brass banana for a handle; slot(part, x, y, z, i) models one finished batch"""
    t, tb = a.part("output_tray", (x, y, ZD)), a.part("output_tray", (x, y, ZD), "gloss")
    t.box(0.54, 0.44, 0.4, (x, y, ZD - 0.012), col=MAHOG[1], b=0.03, grad=(0.86, 1.04))
    zt = 0.537
    t.box(0.76, 0.64, 0.055, (x, y, zt - 0.055), col=MAHOG_L, b=0.014)
    for sy in (-1, 1):
        t.box(0.77, 0.04, 0.085, (x, y + sy * 0.305, zt - 0.004), col=MAHOG_D, b=0.0)          # the rim stands 5 mm proud of the floor's edge
    for sx in (-1, 1):
        t.box(0.04, 0.556, 0.085, (x + sx * 0.365, y, zt - 0.008), col=MAHOG_D, b=0.0)
    banana_handle(tb, (x, y - 0.222, 0.3), (0, 0, 0), 0.9)
    for i in range(6):
        sx, sy = x + (i % 3 - 1) * 0.215, y + (0.5 - i // 3) * 0.25
        s = a.part("tray_slot%d" % i, (sx, sy, zt))
        s.ghost = True
        slot(s, sx, sy, zt, i)


def chute(g, p0, p1, w=0.26):
    """the slide from the hopper's foot to the head of the conveyor"""
    g.beam(p0, p1, w, 0.03, STEELB_L, b=0.0, jit=0.02)
    for s in (-1, 1):
        d = (Vector(p1) - Vector(p0)).normalized().cross(Vector((0, 0, 1))).normalized() * (s * (w / 2 + 0.006))
        g.beam(Vector(p0) + d + Vector((0, 0, 0.03)), Vector(p1) + d + Vector((0, 0, 0.03)), 0.022, 0.05, STEELB, b=0.0, jit=0.02)


def gauge(b, g, at, r=0.085, needle=40):
    """a brass pressure gauge facing the front: a cream dial, a needle"""
    M = T(*at, 90, 0, 0)
    b.emit(p_lathe([(r, 0.0), (r, 0.03), (r * 0.84, 0.04), (0.0, 0.04)], 8), {0: BRASS, 2: BRASS}, M, jit=0.02)
    g.paint_poly(circle(r * 0.76, 8), M @ T(0, 0, 0.04), CREAM, lift=0.004)
    an = radians(needle)
    g.paint_line([(0, 0), (cos(an) * r * 0.62, sin(an) * r * 0.62)], r * 0.16, M @ T(0, 0, 0.04), R_RED, lift=0.0075)


def layout(W, D):
    """where the shared stations go for an inside size: hopper, conveyor run, tray"""
    return dict(hop=(-W / 2 + 0.47, D / 2 - 0.42), cx0=-W / 2 + 0.1, cx1=W / 2 - 0.92, cy=-D / 2 + 0.33, tray=(W / 2 - 0.46, -D / 2 + 0.36))


# ---------------------------------------------------------------- 1. banana ripening room (3 x 2)
def ripen(name, seed):
    """open stepped shelving of bunches going green to yellow, left to right, under two glowing heater rods; a
    thermostat cabinet with a brass dial; green bananas in the hopper, Premium Bunches (gold band) in the tray"""
    a = L(name, seed, 3, 2, tall=True, glow=2.2)
    W, D = 2.85, 1.85
    P = layout(W, D)
    g, b = deck(a, W, D)
    ztop = hopper(a, *P["hop"], lambda h, x, y, z: (nana(h, (x - 0.06, y + 0.04, z - 0.03), 30, 1.25, B_GREEN, 24), nana(h, (x + 0.08, y - 0.06, z - 0.01), 100, 1.2, B_GREEN, -20)))
    chute(g, (P["hop"][0] + 0.02, P["hop"][1] - 0.2, ZD + 0.5), (P["cx0"] + 0.24, P["cy"] + 0.05, 0.69))
    conveyor(a, P["cx0"], P["cx1"], P["cy"], lambda c, z, xs: (nana(c, (xs[1], P["cy"] + 0.02, z - 0.03), 20, 1.15, B_GREEN), bunch2(c, (xs[3], P["cy"], z - 0.03), -12, 1.1, B_MID),
                                                               bunch2(c, (xs[-1], P["cy"] - 0.01, z - 0.03), 8, 1.1, B_RIPE)))
    tray(a, *P["tray"], lambda s, x, y, z, i: bunch2(s, (x, y, z - 0.03), (-14, 10, -4, 16, -9, 6)[i], 0.92, B_RIPE, GOLD))
    # the racks: three shelves stepping forward as they go down, so every row shows from above
    rx, ry = 0.14, 0.42
    rk = a.part("ripening_racks", (rx, ry, ZD))
    for sx in (-1, 1):
        for y, top in ((ry + 0.36, 2.02), (ry - 0.36, 0.62)):
            rk.box(0.07, 0.07, top - ZD + 0.012, (rx + sx * 0.74, y, ZD - 0.012), col=MAHOG[0], b=0.0, jit=0.04)
    cols = (B_GREEN, B_MID, B_RIPE)
    for k, (z, y0) in enumerate(((0.56, ry - 0.4), (1.0, ry - 0.2), (1.44, ry + 0.0))):
        rk.box(1.53, ry + 0.4 - y0, 0.045, (rx, (y0 + ry + 0.4) / 2, z), col=MAHOG_L, b=0.0, jit=0.04)      # 1 cm inside the posts' outer faces
        rk.box(1.56, 0.03, 0.05, (rx, y0 + 0.008, z + 0.04), col=MAHOG_D, b=0.0)                      # a lip, 7 mm proud of the shelf's edge
        for j in range(3):
            x = rx + (j - 1) * 0.5
            if k == 2:
                bunch2(rk, (x, y0 + 0.2, z + 0.02), (10, -8, 14)[j], 1.25, cols[j])
                nana(rk, (x + 0.02, y0 + 0.4, z + 0.02), (-20, 16, -6)[j], 1.2, cols[j])
            else:
                nana(rk, (x, y0 + 0.11, z + 0.02), (12, -10, 6)[j] * (1 if k else -1), 1.25, cols[j])
    # the heat lamp: two rods on a brass reflector, hung from the back posts
    b.emit(p_extrude_x([(ry + 0.4, 1.9), (ry + 0.43, 1.9), (ry + 0.25, 2.14), (ry + 0.22, 2.14)], rx - 0.72, rx + 0.72), BRASS, jit=0.02, flat=True)
    lamp = a.part("heat_lamp", (rx, ry + 0.27, 1.98), "emissive")
    for dy, dz in ((0.0, 0.0), (-0.09, 0.1)):
        lamp.pole((rx - 0.62, ry + 0.3 + dy, 1.94 + dz), (rx + 0.62, ry + 0.3 + dy, 1.94 + dz), 0.03, "#ffa24a", n=5, b=0.0, jit=0)
    for sx in (-1, 1):
        g.box(0.05, 0.16, 0.2, (rx + sx * 0.66, ry + 0.26, 1.9), col=CAST, b=0.0)
    # the thermostat
    m, mb = a.part("machine", (1.2, 0.5, ZD)), a.part("machine", (1.2, 0.5, ZD), "gloss")
    m.box(0.38, 0.5, 1.02, (1.2, 0.5, ZD - 0.012), col=ENAMEL, b=0.04, grad=(0.86, 1.05))
    m.box(0.42, 0.54, 0.05, (1.2, 0.5, ZD + 0.99), col=CAST, b=0.0)
    gauge(mb, m, (1.2, 0.248, ZD + 0.72), 0.11, 60)
    m.box(0.2, 0.03, 0.26, (1.2, 0.238, ZD + 0.18), col=ENAMEL_D, b=0.0)                               # the firebox door
    mb.tube([(1.2, 0.6, ZD + 1.02), (1.2, 0.66, 1.6), (1.02, ry + 0.3, 1.96), (rx + 0.7, ry + 0.3, 1.96)], 0.028, BRASS_D, n=4, jit=0.02)
    return a


# ---------------------------------------------------------------- 2. smoothie bottling line (4 x 2)
def bottler(name, seed):
    """a glass blender jar of pink smoothie, a brass pipe to the filler manifold, three nozzles over a row of bottles
    on a cream table; a coconut and a banana in the hopper, bottles on the conveyor and in the tray"""
    a = L(name, seed, 4, 2, tall=True)
    W, D = 3.85, 1.85
    P = layout(W, D)
    g, b = deck(a, W, D)
    gl = a.mesh("glass")

    def fill(h, x, y, z):
        h.ball(0.15, (x - 0.07, y + 0.03, z + 0.02), col="#6e4a2c", n=7, m=4, jit=0.04, smooth=70)
        nana(h, (x + 0.1, y - 0.07, z - 0.02), 60, 1.2, B_RIPE, -18)
    hopper(a, *P["hop"], fill)
    chute(g, (P["hop"][0] + 0.02, P["hop"][1] - 0.2, ZD + 0.5), (P["cx0"] + 0.24, P["cy"] + 0.05, 0.69))
    conveyor(a, P["cx0"], P["cx1"], P["cy"], lambda c, z, xs: [bottle(c, (xs[k], P["cy"] + dy, z - 0.004)) for k, dy in ((1, 0.03), (4, -0.04), (7, 0.02))])
    tray(a, *P["tray"], lambda s, x, y, z, i: bottle(s, (x, y, z - 0.004), 0.94))
    # the blender
    mx, my = -0.62, 0.42
    m, mb = a.part("machine", (mx, my, ZD)), a.part("machine", (mx, my, ZD), "gloss")
    m.box(0.66, 0.6, 0.62, (mx, my, ZD - 0.012), col=ENAMEL, b=0.05, grad=(0.86, 1.05))
    gauge(mb, m, (mx - 0.16, my - 0.302, ZD + 0.36), 0.085, 120)
    m.ball(0.05, (mx + 0.16, my - 0.31, ZD + 0.36), col=R_RED, n=6, m=3, jit=0)                         # the big red button
    mb.cyl(0.3, 0.06, (mx, my, ZD + 0.6), col=BRASS_D, n=10, b=0.015)
    m.cyl(0.24, 0.36, (mx, my, ZD + 0.655), col=SMOOTHIE, n=10, b=0.0, cap=SMOOTHIE_D, jit=0.02)       # the smoothie
    gl.cyl(0.275, 0.62, (mx, my, ZD + 0.65), col=GLASS, n=10, b=0.0, jit=0)
    mb.emit(p_lathe([(0.3, 0.0), (0.3, 0.04), (0.12, 0.1), (0.0, 0.1)], 10), BRASS, T(mx, my, ZD + 1.27), jit=0.02)
    # the bottle line: a cream table, five bottles, the manifold and its nozzles
    tx, ty = 0.82, 0.42
    bl, blb = a.part("bottle_line", (tx, ty, ZD)), a.part("bottle_line", (tx, ty, ZD), "gloss")
    bl.box(1.74, 0.62, 0.72, (tx, ty, ZD - 0.012), col=PLASTER, b=0.04, grad=(0.86, 1.04))
    bl.box(1.8, 0.68, 0.05, (tx, ty, ZD + 0.7), col=SMOOTHIE_D, b=0.0, jit=0.02)
    zt = ZD + 0.75
    for k in range(5):
        bottle(bl, (tx - 0.62 + k * 0.31, ty - 0.06, zt - 0.004))
    for sx in (-1, 1):
        blb.pole((tx + sx * 0.8, ty + 0.2, zt - 0.01), (tx + sx * 0.8, ty + 0.2, zt + 0.72), 0.035, BRASS, n=6, b=0.0)
    blb.box(1.76, 0.34, 0.2, (tx, ty + 0.05, zt + 0.62), col=BRASS, b=0.03)                # the manifold: over the bottles, back to the posts
    for k in range(2):
        gauge(blb, bl, (tx - 0.4 + k * 0.8, ty - 0.122, zt + 0.72), 0.065, 40 + 80 * k)
    mb.tube([(mx, my, ZD + 1.36), (mx, my, 1.78), (mx + 0.4, my + 0.14, 1.78), (tx - 0.86, ty + 0.14, zt + 0.72)], 0.03, BRASS_D, n=4, jit=0.02)
    nz = a.part("filler_nozzle", (tx, ty - 0.06, zt + 0.5), "gloss")
    for k in (1, 2, 3):
        x = tx - 0.62 + k * 0.31
        nz.pole((x, ty - 0.06, zt + 0.42), (x, ty - 0.06, zt + 0.78), 0.026, BRASS_D, n=5, b=0.0)      # 16 cm up inside the manifold: 8 cm left at the bottom of its travel
        nz.emit(p_lathe([(0.02, 0.0), (0.045, 0.05), (0.045, 0.12), (0.0, 0.12)], 6), BRASS_L, T(x, ty - 0.06, zt + 0.32), jit=0.02)
    return a


# ---------------------------------------------------------------- 3. scrap press (3 x 2)
def scrappress(name, seed):
    """a hydraulic press: a cast bed with a brass die, two steel columns, an enamel crosshead with two brass gauges, the
    ram on its rod; a pump tank piped to the crosshead; a gear, a spring and a tin in the hopper; rifle rounds and
    machined gears in the tray"""
    a = L(name, seed, 3, 2, tall=True)
    W, D = 2.85, 1.85
    P = layout(W, D)
    g, b = deck(a, W, D)

    def fill(h, x, y, z):
        cog(h, (x - 0.06, y + 0.05, z - 0.02), 0.16, 0.045, (58, 12, 20), RUST[0], 6)
        h.cyl(0.075, 0.16, (x + 0.12, y - 0.07, z - 0.04), (18, 10, 0), col=TIN_C, n=6, b=0.0, cap=shade(TIN_C, 1.15), jit=0.03)
    hopper(a, *P["hop"], fill)
    chute(g, (P["hop"][0] + 0.02, P["hop"][1] - 0.2, ZD + 0.5), (P["cx0"] + 0.24, P["cy"] + 0.05, 0.69))

    def goods(c, z, xs):
        c.box(0.2, 0.2, 0.16, (xs[1], P["cy"], z - 0.004), (0, 0, 14), col=RUST[1], b=0.02, jit=0.05)   # a pressed cube
        cog(c, (xs[3], P["cy"] + 0.02, z - 0.004), 0.1, 0.04, (0, 0, 10), STEELB_L)
        rounds(c, (xs[-1], P["cy"], z - 0.004), 80)
    conveyor(a, P["cx0"], P["cx1"], P["cy"], goods)
    tray(a, *P["tray"], lambda s, x, y, z, i: rounds(s, (x, y, z - 0.004), (90, 84, 96)[i % 3]) if i % 2 == 0 else cog(s, (x, y, z - 0.004), 0.082, 0.04, (0, 0, i * 17)))
    px, py = 0.2, 0.42
    bed, bedb = a.part("press_bed", (px, py, ZD)), a.part("press_bed", (px, py, ZD), "gloss")
    bed.box(1.16, 0.78, 0.44, (px, py, ZD - 0.012), col=CAST, b=0.05, grad=(0.86, 1.06))
    bedb.box(0.7, 0.5, 0.045, (px, py, ZD + 0.42), col=BRASS_D, b=0.0)
    bed.box(0.26, 0.26, 0.2, (px, py, ZD + 0.46), (0, 0, 8), col=RUST[2], b=0.025, jit=0.04)            # the cube being pressed
    for sx in (-1, 1):
        g.cyl(0.07, 1.36, (px + sx * 0.47, py + 0.02, ZD + 0.4), col=STEELB_L, n=8, b=0.0, grad=(0.9, 1.05))
        b.cyl(0.105, 0.06, (px + sx * 0.47, py + 0.02, ZD + 0.425), col=BRASS, n=8, b=0.015)
    g.box(1.24, 0.5, 0.32, (px, py + 0.02, 1.8), col=ENAMEL, b=0.06, grad=(0.9, 1.05))
    for sx in (-1, 1):
        gauge(b, g, (px + sx * 0.36, py - 0.232, 1.96), 0.1, 60 + sx * 50)
    crest(b, (px, py - 0.232, 1.96), r=0.085, n=8)
    ram, ramb = a.part("press_ram", (px, py + 0.02, 1.13)), a.part("press_ram", (px, py + 0.02, 1.13), "gloss")
    ram.box(0.66, 0.46, 0.24, (px, py + 0.02, 1.0), col=CAST, b=0.04)
    ramb.box(0.72, 0.52, 0.05, (px, py + 0.02, 1.21), col=BRASS, b=0.0)
    ram.cyl(0.085, 0.84, (px, py + 0.02, 1.22), col=STEELB_L, n=8, b=0.0, grad=(0.9, 1.05))
    mx, my = 1.14, 0.5
    m, mb = a.part("machine", (mx, my, ZD)), a.part("machine", (mx, my, ZD), "gloss")
    m.cyl(0.21, 0.92, (mx, my, ZD - 0.012), col=ENAMEL, n=10, b=0.03, grad=(0.86, 1.05))                # the pump tank
    for z in (0.22, 0.74):
        band(mb, 0.21, ZD + z, ZD + z + 0.07, 0.022, BRASS, n=10, at=(mx, my, 0))
    mb.emit(p_lathe([(0.0, 0.0), (0.09, 0.0), (0.09, 0.06), (0.0, 0.08)], 8), BRASS_L, T(mx, my, ZD + 0.905), jit=0.02)
    mb.tube([(mx, my, ZD + 0.96), (mx, my, 1.94), (px + 0.6, py + 0.02, 1.94)], 0.03, BRASS_D, n=4, jit=0.02)
    m.pole((mx - 0.06, my - 0.2, ZD + 0.5), (mx - 0.1, my - 0.42, ZD + 0.86), 0.022, STEELB_L, n=4, b=0.0)        # the pump handle
    m.ball(0.055, (mx - 0.1, my - 0.425, ZD + 0.88), col=R_RED, n=6, m=3, jit=0)
    return a


TIN_C = "#8f9a9d"


# ---------------------------------------------------------------- 4. counterfeit coupon press (3 x 2)
def coupon(name, seed):
    """a cartoon money printer: a green enamel body, two printing rollers between cast cheeks, the sheet running out
    to a stack of banana coupons, a green ink tank, a cable and plug for the generator; paper and an ink bottle in
    the hopper; coupon wads in the tray"""
    a = L(name, seed, 3, 2, tall=True)
    W, D = 2.85, 1.85
    P = layout(W, D)
    g, b = deck(a, W, D)

    def fill(h, x, y, z):
        h.box(0.3, 0.22, 0.14, (x - 0.02, y + 0.03, z - 0.05), (8, -6, 16), col=PAPER, b=0.0, jit=0.02)
        h.cyl(0.05, 0.13, (x + 0.15, y - 0.09, z - 0.02), (0, 14, 0), col=INK_GREEN, n=6, b=0.0, cap=INK, jit=0.02)
    hopper(a, *P["hop"], fill)
    chute(g, (P["hop"][0] + 0.02, P["hop"][1] - 0.2, ZD + 0.5), (P["cx0"] + 0.24, P["cy"] + 0.05, 0.69))
    conveyor(a, P["cx0"], P["cx1"], P["cy"], lambda c, z, xs: [coupons(c, (xs[k], P["cy"] + dy, z - 0.004), rz) for k, dy, rz in ((1, 0.02, 12), (3, -0.03, -8), (5, 0.02, 5))])
    tray(a, *P["tray"], lambda s, x, y, z, i: coupons(s, (x, y, z - 0.004), (6, -8, 3, -5, 9, -3)[i], 0.18, 0.12, 0.06 + 0.012 * (i % 2)))
    mx, my = 0.2, 0.42
    m, mb = a.part("machine", (mx, my, ZD)), a.part("machine", (mx, my, ZD), "gloss")
    m.box(1.5, 0.8, 0.98, (mx, my, ZD - 0.012), col=GREENB, b=0.05, grad=(0.86, 1.05))
    mb.box(1.56, 0.86, 0.05, (mx, my, ZD + 0.96), col=BRASS_D, b=0.0)
    zt = ZD + 1.01
    crest(mb, (mx - 0.3, my - 0.402, ZD + 0.56), r=0.16, n=10)
    gauge(mb, m, (mx + 0.38, my - 0.402, ZD + 0.62), 0.085, 140)
    for sx in (-1, 1):                                     # the cheeks that carry the rollers
        m.emit(p_extrude_x([(my - 0.02, zt - 0.01), (my + 0.36, zt - 0.01), (my + 0.36, zt + 0.52), (my + 0.26, zt + 0.66), (my + 0.1, zt + 0.66), (my - 0.02, zt + 0.5)], mx + sx * 0.7 - 0.035, mx + sx * 0.7 + 0.035),
               CAST, jit=0.02, flat=True)
    for i, z in enumerate((zt + 0.2, zt + 0.47)):
        r = a.part("printer_roller_%d" % i, (mx, my + 0.17, z))
        r.emit(p_cyl(0.125, 1.3, 10, b=0.0), lambda p, tg: BRASS_D if tg == 2 else (COUPON_D if int((atan2(p.y, p.x) % (2 * pi)) / (pi / 5)) % 5 == 0 else CREAM),
               T(mx - 0.65, my + 0.17, z, 0, 90, 0), jit=0.0, smooth=50)
    m.emit(p_extrude_x([(my + 0.05, zt + 0.335), (my + 0.05, zt + 0.35), (my - 0.3, zt + 0.07), (my - 0.3, zt + 0.055)], mx - 0.5, mx + 0.5), COUPON, jit=0.02, flat=True)      # the printed sheet
    cs = a.part("coupon_stack", (mx + 0.36, my - 0.2, zt))
    cs.box(0.5, 0.32, 0.2, (mx + 0.36, my - 0.2, zt - 0.004), col=COUPON, b=0.012, jit=0.02)
    cs.box(0.1, 0.33, 0.212, (mx + 0.36, my - 0.2, zt - 0.009), col=CREAM, b=0.0, jit=0.02)
    icon_banana(cs, TOP(mx + 0.19, my - 0.25, zt + 0.196), 0.17, COUPON_D)
    it, itb = a.part("ink_tank", (mx - 0.42, my - 0.14, zt)), a.part("ink_tank", (mx - 0.42, my - 0.14, zt), "gloss")
    it.cyl(0.15, 0.42, (mx - 0.42, my - 0.14, zt - 0.004), col=INK_GREEN, n=10, b=0.0, grad=(0.86, 1.08), jit=0.02)
    itb.emit(p_lathe([(0.165, 0.0), (0.165, 0.05), (0.06, 0.09), (0.06, 0.13), (0.0, 0.13)], 10), BRASS, T(mx - 0.42, my - 0.14, zt + 0.4), jit=0.02)
    band(itb, 0.15, zt + 0.0, zt + 0.06, 0.02, BRASS_D, n=10, at=(mx - 0.42, my - 0.14, 0))
    it.paint_poly([(-0.035, -0.11), (0.035, -0.11), (0.035, 0.11), (-0.035, 0.11)], T(mx - 0.42, my - 0.293, zt + 0.22, 90, 0, 0), CREAM, lift=0.004)      # the level window
    itb.tube([(mx - 0.42, my - 0.14, zt + 0.5), (mx - 0.42, my + 0.1, zt + 0.62), (mx - 0.42, my + 0.17, zt + 0.5)], 0.02, BRASS_D, n=4, jit=0.02)
    # the cable to the generator: out of the body, along the deck, a plug at the edge
    rope(g, [(mx + 0.74, my + 0.2, ZD + 0.3), (mx + 0.95, my + 0.22, ZD + 0.035), (mx + 1.05, my - 0.1, ZD + 0.035), (mx + 0.98, my - 0.32, ZD + 0.035)], 0.03, col=INK, n=4, seg=2)
    g.box(0.1, 0.14, 0.07, (mx + 0.97, my - 0.38, ZD - 0.004), (0, 0, 12), col=BANANA, b=0.0)
    return a


# ---------------------------------------------------------------- 5 and 6. the Fence's wheel and his coin
def roulette(name, seed):
    """a table roulette wheel, 0.54 m across: a mahogany bowl on a brass foot with a brass rim, and the rotor
    (roulette_top): a ring of 37 pockets (18 red, 18 black, one green) between brass frets, the number ring in the
    same colours, a brass cone and a four-armed turret, the ivory ball at rest in a pocket"""
    a = A(name, seed, footprint=0.3, ao_dist=0.5)
    a.bare = True
    g, b = a.mesh(), a.mesh("gloss")
    b.emit(p_lathe([(0.0, 0.0), (0.12, 0.0), (0.13, 0.012), (0.07, 0.03), (0.06, 0.06), (0.0, 0.06)], 12), BRASS_D, None, jit=0.02)              # foot
    g.emit(p_lathe([(0.05, 0.045), (0.2, 0.05), (0.262, 0.075), (0.27, 0.115), (0.262, 0.14), (0.238, 0.14), (0.232, 0.1), (0.0, 0.092)], 20), MAHOG[1], None, jit=0.02, smooth=50)
    b.emit(p_lathe([(0.262, 0.136), (0.276, 0.142), (0.272, 0.156), (0.24, 0.156), (0.234, 0.136)], 20, cap0=False, cap1=False), BRASS, None, jit=0.02)     # rim
    top = a.part("roulette_top", (0, 0, 0.1))
    tb = a.part("roulette_top", (0, 0, 0.1), "gloss")
    N = 37

    def col(p, tg):
        k = int(((atan2(p.y, p.x) % (2 * pi)) / (2 * pi)) * N) % N
        base = R_GREEN if k == 0 else (R_RED if k % 2 else R_BLACK)
        return shade(base, 1.18) if tg == 3 else base
    # the number ring (outer, sloping in) and the pockets (inner, a step lower): one facet a pocket
    # (a closed solid, pole to pole: the underside first, or a cap would lie over the pockets)
    top.emit(p_lathe([(0.0, 0.104), (0.226, 0.104), (0.226, 0.134), (0.176, 0.118), (0.176, 0.108), (0.118, 0.108), (0.1, 0.116), (0.0, 0.116)], N, tags=[5, 0, 3, 0, 0, 5, 5]),
             lambda p, tg: MAHOG_D if tg == 5 else col(p, tg), T(0, 0, 0, 0, 0, 180 / N), jit=0.0, smooth=20)
    for k in range(N):                                    # frets on the lines between the pockets, let 3 mm into the floor
        an = 2 * pi * (k + 0.5) / N
        tb.box(0.05, 0.006, 0.016, (cos(an) * 0.147, sin(an) * 0.147, 0.105), (0, 0, degrees(an)), col=BRASS_L, b=0.0, jit=0.02)
    tb.emit(p_lathe([(0.105, 0.108), (0.06, 0.15), (0.03, 0.158), (0.03, 0.2), (0.0, 0.205)], 12, cap0=False), BRASS, None, jit=0.02)             # cone and post
    for k in range(4):
        an = k * pi / 2 + 0.3
        tb.pole((cos(an) * 0.025, sin(an) * 0.025, 0.186), (cos(an) * 0.085, sin(an) * 0.085, 0.186), 0.009, BRASS_D, n=4, b=0.0)
        tb.ball(0.016, (cos(an) * 0.09, sin(an) * 0.09, 0.186), col=BRASS_L, n=5, m=3, jit=0.02)
    an = 2 * pi * 8.5 / N + pi / N                        # the ball, in the eighth pocket
    top.ball(0.015, (cos(an) * 0.147, sin(an) * 0.147, 0.12), col=CREAM, n=6, m=4, jit=0)
    return a


def coin(name, seed):
    """the Fence's coin: brass, 24 cm across and 5 cm thick (it can land on its edge), a raised rim both sides; heads
    (+z) is a banana, tails the bank's front (a pediment on three columns). Origin at its centre."""
    a = A(name, seed, footprint=0.14, ground=False, ao_dist=0.25, ao_min=0.55)
    a.bare = True
    b = a.mesh("gloss")
    R, H = 0.12, 0.025
    b.emit(p_lathe([(0.0, -H + 0.007), (R - 0.022, -H + 0.007), (R - 0.016, -H), (R - 0.004, -H), (R, -H + 0.006), (R, H - 0.006), (R - 0.004, H), (R - 0.016, H), (R - 0.022, H - 0.007), (0.0, H - 0.007)], 20),
           BRASS, None, jit=0.0, smooth=35)
    # heads: the banana
    pts, rs = [], []
    for i in range(7):
        t = i / 6
        an = (t - 0.5) * 1.75
        pts.append((sin(an) * 0.078, (cos(an) - 0.8) * 0.078, 0.0))
        rs.append(0.034 * (0.32 + 0.68 * sin(pi * (0.08 + 0.84 * t)) ** 0.7))
    b.emit(p_tube(pts, rs, 6), BRASS_L, T(0, 0.0, H - 0.008, 0, 0, 28) @ Matrix.Diagonal((1, 1, 0.4, 1)), jit=0.0)
    b.box(0.022, 0.02, 0.012, (-0.072, 0.012, H - 0.01), (0, 0, 70), col=BRASS_D, b=0.0, jit=0)       # the stalk
    # tails: the bank, built facing -z
    with b.at(T(0, 0, 0, 180, 0, 0)):
        z = H - 0.0075
        b.emit(p_prism([(-0.074, 0.026), (0.074, 0.026), (0.0, 0.07)], 0.0065), BRASS_L, T(0, 0, z), jit=0.0)
        b.box(0.15, 0.016, 0.0065, (0, 0.017, z), col=BRASS_L, b=0.0, jit=0)
        for x in (-0.05, 0.0, 0.05):
            b.box(0.022, 0.062, 0.0065, (x, -0.022, z), col=BRASS_L, b=0.0, jit=0)
        b.box(0.16, 0.016, 0.0065, (0, -0.061, z), col=BRASS_L, b=0.0, jit=0)
    return a


def build_all():
    ripen("fac_ripen", 241)
    bottler("fac_bottler", 242)
    scrappress("fac_scrappress", 243)
    coupon("fac_coupon", 244)
    roulette("fence_roulette", 245)
    coin("fence_coin", 246)
