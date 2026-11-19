"""Foreman Knucklebark's props (research/look/boss/ASSETS_NEEDED.md "Props", on lead/merge-boss). Group `boss`,
public/models/build/boss.glb. The Foreman's kit is one family: dark green steel and rails, amber paint.

  molasses_drum         a green steel drum, 1.05 u, MOLASSES stencilled twice round it in amber. `lid` is the dented
                        lid on its own node (origin at its centre): pop it, or swap the whole drum for the burst one.
  molasses_drum_burst   the same drum burst flat: the bottom as a pan of molasses, the wall torn into four staves
                        thrown outward round it (two green side up with what is left of the stencil, two molasses side
                        up), pools between them, the lid lying on one. Nothing over 0.4 u: it has no collider and the
                        Foreman stands in it for the phase-3 roar. Same origin: swap in place. (The puddle is the game's.)
  crate_thrown          the crate he throws: pale planks, green posts and battens, FRAGILE and an amber drop. Shut and
                        nailed. Point `center` is the middle of the box, to spin it about.
  crate_thrown_cracked  the same crate after it lands: the lid stove in, a board sprung, a post split, straw showing.
  crate_debris          what is left when he charges through one: seven broken boards and a post in a splayed heap,
                        each its own node `piece0..7` (origin at its own middle) over a little static straw.
  sandbags_burst        the `sandbags` line after his charge: slumped, split, the sand run out, nothing over 0.45 u.
  walkie_talkie         for the `radio` clip's right hand. Origin at the middle of the grip; the aerial points up
                        (three.js +y), the speaker faces three.js +z. Hand-socket axes: +y the thumb side, +z the barrel.
  foreman_ledger        the tally book he drops: brown boards, a rubber band, a pencil under it. Lies flat, origin
                        under its middle.
"""
from kit import *
from g_camp import BAG

G = "boss"
Geo.LIFT_STEP = 0.0026
DRUM, DRUM_D, DRUM_L = "#3f7049", "#2f5638", "#4c8257"
AMBER, AMBER_L = "#f0a52e", "#ffc65a"
MOL, MOL_D, MOL_L = "#b5650f", "#8a4a12", "#d98a2a"       # molasses: the game's puddle is #a2560f
PLANK = ["#d3b27e", "#c9a672", "#dcbd8b", "#c4a06c"]
STRAW = ["#e3cc8c", "#d9bf7a", "#ecd79a"]
SPILL = ["#e9b962", "#dcab52"]                           # the sand out of the bags: more golden than the cloth
RD, HD, ND = 0.42, 1.05, 18                               # the drum


def _wrap(g, text, k0, zc, h, col, w, n=ND, R=RD):
    """stencil a string round a lathe, one letter to a facet from facet k0 (read from outside, left to right)"""
    ap, da = R * cos(pi / n), 360.0 / n
    for i, ch in enumerate(text):
        if ch != " ":
            g.paint_text(ch, h, T(rz=(k0 + i + 0.5) * da + 90) @ FRONT(0, -ap, zc), col, w=w)


def _lid(g, M):
    """the drum's lid: a pressed disc with a dent off centre and two bungs; local origin at its centre, 3.5 cm thick"""
    R = RD - 0.04
    dent = lambda v: Vector((v.x, v.y, v.z - (0.045 * 2.718 ** (-((v.x - 0.09) ** 2 + (v.y + 0.07) ** 2) / 0.02) if v.z > 0 else 0.0)))
    with g.at(M):
        g.lathe([(0.0, -0.0175), (R, -0.0175), (R + 0.005, 0.0175), (0.27, 0.0175), (0.14, 0.0175), (0.0, 0.0175)], col={0: DRUM_D, 1: DRUM_D, 2: DRUM_D}, n=ND, jit=0.03, smooth=40, warp=dent,
                tags=[0, 0, 0, 0, 0])
        g.cyl(0.055, 0.035, (-0.19, 0.12, 0.012), col=STEEL_D, n=6, b=0.0, jit=0.03)
        g.cyl(0.03, 0.03, (0.2, 0.16, 0.012), col=STEEL_D, n=5, b=0.0, jit=0.03)


def molasses_drum(name, seed):
    a = Asset(name, G, footprint=0.5, blocksMove=True, blocksShot=True, seed=seed, ao_dist=0.9)
    g = a.mesh()
    R, H = RD, HD
    prof = [(R - 0.03, 0.0), (R, 0.03), (R, 0.33), (R + 0.025, 0.36), (R, 0.39), (R, 0.69), (R + 0.025, 0.72), (R, 0.75), (R, H - 0.05), (R + 0.02, H - 0.03), (R + 0.02, H),
            (R - 0.02, H), (R - 0.03, H - 0.06)]
    g.lathe(prof, col=DRUM, n=ND, grad=(0.8, 1.06), cap1=False, smooth=50, jit=0.02)
    _wrap(g, "MOLASSES", 10, 0.54, 0.18, AMBER, 0.032)
    _wrap(g, "MOLASSES", 1, 0.54, 0.18, AMBER, 0.032)
    ap, da = R * cos(pi / ND), 360.0 / ND
    for k, (dx, ln) in ((12, (0.02, 0.2)), (15, (-0.03, 0.13)), (4, (0.0, 0.17))):         # molasses run down from the rim
        g.paint_line([(dx, 0.115), (dx + 0.012, 0.03), (dx, 0.115 - ln)], 0.05, T(rz=(k + 0.5) * da + 90) @ FRONT(0, -ap, 0.885), MOL, taper=(1.1, 0.5))
    lid = a.part("lid", (0, 0, H - 0.045))
    _lid(lid, T(0, 0, H - 0.045))
    lid.ball(0.06, (-0.19, 0.12, H - 0.012), col=MOL_L, n=6, m=3, s=(1.5, 1.2, 0.3), z0=0.0, z1=1.0, jit=0.02)      # a sticky ring round the bung
    return a


# the burst drum's wall, torn into four staves and thrown flat round the bottom:
#   angle  length  half width  tilt (degrees, + lifts the far end)  face up  letters
STAVES = ((205.0, 0.74, 0.27, -5.0, "out", "MOLA"),
          (292.0, 0.6, 0.25, 19.0, "in", ""),             # this one leans on the bottom's rim: the highest thing here
          (22.0, 0.7, 0.28, -4.0, "out", "SSES"),
          (112.0, 0.66, 0.24, -6.0, "in", ""))


def _stave(g, r, th, L, hw, tilt, face, text):
    """one stave of the wall: hinged at the bottom's rim, lying outward along `th`, its far end torn"""
    TH = 0.022
    jag = [r.uniform(-0.07, 0.07) for _ in range(3)]
    far = [(L + jag[i], hw * 1.08 * (0.5 - 0.5 * i)) for i in range(3)]      # torn: three teeth across the far end
    poly = [(-0.03, -hw), (L * 0.55, -hw * 1.12), (L - 0.04, -hw * 1.02)] + far[::-1] + [(L - 0.02, hw * 1.04), (L * 0.5, hw * 1.1), (-0.03, hw)]
    top = DRUM if face == "out" else MOL_D                # outside up: the green paint. Inside up: coated in molasses
    with g.at(T(rz=th) @ T(RD + 0.01, 0, 0.05, 0, -tilt, 0)):      # butted into the pan's side, under its top
        g.emit(p_prism(poly, TH), {0: DRUM_D, 2: top}, None, jit=0.03, grad=(0.9, 1.06))
        for x in (L * 0.2, L * 0.78):                     # the two rolled hoops, flattened with it (clear of the paint, and prouder than it)
            g.box(0.05, hw * 2.06, 0.03, (x, 0, TH - 0.004), col=DRUM_L if face == "out" else MOL, b=0.0, jit=0.03)
        for i, ch in enumerate(text):                     # what is left of the stencil, a letter to a facet as on the drum
            g.paint_text(ch, 0.15, T(L * 0.49, (1.5 - i) * hw * 0.48, TH, 0, 0, -90), AMBER, w=0.03)


def molasses_drum_burst(name, seed):
    """flat on the ground (he stands in it for the phase-3 roar, and it has no collider): nothing over 0.4 u"""
    a = Asset(name, G, footprint=1.2, blocksMove=False, blocksShot=False, seed=seed, ao_dist=0.6)
    g, r = a.mesh(), a.rng
    R = RD
    g.cyl(R - 0.01, 0.09, (0, 0, 0), col=DRUM_D, n=ND, b=0.0, jit=0.02)                         # the bottom, a shallow pan now
    g.lathe([(R - 0.04, 0.07), (R - 0.07, 0.125), (0.2, 0.165), (0.0, 0.175)], col=MOL, n=ND, cap0=False, jit=0.02, smooth=70, grad=(0.9, 1.2))   # what is left in it
    for st in STAVES:
        _stave(g, r, *st)
    # the molasses, out between the staves (the game lays its own wide puddle under all of this): the long tongue
    # runs west-south-west as the old split did
    #        angle  out   long  wide  high  turn
    pools = ((248.0, 0.7, 0.5, 0.27, 0.075, 0), (243.0, 1.2, 0.36, 0.26, 0.05, 25), (337.0, 0.68, 0.36, 0.25, 0.06, 15),
             (66.0, 0.76, 0.46, 0.3, 0.065, -10), (158.0, 0.68, 0.38, 0.25, 0.06, 30))
    for i, (ang, d, sx, sy, hz, turn) in enumerate(pools):
        ux, uy = cos(radians(ang)), sin(radians(ang))
        g.ball(1.0, (ux * d, uy * d, -0.012 - 0.002 * i), (0, 0, ang + turn), col=MOL if i % 2 == 0 else MOL_L, n=8, m=3, s=(sx, sy, hz), z0=0.0, z1=1.0, jit=0.02, smooth=70,
               grad=(0.88, 1.22))
    # the lid, blown off: flat on the north-east pool, one edge sunk in it
    _lid(g, T(rz=66.0) @ T(0.98, 0.05, 0.09, 4, -7, 40))
    return a


# ---------------------------------------------------------------- the crate he throws
CW, CD, CH = 1.2, 0.95, 0.82


def _drop(g, M, s, col=AMBER, lift=None):
    """the molasses mark: an amber drop, s high"""
    pts = [(0.0, 0.5 * s)] + [(cos(radians(a_)) * 0.3 * s, -0.2 * s + sin(radians(a_)) * 0.3 * s) for a_ in range(20, -201, -44)]
    g.paint_poly(pts, M, col, lift=lift)


def _crate(a, cracked):
    g, r = a.mesh(), a.rng
    w, d, h, t, post = CW, CD, CH, 0.06, 0.13
    g.box(w - 2 * t + 0.01, d - 2 * t + 0.01, h - (0.36 if cracked else 0.05), (0, 0, 0.02), col="#2b1f17", b=0.0, jit=0)       # the dark inside: lower in the cracked one, the hole shows into it
    rows = 3
    ph = (h - 0.04) / rows
    for i in range(rows):
        z = 0.03 + ph * (i + 0.5)
        for sy in (-1, 1):
            sprung = cracked and sy == -1 and i == 2      # the top board of the front has sprung at one end
            p0, p1 = Vector((-w / 2 + 0.075, sy * (d / 2 - t / 2), z)), Vector((w / 2 - 0.075, sy * (d / 2 - t / 2), z))
            if sprung:
                p1 += Vector((-0.05, -0.2, 0.09))
            plank(g, p0, p1, ph - 0.025, t, wob=0.0, roll=90, pal=PLANK, b=0.0)
            plank(g, (sy * (w / 2 - t / 2), -d / 2 + 0.05, z), (sy * (w / 2 - t / 2), d / 2 - 0.05, z), t, ph - 0.025, wob=0.0, pal=PLANK, b=0.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            split = cracked and (sx, sy) == (1, -1)
            g.box(post, post, h + 0.012 - (0.2 if split else 0), (sx * (w / 2 - post / 2 + 0.03), sy * (d / 2 - post / 2 + 0.03), 0), col=DRUM, b=0.025, jit=0.04, grad=(0.86, 1.05))
            if split:                                     # the top of this post has broken away and leans out
                g.box(post, post, 0.3, (sx * (w / 2 - post / 2 + 0.05), sy * (d / 2 - post / 2 + 0.06), h - 0.24), (-14, 12, 0), col=DRUM_L, b=0.025, jit=0.04)
    for sx in (-1, 1):                                    # two skids under it
        g.box(0.14, d - 0.1, 0.05, (sx * (w / 2 - 0.25), 0, -0.01), col=DRUM_D, b=0.0, jit=0.04)
    # the lid: three boards along x under two green battens
    n = 3
    pw = (d - 0.02) / n
    for i in range(n):
        y = -d / 2 + 0.01 + pw * (i + 0.5)
        if cracked and i == 1:                            # the middle board is stove in: two halves hinged down into the box
            for sx in (-1, 1):
                plank(g, (sx * (w / 2 - 0.01), y, h + 0.02), (sx * 0.06, y + sx * 0.03, h - 0.2), pw - 0.02, 0.055, wob=0.0, roll=0, pal=PLANK)
        else:
            plank(g, (-w / 2 + 0.01, y, h + 0.02), (w / 2 - 0.01, y, h + 0.02), pw - 0.02, 0.055, wob=0.0, roll=0, pal=PLANK)
    for sx in (-1, 1):
        if cracked and sx == 1:                           # one batten snapped at the hole: two stubs
            for sy in (-1, 1):
                g.box(0.13, 0.3, 0.045, (sx * (w / 2 - 0.3), sy * (d / 2 - 0.17), h + 0.043), (sy * 7, 0, sy * 5), col=DRUM, b=0.015, jit=0.04)
        else:
            g.box(0.13, d - 0.04, 0.045, (sx * (w / 2 - 0.3), 0, h + 0.043), col=DRUM, b=0.015, jit=0.04)
    for M_ in (FRONT(0, -d / 2, 0.03 + ph * 1.5), BACK(0, d / 2, 0.03 + ph * 1.5)):
        g.paint_text("FRAGILE", 0.12, M_ @ T(0.09, -0.06, 0), DRUM_D, w=0.026)
        _drop(g, M_ @ T(-0.4, 0, 0), 0.19)
    if not cracked:
        _drop(g, TOP(0, 0, h + 0.0475), 0.34, lift=0.004)
    else:
        g.box(w - 2 * t - 0.04, d - 2 * t - 0.04, 0.1, (0, 0, h - 0.42), col="#a8843a", b=0.0, jit=0.03)                       # the packing straw, and wisps of it up through the hole
        for (x, y, rz, L) in ((-0.12, 0.02, 20, 0.62), (0.16, -0.04, -35, 0.56), (0.02, 0.08, 80, 0.5), (-0.2, -0.1, 130, 0.46), (0.22, 0.1, 200, 0.4)):
            g.box(L, 0.07, 0.05, (x, y, h - 0.34), (r.uniform(-12, 12), r.uniform(-40, -24), rz), col=pick(r, ["#e9c453", "#dcb646", "#f0cf63"]), b=0.0, jit=0.04)
        M_ = FRONT(0, -d / 2, 0.03 + ph * 0.5)
        g.paint_crack([(-0.3, 0.1), (-0.18, 0.0), (-0.22, -0.08), (-0.05, -0.11)], 0.03, M_)
        g.paint_crack([(0.5, 0.11), (0.38, 0.03), (0.42, -0.06)], 0.028, M_)
    a.point("center", (0, 0, h / 2))


def crate_thrown(name, seed, cracked=False):
    a = Asset(name, G, footprint=0.7, blocksMove=True, blocksShot=True, seed=seed)
    _crate(a, cracked)
    return a


def crate_debris(name, seed):
    """a splayed heap: every board lies across the middle of the pile, so each one touches the others"""
    a = Asset(name, G, footprint=1.2, blocksMove=False, blocksShot=False, seed=seed, ao_dist=0.6)
    g, r = a.mesh(), a.rng
    for k, (x, y, rz, L) in enumerate(((0.1, 0.05, 15, 0.7), (-0.15, 0.1, 100, 0.6), (0.05, -0.15, 60, 0.55), (-0.05, 0.0, 140, 0.65))):   # the straw it was packed with
        g.box(L, 0.08, 0.04, (x, y, -0.034 + 0.005 * k), (3 * (k - 1.5), 2.5 * (1.5 - k), rz), col=pick(r, STRAW), b=0.0, jit=0.04)     # each wisp on its own level

    def board(L, wd, jag, col, th=0.055):
        """a broken board along +x from its sound end: a split, toothed break at the far end"""
        k = len(jag)
        pts = [(0.0, -wd / 2), (L, -wd / 2)] + [(L + jag[i], -wd / 2 + wd * (i + 1) / (k + 1)) for i in range(k)] + [(L, wd / 2), (0.0, wd / 2)]
        return p_prism(pts, th), col

    #        length width  break teeth          colour     centre x, y    angle  tilt  roll  level
    specs = [(0.95, 0.24, (0.1, -0.06, 0.12), PLANK[0], 0.0, 0.0, 10, 3, 0, 0),
             (0.7, 0.24, (-0.05, 0.11), PLANK[2], 0.45, 0.25, 100, -6, 4, 1),
             (0.85, 0.24, (0.12, -0.04, 0.07), PLANK[1], -0.4, 0.17, 60, 5, -5, 2),
             (0.7, 0.27, (0.08, -0.07), PLANK[3], 0.1, -0.36, 285, -4, 6, 1),
             (0.9, 0.24, (-0.06, 0.1, -0.03), PLANK[0], -0.12, 0.55, 200, 6, 3, 3),
             (0.55, 0.27, (0.1, 0.02), PLANK[2], 0.66, -0.06, 40, -7, -4, 2),
             (0.75, 0.13, (0.07,), DRUM, -0.1, 0.1, 135, 9, 0, 4)]            # a green batten, on top
    for i, (L, wd, jag, col, cx, cy, ang, tilt, roll, lev) in enumerate(specs):
        ch = a.chunk()
        prim, c = board(L, wd, jag, col)
        ch.emit(prim, c, T(cx, cy, 0.0 + 0.042 * lev, roll, tilt, ang) @ T(-L / 2, 0, 0), jit=0.05)
        a.adopt("piece%d" % i, ch)
    ch = a.chunk()                                         # the split corner post, lying across two boards
    ch.box(0.13, 0.13, 0.62, (0.5, 0.52, 0.14), (0, 84, 235), col=DRUM_L, b=0.02, jit=0.04)
    a.adopt("piece7", ch)
    return a


# ---------------------------------------------------------------- the sandbag line, burst
def _bag(g, r, M, L=0.67, W=0.36, Hh=0.25, col=None):
    """one bag (g_camp.sandbag's pillow) under any matrix: a burst line needs them rolled and tipped"""
    col = col or pick(r, BAG)
    k1, k2 = r.uniform(4, 7), r.uniform(0, 3)
    with g.at(M):
        g.emit(p_sphere(1.0, 8, 4), col, T(0, 0, Hh * 0.5) @ Matrix.Diagonal((L / 2, W / 2, Hh / 2 * 1.25, 1)), warp=lambda v: Vector((v.x, v.y * (1 + 0.1 * sin(v.x * k1 + k2)), max(-0.82, min(0.82, v.z)))), grad=(0.8, 1.05), smooth=70, jit=0.05)
        g.box(0.07, W * 0.42, Hh * 0.42, (L / 2 - 0.01, 0, Hh * 0.28), col=shade(col, 0.82 if Hh > 0.2 else 0.5), b=0.0)     # a flat bag is a split one: its mouth gapes dark


def sandbags_burst(name, seed, L=2.7):
    a = Asset(name, G, footprint=1.3, blocksMove=False, blocksShot=False, seed=seed, ao_dist=0.7)
    g, r = a.mesh(), a.rng
    # the bottom course, shoved out of line; the bags that were on top, rolled off forward; two split flat
    for k, (x, y, rz, hh, wd) in enumerate(((-1.02, 0.04, 8, 0.25, 0.36), (-0.4, -0.06, -14, 0.25, 0.36), (0.22, 0.1, 22, 0.14, 0.44), (0.86, -0.02, -9, 0.25, 0.36))):
        _bag(g, r, T(x, y, -0.03 - 0.006 * k, 0, 0, rz), Hh=hh, W=wd)
    _bag(g, r, T(-0.72, -0.14, 0.12, 14, -6, 28))
    _bag(g, r, T(0.56, -0.2, 0.1, -16, 8, -32))
    _bag(g, r, T(-0.05, -0.62, -0.054, 0, 0, 62))
    _bag(g, r, T(1.1, -0.58, -0.06, 0, 0, -48), Hh=0.13, W=0.46)
    _bag(g, r, T(-1.16, -0.52, -0.066, 0, 0, 115), Hh=0.22)
    for i, (x, y, sx, sy, hz, rz) in enumerate(((0.2, -0.3, 0.62, 0.46, 0.2, 20), (1.0, -0.9, 0.5, 0.36, 0.13, -30), (-0.5, -0.36, 0.42, 0.3, 0.12, 60), (0.55, 0.3, 0.4, 0.3, 0.11, 0))):   # the sand that ran out (the mounds' undersides sit well below the bags')
        g.ball(1.0, (x, y, -0.09 - 0.01 * i), (0, 0, rz), col=SPILL[i % 2], n=8, m=3, s=(sx, sy, hz + 0.08), z0=0.0, z1=1.0, jit=0.02, hl=1.0, grad=(0.94, 1.05), smooth=70)
    g.pole((-0.2, -0.86, 0.1), (0.78, -0.42, 0.26), 0.03, pick(r, WOOD), n=5, b=0.0)                       # the shovel, flat across the heap
    g.box(0.2, 0.26, 0.03, (-0.3, -0.905, 0.07), (4, -6, 24), col=STEEL_D, b=0.0)
    return a


# ---------------------------------------------------------------- the radio and the tally book
def walkie_talkie(name, seed):
    a = Asset(name, G, footprint=0.15, seed=seed, ground=False, ao_dist=0.25, ao_min=0.6)
    g = a.mesh()
    BODY, BODY_D = "#3a5a40", "#263b2b"
    g.box(0.2, 0.11, 0.36, (0, 0, -0.18), col=BODY, b=0.025, jit=0.02, grad=(0.88, 1.05))
    g.box(0.15, 0.02, 0.13, (0, -0.059, 0.02), col=BODY_D, b=0.0, jit=0)                                    # the speaker
    M = FRONT(0, -0.069, 0.085)
    for k in range(4):
        g.paint_line([(-0.055, 0.04 - 0.027 * k), (0.055, 0.04 - 0.027 * k)], 0.012, M, AMBER, lift=0.003)
    g.paint_poly([(-0.07, -0.07), (0.07, -0.07), (0.07, 0.03), (-0.07, 0.03)], FRONT(0, -0.055, -0.1), CREAM, lift=0.004)   # a label, two lines on it
    for k in range(2):
        g.paint_line([(-0.05, 0.005 - 0.03 * k), (0.03 + 0.02 * k, 0.005 - 0.03 * k)], 0.01, FRONT(0, -0.055, -0.1), BODY_D, lift=0.0075)
    g.box(0.03, 0.06, 0.11, (-0.105, 0, -0.01), col=RED, b=0.01, jit=0.02)                                  # push to talk
    g.box(0.07, 0.022, 0.2, (0, 0.062, -0.12), col=STEEL_D, b=0.0, jit=0.02)                                # the belt clip
    g.pole((0.055, 0.01, 0.17), (0.055, 0.01, 0.45), 0.024, DARK, n=6, r2=0.017, b=0.0)                     # the aerial
    g.ball(0.032, (0.055, 0.01, 0.46), col=AMBER, n=6, m=3, jit=0.02)
    g.cyl(0.032, 0.04, (-0.05, 0.0, 0.175), col=AMBER, n=6, b=0.0, jit=0.02)                                # the channel knob
    g.ball(0.014, (0.07, -0.056, 0.155), col=RED, n=5, m=2, jit=0)
    return a


def foreman_ledger(name, seed):
    a = Asset(name, G, footprint=0.3, seed=seed, ao_dist=0.25, ao_min=0.6)
    g = a.mesh()
    W, D, TH = 0.42, 0.56, 0.085
    LEATHER, SPINE = "#8f5c34", "#5e3b1c"
    g.box(W, D, 0.014, (0, 0, 0), col=LEATHER, b=0.005, jit=0.03)                                           # the boards
    g.box(W, D, 0.014, (0, 0, TH - 0.014), col=LEATHER, b=0.005, jit=0.03)
    g.box(W - 0.035, D - 0.03, TH - 0.02, (0.012, 0, 0.01), col=PAPER, b=0.0, jit=0.02)                     # the pages
    g.box(0.03, D + 0.012, TH + 0.008, (-W / 2 + 0.008, 0, -0.004), col=SPINE, b=0.0, jit=0.03)             # the spine, 4 mm proud of the boards all round
    M = TOP(0, 0, TH)
    for sy in (-1, 1):                                    # brass corners on the fore edge
        g.paint_poly([(W / 2, sy * D / 2), (W / 2 - 0.075, sy * D / 2), (W / 2, sy * (D / 2 - 0.075))], M, GOLD_D, lift=0.003)
    g.paint_poly([(-0.14, 0.07), (0.16, 0.07), (0.16, 0.19), (-0.14, 0.19)], M, CREAM, lift=0.003)          # the label: TALLY, and a pencil tick
    g.paint_text("TALLY", 0.045, M @ T(-0.03, 0.107, 0), SPINE, w=0.01)
    g.paint_line([(0.092, 0.126), (0.107, 0.106), (0.136, 0.162)], 0.009, M, "#3a3f46", lift=0.0102)
    g.box(W + 0.03, 0.028, TH + 0.014, (0, -0.1, -0.007), col=RED, b=0.0, jit=0.02)                         # the rubber band
    g.box(0.06, 0.022, 0.03, (-0.0145, -0.1, TH + 0.004), col=RED, b=0.0, jit=0.02)                         # ... where it rides over the pencil
    p0, p1 = Vector((-0.11, -0.2, TH + 0.017)), Vector((0.1, 0.02, TH + 0.017))                             # the pencil, under the band
    dv = (p1 - p0).normalized()
    g.pole(p0, p1, 0.013, BANANA, n=6, b=0.0, jit=0.02)
    g.pole(p0 - dv * 0.03, p0 + dv * 0.002, 0.0135, "#e58a8a", n=6, b=0.0, jit=0.02)
    g.emit(p_lathe([(0.0125, 0.0), (0.004, 0.03), (0.0, 0.034)], 6, cap0=False), {0: WOOD_PALE[0]}, along(p1 - dv * 0.002, p1 + dv), jit=0.02)
    return a


def build():
    molasses_drum("molasses_drum", 401)
    molasses_drum_burst("molasses_drum_burst", 402)
    crate_thrown("crate_thrown", 403)
    crate_thrown("crate_thrown_cracked", 403, cracked=True)
    crate_debris("crate_debris", 404)
    sandbags_burst("sandbags_burst", 405)
    walkie_talkie("walkie_talkie", 406)
    foreman_ledger("foreman_ledger", 407)


REVIEW = dict(cols=4, cell=3.2, dist=24)
