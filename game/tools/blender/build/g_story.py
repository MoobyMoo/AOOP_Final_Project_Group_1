"""The story bible's island plants (research/story/PLANT_MODELS.md rows 1, 2 and 7): what you can read on the island and
the landmark on its horizon. Group `story`, public/models/build/story.glb.

  story_brass_plate   the registered-office plate on the hatch: a corroded brass plate, 0.30 x 0.18, on a steel angle
                      that sits on the hatch's collar. Origin on the ground under it; the plate's centre is 0.6 up and
                      it faces the front. Stand it 0.97 in front of the hatch's centre.
  story_paperweight   the Thrift & Trust paperweight: a brass monkey in a bowler on a plinth, 0.16 high. Origin under it.
  landmark_ferris     Bananaville's Ferris wheel, 18 m, never opened: a rusted wheel with no cars on two A-frames, on a
                      rock in the sea. Seen face-on from the front. Origin at the waterline at the centre of the rock, which goes
                      on down 1.5 under it.
  landmark_billboard  the park's hoarding, 6 x 3 m on two posts: faded paint, OPENING SOON. billboard_label is a quad
                      over the board's face, for a canvas; the paint under it is baked, so hide the label to show it. It
                      stands in the shallows: origin at the sand, its two rocks 0.7 down into it.
"""
from kit import *

G = "story"
Geo.LIFT_STEP = 0.0026
BRASS, BRASS_L, BRASS_D = "#cda55c", "#ecd08a", "#96733a"
VERDI = "#5f9a84"
RUST_P = ["#8a4a2c", "#7a3f26", "#9a5a34", "#6f3a24"]
FADE_R, FADE_C, FADE_T = "#c98a78", "#e2d9c2", "#8fb3ad"       # sun-bleached red, cream, teal
SIGN_R, SIGN_T = "#b5604c", "#5f948d"                             # the hoarding's paint: faded, but it has to read from the ferry
ROCK = ["#7d7468", "#6f675c", "#8a8073"]


def brass_plate(name, seed):
    a = Asset(name, G, footprint=0.2, seed=seed, ground=False, ao_dist=0.4, ao_min=0.55)
    g, b = a.mesh(), a.mesh("gloss")
    g.box(0.33, 0.1, 0.03, (0, 0.06, 0.49), col=STEEL_D, b=0.0, jit=0.03)                     # the angle's foot, on the collar
    g.box(0.34, 0.025, 0.25, (0, 0.0125, 0.5), col=STEEL_D, b=0.0, jit=0.03)
    b.box(0.30, 0.02, 0.18, (0, -0.01, 0.51), col=BRASS_D, b=0.0, jit=0.02)
    M = FRONT(0, -0.02, 0.6)
    for (x, y, w, h) in ((-0.1, 0.05, 0.07, 0.035), (0.09, -0.055, 0.09, 0.04), (0.02, 0.07, 0.04, 0.02), (-0.13, -0.06, 0.03, 0.03)):   # verdigris
        b.paint_poly([(x - w, y - h * 0.7), (x + w * 0.6, y - h), (x + w, y + h * 0.5), (x - w * 0.4, y + h)], M, VERDI, lift=0.003)
    for k, (x0, x1) in enumerate(((-0.12, 0.12), (-0.1, 0.1), (-0.07, 0.07), (-0.11, 0.11), (-0.09, 0.09))):                   # what is left of the engraving
        y = 0.06 - k * 0.028
        for q in range(4):
            xa = x0 + (x1 - x0) * q / 4 + 0.006
            xb = x0 + (x1 - x0) * (q + 1) / 4 - 0.006 - (0.02 if (q + k) % 3 == 0 else 0)
            b.paint_line([(xa, y), (xb, y)], 0.009, M, "#4a3a22", lift=0.0065)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.emit(p_sphere(0.009, 5, 2, z0=0.0, z1=1.0), BRASS_L, along((sx * 0.135, -0.019, 0.6 + sz * 0.075), (sx * 0.135, -1, 0.6 + sz * 0.075)), jit=0.02)
    return a


def paperweight(name, seed):
    a = Asset(name, G, footprint=0.08, seed=seed, ao_dist=0.25, ao_min=0.55)
    b = a.mesh("gloss")
    b.lathe([(0.0, 0.0), (0.058, 0.0), (0.06, 0.008), (0.052, 0.022), (0.0, 0.024)], col=BRASS_D, n=10, jit=0.02)
    b.ball(0.042, (0, 0.004, 0.058), col=BRASS, n=10, m=6, s=(1, 0.9, 0.95), jit=0.0, smooth=80)      # body
    b.ball(0.034, (0, -0.004, 0.112), col=BRASS, n=10, m=6, jit=0.0, smooth=80)                      # head
    b.ball(0.017, (0, -0.031, 0.105), col=BRASS_L, n=8, m=4, s=(1.2, 0.8, 0.8), jit=0.0, smooth=80)            # muzzle
    for sx in (-1, 1):
        b.cyl(0.017, 0.008, (sx * 0.037, 0.0, 0.114), (0, sx * 90, 0), col=BRASS, n=6, b=0.0)         # ears
        b.ball(0.014, (sx * 0.03, -0.022, 0.05), col=BRASS_L, n=5, m=3, jit=0.02)                    # hands on its belly
    b.lathe([(0.0, 0.0), (0.046, 0.0), (0.047, 0.005), (0.03, 0.007), (0.03, 0.026), (0.022, 0.036), (0.0, 0.038)], (0, -0.004, 0.134), col=BRASS_D, n=10, jit=0.02, smooth=50)   # the bowler
    b.lathe([(0.0305, 0.008), (0.032, 0.012), (0.0305, 0.016)], (0, -0.004, 0.134), col=BRASS_L, n=10, cap0=False, cap1=False, jit=0.02)
    return a


def ferris(name, seed, R=8.3, HZ=9.7):
    a = Asset(name, G, footprint=6.0, blocksMove=True, tall=True, seed=seed, ao_dist=3.0, ao_min=0.5)
    g, r = a.mesh(), a.rng
    for k, (x, y, sx_, sy_, h, rz) in enumerate(((0.0, 0.2, 6.2, 4.4, 1.5, 10), (-4.6, 0.8, 3.6, 2.8, 1.0, -20), (4.9, -0.4, 3.4, 2.6, 0.9, 35), (1.5, -2.6, 3.0, 2.0, 0.7, 60))):   # the rocky point
        g.ball(1.0, (x, y, -0.25 - 0.01 * k), (0, 0, rz), col=pick(r, ROCK), n=9, m=5, s=(sx_, sy_, h), z0=-0.85, z1=1.0, jit=0.04, hl=1.0, smooth=35, grad=(0.85, 1.06))   # they go on down under the water
    for sx in (-1, 1):                                        # concrete footings
        for sy in (-1, 1):
            g.box(1.0, 0.9, 0.9, (sx * 3.2, sy * 1.1, 0.55), col="#9a958c", b=0.06, jit=0.04)
    W = 1.1                                                   # half the gap between the two rims
    with g.at(T(0, 0, 0, 0, -2.5, 0)):                        # the whole thing has settled a little
        for sy in (-1, 1):
            for sx in (-1, 1):                                # A-frames
                g.beam((sx * 3.2, sy * W + sx * 0.012, 1.2), (0, sy * W + sx * 0.012, HZ), 0.3, 0.26, pick(r, RUST_P), b=0.0, jit=0.05)     # the two legs cross at the hub: 2.4 cm apart in y
            g.beam((-1.9, sy * W, 4.6), (1.9, sy * W, 4.6), 0.2, 0.18, RUST_P[1], b=0.0, jit=0.05)
        g.pole((0, -W - 0.35, HZ), (0, W + 0.35, HZ), 0.3, RUST_P[3], n=8, b=0.04, jit=0.03)                 # the axle
        for sy in (-1, 1):
            y = sy * (W - 0.25)
            g.cyl(0.75, 0.16, (0, y + 0.08, HZ), (90, 0, 0), col=FADE_R, n=10, b=0.0, jit=0.04)              # hub plates, the last of the paint
            for rr, tr in ((R, 0.11), (R * 0.56, 0.07)):                                                    # rims
                g.tube([(cos(2 * pi * k / 24) * rr, y, HZ + sin(2 * pi * k / 24) * rr) for k in range(24)], tr, lambda c, tg: RUST_P[int(abs(c.x) * 0.7 + abs(c.z) * 0.9) % 4], n=4, closed=True, jit=0.03)
            for k in range(12):                                                                             # spokes: two are gone, one hangs
                if (sy, k) in ((1, 4), (-1, 9)):
                    continue
                an = 2 * pi * k / 12 + 0.13
                c, s_ = cos(an), sin(an)
                if (sy, k) == (1, 7):
                    g.beam((c * 0.7, y, HZ + s_ * 0.7), (c * R * 0.5 + 0.5, y, HZ + s_ * R * 0.5 - 1.2), 0.09, 0.07, RUST_P[2], b=0.0, jit=0.05)
                    continue
                g.beam((c * 0.7, y, HZ + s_ * 0.7), (c * R, y, HZ + s_ * R), 0.09, 0.07, pick(r, RUST_P), b=0.0, jit=0.05)
        for k in range(12):                                   # ties between the rims, and the hangers where the cars never went
            an = 2 * pi * k / 12 + 0.13
            c, s_ = cos(an), sin(an)
            g.pole((c * R, -W + 0.25, HZ + s_ * R), (c * R, W - 0.25, HZ + s_ * R), 0.06, RUST_P[k % 4], n=4, b=0.0, jit=0.04)
            if k % 3 != 1:
                g.box(0.5, 0.08, 0.64, (c * R, 0, HZ + s_ * R - 0.61), col=FADE_C if k % 2 else FADE_T, b=0.0, jit=0.05)
    a.point("top", (0, 0, HZ + R))
    return a


def billboard(name, seed, W=6.0, H=3.0, Z0=3.2):
    a = Asset(name, G, footprint=3.0, blocksMove=True, tall=True, seed=seed, ao_dist=2.0, ao_min=0.5)
    g, r = a.mesh(), a.rng
    for sx in (-1, 1):
        g.ball(1.0, (sx * 2.1, 0.1, -0.2), col=pick(r, ROCK), n=8, m=5, s=(1.5, 1.2, 0.6), z0=-0.9, z1=1.0, jit=0.04, hl=1.0, smooth=35)        # and on down into the sand
        g.beam((sx * 2.1, 0.12, 0.2), (sx * 2.1, 0.12, Z0 + H + 0.25), 0.26, 0.26, RUST_P[sx], b=0.03, jit=0.05)
        g.beam((sx * 2.1, 0.3, 0.3), (sx * 2.1, 1.7, 0.25), 0.16, 0.16, RUST_P[2], b=0.0, jit=0.05)          # a foot and a back stay
        g.beam((sx * 2.112, 1.6, 0.3), (sx * 2.112, 0.2, Z0 + H * 0.7), 0.16, 0.16, RUST_P[3], b=0.0, jit=0.05)   # 1.2 cm off the foot's side plane
    for k in range(4):                                        # the hoarding: four sun-bleached boards, one slipped
        z = Z0 + k * H / 4
        g.box(W, 0.1, H / 4 - 0.02, (0.06 * (k == 1), 0.006 * (k % 2), z), (0, -1.6 * (k == 1), 0), col=mix(FADE_C, "#d8cdb0", 0.5 * (k % 2)), b=0.0, jit=0.03)   # alternate boards sit 6 mm back
    g.box(W + 0.2, 0.14, 0.14, (0, 0.0, Z0 + H), col=RUST_P[1], b=0.0, jit=0.04)
    g.box(W + 0.2, 0.14, 0.14, (0, 0.0, Z0 - 0.14), col=RUST_P[0], b=0.0, jit=0.04)
    M = FRONT(0, -0.05, Z0 + H / 2)
    g.paint_poly([(-W / 2 + 0.15, 0.62), (W / 2 - 0.15, 0.62), (W / 2 - 0.15, 1.3), (-W / 2 + 0.15, 1.3)], M, SIGN_T, lift=0.003)        # a band along the top
    g.paint_text("BANANAVILLE", 0.36, M @ T(0, 0.78, 0), FADE_C, w=0.075)                   # lifts on automatic: a letter's strokes must not share a plane
    g.paint_text("OPENING", 0.62, M @ T(-0.55, -0.12, 0), SIGN_R, w=0.13)
    g.paint_text("SOON", 0.62, M @ T(0.9, -1.05, 0), SIGN_R, w=0.13)
    wm = M @ T(-2.0, -0.82, 0)                                # a little wheel, bottom left
    g.paint_line([(cos(radians(k * 30)) * 0.42, sin(radians(k * 30)) * 0.42) for k in range(12)], 0.06, wm, SIGN_T, closed=True, lift=0.003)
    for k in range(6):                                        # spokes from the hub's edge: they never cross
        g.paint_line([(cos(radians(k * 60)) * 0.07, sin(radians(k * 60)) * 0.07), (cos(radians(k * 60)) * 0.4, sin(radians(k * 60)) * 0.4)], 0.035, wm, SIGN_T, lift=0.0066)
    g.paint_poly(circle(0.09, 8), wm, SIGN_T, lift=0.0102)
    a.label("billboard_label", M @ T(0, 0, 0.024), W - 0.2, H - 0.2, col=FADE_C)
    return a


def build():
    brass_plate("story_brass_plate", 301)
    paperweight("story_paperweight", 302)
    ferris("landmark_ferris", 303)
    billboard("landmark_billboard", 304)


REVIEW = dict(cols=4, cell=14.0, dist=70)
