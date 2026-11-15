"""The story bible's vault plants (research/story/PLANT_MODELS.md rows 3-6; the game side is src/game/story/plants.ts).
Vault kit style. Free-standing pieces have their origin on the floor at the footprint centre, front -y (three.js +z).
Wall pieces have their origin on the wall line at floor level and stand out into the room (y < 0); the vault's plaster
is 0.12 behind that line and its wainscot just behind it, so each wall piece also runs back to y = +0.17, into the wall.

Text is the game's: every `*_label` part is a quad with UVs (lib.py Asset.label) that the story code puts a canvas on.

  fac_bottle_rack    Barney's empties: two shelves, five corked green bottles (bottle_0..4), a ball of string (string_ball)
  wall_coat_hooks    a rail, five brass hooks (hook_0..4) and five exile tags (tag_0..4, each with a tag_N_label child):
                     three stamped steel tags, a blank one still wet (tag_3), and Sal's (tag_4), which is a luggage
                     label on a string: the same size and hang as the others, a shade warmer, corners clipped
  prop_newspaper     Sal's mainland paper, folded; newspaper_label is the masthead
  wall_panel_newer   the panel behind Barney's armchair: panel_recess (the carcass and its shelves) and panel_leaf (the
                     door, its origin on its left hinge: rotation about the vertical axis, 0 shut, -1.9 open). The leaf
                     repeats the wall (wainscot, rail, a framed green field) one shade greener and cleaner
  filing_crate       one dated crate for the shelves inside; filing_label is its paper label
"""
from vault_fac import *

STEEL_TAG, MANILA, PAPER_W, NEWS = "#c3c8d2", "#d6bd8c", "#f2ead8", "#e9e2d0"
BOTTLE_G, BOTTLE_L, CORK = "#3f8f5c", "#5fb37a", "#b8935a"
BACK = 0.17                                  # how far a wall piece runs back past its origin, into the wall


def glass_bottle(g, at, s=1.0, rz=0.0, n=7):
    """a corked green bottle standing on `at`, 0.33 s tall with its cork"""
    prof = [(0.0, 0.0), (0.05 * s, 0.0), (0.056 * s, 0.02 * s), (0.056 * s, 0.17 * s), (0.024 * s, 0.24 * s), (0.021 * s, 0.295 * s), (0.028 * s, 0.3 * s), (0.028 * s, 0.31 * s), (0.0, 0.31 * s)]
    g.emit(p_lathe(prof, n, tags=[0, 0, 0, 3, 3, 3, 3, 3]), {0: BOTTLE_G, 3: BOTTLE_L}, T(*at, 0, 0, rz), jit=0.03, smooth=50)
    g.emit(p_cyl(0.019 * s, 0.035 * s, 5, b=0.0), {0: CORK, 2: shade(CORK, 1.12)}, T(at[0], at[1], at[2] + 0.3 * s), jit=0.03)


# ---------------------------------------------------------------- Barney's bottle rack (0.9 x 0.22, 1.05 high)
def bottle_rack(name, seed):
    a = A(name, seed, footprint=0.45, blocksMove=False, ao_dist=0.7)
    g, r = a.mesh(), a.rng
    for sx in (-1, 1):
        g.box(0.045, 0.21, 0.7, (sx * 0.427, 0, 0), col=MAHOG_D, b=0.0, jit=0.04)
    for z in (0.1, 0.62):
        g.box(0.86, 0.22, 0.045, (0, 0, z), col=pick(r, MAHOG), b=0.0, jit=0.05)
        g.box(0.86, 0.02, 0.05, (0, -0.105, z + 0.04), col=MAHOG_L, b=0.0, jit=0.03)                    # a lip, front
    g.box(0.88, 0.03, 0.34, (0, 0.1, 0.665), col=MAHOG_D, b=0.0, jit=0.04)                               # a back rail behind the bottles
    for i in range(5):
        x = -0.32 + i * 0.16
        bt = a.part("bottle_%d" % i, (x, 0.0, 0.665), "gloss")
        glass_bottle(bt, (x, 0.0, 0.665 - 0.004), 1.0 + 0.06 * ((i * 3) % 4 - 1.5) / 1.5, 26 * i)
    sb = a.part("string_ball", (0.26, -0.01, 0.145))
    sb.ball(0.075, (0.26, -0.01, 0.145 + 0.068), col=PAPER_W, n=8, m=5, jit=0.03, smooth=70)
    for k in range(3):                                      # a few turns of the string showing
        an = radians(20 + k * 55)
        sb.emit(p_tube([(cos(t) * 0.078, sin(t) * 0.078, 0) for t in [radians(q) for q in range(0, 360, 60)]], 0.006, 3, True, True), "#cdbf9c",
                T(0.26, -0.01, 0.145 + 0.068, 70 * cos(an), 70 * sin(an), 0), jit=0.02)
    g.box(0.2, 0.14, 0.012, (-0.2, 0.0, 0.145), (0, 0, 12), col=PAPER_W, b=0.0, jit=0.02)                # paper cut for notes
    g.cyl(0.02, 0.1, (-0.06, -0.03, 0.145 + 0.02), (90, 0, 20), col=CORK, n=5, b=0.0)                   # a spare cork
    return a


# ---------------------------------------------------------------- coat hooks with exile tags (1.0 wide, the rail 1.75 up)
def coat_hooks(name, seed):
    a = A(name, seed, footprint=0.5, blocksMove=False, ground=False, wall=BACK, ao_dist=0.5)
    g, b = a.mesh(), a.mesh("gloss")
    ZR = 1.75
    g.box(1.0, 0.035, 0.1, (0, -0.0175, ZR - 0.05), col=MAHOG[1], b=0.012, jit=0.04)
    for sx in (-1, 1):                                       # stand-off blocks run back into the wall
        g.box(0.08, BACK + 0.012, 0.06, (sx * 0.4, BACK / 2 - 0.006, ZR - 0.03), col=MAHOG_D, b=0.0)
        b.cyl(0.028, 0.012, (sx * 0.47, -0.035, ZR), (90, 0, 0), col=BRASS_D, n=6, b=0.0)
    for i in range(5):
        x = -0.4 + i * 0.2
        hk = a.part("hook_%d" % i, (x, -0.035, ZR), "gloss")
        hk.cyl(0.026, 0.012, (x, -0.035, ZR), (90, 0, 0), col=BRASS, n=6, b=0.0)
        hk.tube([(x, -0.03, ZR), (x, -0.085, ZR - 0.012), (x, -0.118, ZR - 0.055), (x, -0.1, ZR - 0.098), (x, -0.07, ZR - 0.085)], [0.011, 0.011, 0.011, 0.01, 0.008], BRASS_L, n=4, jit=0.02)
        tilt = (-6, 5, -3, 4, -7)[i]
        drop = 0.02 if i == 3 else 0.0
        zc, yt = ZR - 0.19 - drop, -0.108                    # the tag's centre, and the plane it hangs in
        tg = a.part("tag_%d" % i, (x, yt, ZR - 0.098), "matte")
        M = T(x, yt, zc, 0, tilt, 0)
        if i < 4:                                           # a stamped steel tag: rounded, a hole, a wire ring to the hook
            tg.emit(p_prism([(-0.08, -0.045), (0.08, -0.045), (0.08, 0.03), (0.065, 0.045), (-0.065, 0.045), (-0.08, 0.03)], 0.006, 0.0, -0.003), {0: STEEL_TAG, 2: STEEL_TAG},
                    M @ T(0, 0, 0, 90, 0, 0), jit=0.02)
            tg.emit(p_tube([(cos(radians(q)) * 0.016, 0, 0.05 + sin(radians(q)) * 0.03) for q in range(0, 360, 60)], 0.004, 3, True, True), "#8d939c", M, jit=0.02)
        else:                                               # Sal's: a luggage label, clipped corners, an eyelet, string
            tg.emit(p_prism([(-0.08, -0.045), (0.08, -0.045), (0.08, 0.02), (0.05, 0.045), (-0.05, 0.045), (-0.08, 0.02)], 0.005, 0.0, -0.0025), {0: MANILA, 2: MANILA},
                    M @ T(0, 0, 0, 90, 0, 0), jit=0.02)
            tg.emit(p_lathe([(0.006, 0.0), (0.014, 0.0), (0.014, 0.003), (0.006, 0.003)], 6, cap0=False, cap1=False), "#9c6a44", M @ T(0, -0.0045, 0.033, 90, 0, 0), jit=0.02)
            tg.tube([M @ Vector((0, 0, 0.034)), Vector((x + 0.004, yt - 0.004, ZR - 0.125)), Vector((x, yt + 0.004, ZR - 0.096)), Vector((x - 0.006, yt - 0.002, ZR - 0.13)), M @ Vector((-0.004, 0, 0.036))],
                    0.0035, "#cdbf9c", n=3, jit=0.02)
        if i == 3:                                          # yours: blank, still wet
            tg.ball(0.011, tuple(M @ Vector((0.03, -0.004, -0.05))), col="#9fd0ff", n=5, m=3, s=(1, 1, 1.5), jit=0)
        a.label("tag_%d_label" % i, M @ T(0, -0.0072 if i < 4 else -0.0066, -0.004 if i < 4 else -0.012, 90, 0, 0), 0.14, 0.066 if i < 4 else 0.05, col=STEEL_TAG if i < 4 else MANILA, parent="tag_%d" % i)
    return a


# ---------------------------------------------------------------- Sal's newspaper (0.42 x 0.30, folded)
def newspaper(name, seed):
    a = A(name, seed, footprint=0.25, blocksMove=False, ground=False, ao_dist=0.3, ao_min=0.6)
    g = a.mesh()
    g.box(0.42, 0.3, 0.012, (0.0, 0.0, 0.0), col=shade(NEWS, 0.93), b=0.0, jit=0.02)                    # the fold under it
    g.box(0.4, 0.28, 0.012, (0.0, 0.0, 0.012), (0, 0, 1.5), col=NEWS, b=0.0, jit=0.02)                   # 1 cm inside the fold all round
    g.box(0.412, 0.022, 0.027, (0.0, 0.146, 0.003), col=shade(NEWS, 0.97), b=0.0, jit=0.02)             # the spine, 6 mm proud of the page
    Mt = TOP(0.0, 0.0, 0.024, 1.5)
    g.paint_poly([(-0.175, -0.01), (-0.02, -0.01), (-0.02, 0.07), (-0.175, 0.07)], Mt, "#6f6a62", lift=0.0035)   # a photograph
    for col_x in (-0.0, 0.1):                               # columns of text
        for k in range(5):
            g.paint_line([(col_x, 0.065 - k * 0.018), (col_x + 0.085 - 0.02 * (k == 4), 0.065 - k * 0.018)], 0.007, Mt, "#8f8676", lift=0.0035)
    for k in range(4):
        g.paint_line([(-0.175, -0.035 - k * 0.022), (0.185 - 0.05 * (k == 3), -0.035 - k * 0.022)], 0.008, Mt, "#8f8676", lift=0.0035)
    a.label("newspaper_label", Mt @ T(0, 0.1, 0.004), 0.37, 0.052, col=NEWS)
    return a


# ---------------------------------------------------------------- the off-colour wall panel (1.7 x 2.6, 0.35 proud)
SHELF = (0.08, 0.64, 1.2, 1.76)             # where a row of crates stands (story/plants.ts stacks them)


def wall_panel(name, seed):
    a = A(name, seed, footprint=0.85, blocksMove=False, tall=True, wall=BACK, ao_dist=0.9)
    FRONT_Y, HX = -0.33, -0.84
    GREEN_N, FIELD_N = mix(GREENB, GREENB_L, 0.6), mix(GREENB_D, GREENB, 0.75)        # a shade greener and cleaner than the wall's
    rc = a.part("panel_recess", (0, 0, 0))
    rc.box(1.62, 0.03, 2.5, (0, BACK - 0.02, 0.06), col="#1c2a22", b=0.0, jit=0.02)                     # the back board
    for sx in (-1, 1):
        rc.box(0.05, BACK - FRONT_Y - 0.05, 2.56, (sx * 0.825, (BACK + FRONT_Y - 0.05) / 2, 0.0), col=MAHOG_D, b=0.0, jit=0.03)
    rc.box(1.712, BACK - FRONT_Y - 0.044, 0.05, (0, (BACK + FRONT_Y - 0.044) / 2, 2.55), col=MAHOG[2], b=0.0, jit=0.03)      # 6 mm proud of the sides
    for z in SHELF:
        rc.box(1.6, 0.3, 0.04 if z > 0.1 else 0.075, (0, -0.145, z - (0.04 if z > 0.1 else 0.075)), col="#2a3a2e", b=0.0, jit=0.03)
    lf, lb = a.part("panel_leaf", (HX, FRONT_Y, 0.0)), a.part("panel_leaf", (HX, FRONT_Y, 0.0), "gloss")
    lf.box(1.68, 0.05, 2.48, (0, FRONT_Y, 0.07), col=GREEN_N, b=0.0, jit=0.02, grad=(0.95, 1.03))
    yf = FRONT_Y - 0.025
    lf.box(1.68, 0.02, 1.13, (0, yf - 0.01, 0.07), col=MAHOG_L, b=0.0, jit=0.03)                        # its wainscot
    for sx in (-1, 1):
        lf.box(0.62, 0.03, 0.62, (sx * 0.4, yf - 0.03, 0.3), col=shade(MAHOG_L, 1.08), b=0.012, jit=0.03)
    lf.box(1.7, 0.035, 0.07, (0, yf - 0.02, 1.14), col=shade(MAHOG_L, 1.12), b=0.0)
    lb.tube([(-0.8, yf - 0.05, 1.42), (0.8, yf - 0.05, 1.42)], 0.026, BRASS_L, n=6, jit=0.02)
    for x in (-0.55, 0.55):
        lb.pole((x, yf, 1.42), (x, yf - 0.05, 1.42), 0.016, BRASS, n=4, b=0)
    Mf = FRONT(0, yf, 1.98)
    lf.paint_poly([(-0.65, -0.42), (0.65, -0.42), (0.65, 0.42), (-0.65, 0.42)], Mf, FIELD_N, lift=0.004)
    lf.paint_line([(-0.65, -0.42), (0.65, -0.42), (0.65, 0.42), (-0.65, 0.42)], 0.035, Mf, BRASS, closed=True, lift=0.0075)
    lb.cyl(0.022, 0.014, (0.74, yf, 1.3), (90, 0, 0), col=BRASS_L, n=6, b=0.0)                          # where a thumb goes
    for z in (0.5, 2.1):                                     # hinge knuckles on the left edge
        lb.cyl(0.02, 0.14, (HX, FRONT_Y, z), col=BRASS_D, n=5, b=0.0)
    return a


def filing_crate(name, seed):
    """a dated crate, 0.44 x 0.24 and 0.48 high: pale boards, dark battens, a paper label on the front"""
    a = A(name, seed, footprint=0.25, blocksMove=False, ao_dist=0.4, ao_min=0.55)
    g, r = a.mesh(), a.rng
    g.box(0.43, 0.23, 0.47, (0, 0, 0.004), col=pick(r, WOOD_PALE), b=0.012, jit=0.04, grad=(0.88, 1.04))
    for z in (0.16, 0.315):                                  # board lines
        g.box(0.436, 0.236, 0.008, (0, 0, z), col=WOOD_D[0], b=0.0, jit=0.02)
    for sx in (-1, 1):
        g.box(0.045, 0.012, 0.48, (sx * 0.18, -0.119, 0.0), col=WOOD[1], b=0.0, jit=0.04)
    a.label("filing_label", FRONT(0, -0.1255, 0.3), 0.3, 0.1, col=PAPER_W)
    return a


def build_all():
    bottle_rack("fac_bottle_rack", 251)
    coat_hooks("wall_coat_hooks", 252)
    newspaper("prop_newspaper", 253)
    wall_panel("wall_panel_newer", 254)
    filing_crate("filing_crate", 255)
