"""Item models for the story bible's plants (research/story/PLANT_MODELS.md, "Also wanted"): the Warden's crate, the
empty bottle, the bottle with a note in it, the laminated voucher.

public/models/items/<id>.glb is the ground model and public/icons/<id>.png the icon. `warden_crate` and `empty_bottle`
are loot ids. `bottle_note` stands for the three tide-line notes (note_bottle_80..82) and `voucher` for
note_alien_voucher: loot/ground.ts and ui/itemicon.ts alias them.

The crate's stencil is geometry (the item kit has no textures): TO: THE WARDEN and WEEKLY on the front, 36 KG on the
lid, a this-way-up arrow on each end, and three lines of an older pencil address showing under the stencil.
"""
import math
import os
import sys

from kit import Model, ball, circle_pts, lathe, mix, plate, rbox, rcyl, rrect_pts, tube

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "blender", "build"))
from lib import text_paths  # noqa: E402  (the kit's stroke font)

WOODC, WOOD_LO, WOOD_DK = "#b98a52", "#8f6638", "#6e4b2e"
STENCIL, PENCIL, PAPERC = "#2a2420", "#9c8a68", "#f2ead8"
GLASS, GLASS_HI, CORKC = "#3f8f5c", "#6fc08a", "#b8935a"


def _ribbon(pts, w):
    """a closed outline round an open polyline, w wide (mitred)"""
    L, R = [], []
    for i, p in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        d0 = (p[0] - a[0], p[1] - a[1]) if i > 0 else (b[0] - p[0], b[1] - p[1])
        d1 = (b[0] - p[0], b[1] - p[1]) if i < len(pts) - 1 else d0
        n = []
        for d in (d0, d1):
            ln = math.hypot(*d) or 1.0
            n.append((-d[1] / ln, d[0] / ln))
        bx, by = n[0][0] + n[1][0], n[0][1] + n[1][1]
        bl = math.hypot(bx, by) or 1.0
        bx, by = bx / bl, by / bl
        k = (w / 2) / max(0.5, bx * n[0][0] + by * n[0][1])
        L.append((p[0] + bx * k, p[1] + by * k)); R.append((p[0] - bx * k, p[1] - by * k))
    return L + R[::-1]


def _stencil(m, text, h, place, color=STENCIL, w=None):
    """stroke text as plates let into a face. place(part) puts a part authored in the XY plane (text along +x, up +y,
    its middle on z = 0) so that z = 0 lies 1 mm outside the face. A letter's strokes cross, and crossing plates on one
    plane z-fight: each stroke is 2.5 mm thicker than the last (three steps, front and back), so no two that touch
    share a plane, and every one is rooted 2 mm or more inside the face."""
    paths, width = text_paths(text, h)
    k = 0
    for st in paths:
        st = [q for i, q in enumerate(st) if i == 0 or math.hypot(q[0] - st[i - 1][0], q[1] - st[i - 1][1]) > 1e-6]
        if len(st) >= 2:
            m.add(place(plate(_ribbon(st, w or h * 0.16), h=0.006 + 0.005 * (k % 3))), color)
            k += 1
    return width


def warden_crate():
    """The Warden's Crate: 0.6 x 0.45 x 0.45, 36 kg, addressed to nobody in particular"""
    m = Model("warden_crate", "The Warden's Crate")
    W, D, H = 0.6, 0.45, 0.45
    m.add(rbox(W, D, H, 0.01, 1).grad(WOOD_LO, WOODC, axis=2).at(0, 0, H / 2))
    for sx in (-1, 1):                                       # corner cleats and a rope handle on each end
        for sy in (-1, 1):
            m.add(rbox(0.05, 0.05, H + 0.012, 0.004, 1).at(sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), H / 2), WOOD_DK)
        arc = [(sx * (W / 2 + 0.004 + 0.05 * math.sin(math.radians(a))), 0.1 * math.cos(math.radians(a)), H * 0.62 - 0.02 * math.sin(math.radians(a))) for a in range(0, 181, 45)]
        m.add(tube(arc, 0.011, 4, cap="round"), "#cdbf9c")
        # this way up: an arrow on each end
        m.add(plate([(-0.03, -0.07), (0.03, -0.07), (0.03, 0.0), (0.07, 0.0), (0.0, 0.08), (-0.07, 0.0), (-0.03, 0.0)], h=0.004).rot(rx=90).rot(rz=sx * 90).at(sx * (W / 2 + 0.002), -0.12 * sx, H * 0.3), STENCIL)
    m.add(rbox(W + 0.02, D + 0.02, 0.03, 0.006, 1).at(0, 0, H + 0.006), mix(WOODC, "#ffffff", 0.12))            # the lid
    front = lambda dz: (lambda p: p.rot(rx=90).at(0, -D / 2 - 0.001, dz))
    for k, (x0, x1, y) in enumerate(((-0.24, 0.2, 0.395), (-0.22, 0.12, 0.372), (-0.2, 0.16, 0.214))):             # the older address, in pencil, under the stencil
        m.add(plate(_ribbon([(x0, y), ((x0 + x1) / 2, y + 0.006), (x1, y - 0.004)], 0.007), h=0.011).rot(rx=90).at(0, -D / 2 + 0.004, 0), PENCIL)        # 1.5 mm proud; front and back each 2.5 mm from any stencil plane
    _stencil(m, "TO: THE WARDEN", 0.037, front(0.328))          # 0.49 wide: inside the cleats
    _stencil(m, "WEEKLY", 0.05, front(0.2))
    _stencil(m, "36 KG", 0.06, lambda p: p.at(0, -0.03, H + 0.022))
    m.icon_rot = (0, 0, 18)
    m.size_class = 0.9
    return m


def _bottle(seg=10, s=1.0, rings=()):
    """rings: extra heights on the straight wall, so a band of it can be painted"""
    return lathe([(0, 0), (0.036 * s, 0), (0.04 * s, 0.012 * s)] + [(0.04 * s, z) for z in rings] + [(0.04 * s, 0.17 * s), (0.017 * s, 0.235 * s), (0.015 * s, 0.283 * s), (0.02 * s, 0.288 * s), (0.02 * s, 0.298 * s), (0, 0.298 * s)], seg, sharp=50)


def empty_bottle():
    """Empty Bottle: corked green glass, 0.08 across and 0.33 tall. Barney calls it a postal service."""
    m = Model("empty_bottle", "Empty Bottle")
    m.add(_bottle().grad(GLASS, GLASS_HI, axis=2, power=2.0), mat="gloss")
    m.add(rcyl(0.0135, 0.034, 0.003, 8).at(0, 0, 0.288), CORKC)
    m.add(rbox(0.004, 0.05, 0.085, 0.001, 1).at(0.0395, 0, 0.1), mix(GLASS_HI, "#ffffff", 0.5), "gloss")           # a highlight down the shoulder
    m.icon_rot = (0, 24, 20)
    return m


def bottle_note():
    """A bottle with a quarterly return in it: corked, lying on the tide line, the rolled paper showing through the
    glass, a strand of weed on it"""
    m = Model("bottle_note", "Bottle with a Note")
    lay = lambda p: p.rot(ry=90).rot(rz=24).at(0, 0, 0.04)
    b = _bottle(rings=(0.034, 0.036, 0.154, 0.156))
    b.paint(lambda p: mix(PAPERC, GLASS, 0.3) if 0.035 < p.z < 0.155 and math.hypot(p.x, p.y) > 0.03 else mix(GLASS, GLASS_HI, max(0.0, min(1.0, p.z / 0.3)) ** 2))
    m.add(lay(b), mat="gloss")
    for z in (0.036, 0.154):                                 # the ends of the roll
        m.add(lay(lathe([(0.0405, z - 0.004), (0.0415, z), (0.0405, z + 0.004)], 10)), mix(PAPERC, GLASS, 0.2), "gloss")
    m.add(lay(rcyl(0.0135, 0.034, 0.003, 8).at(0, 0, 0.288)), CORKC)
    m.add(lay(lathe([(0.0155, 0.262), (0.019, 0.266), (0.0155, 0.27)], 8)), "#b23426", "gloss")                     # a seal of red wax
    weed = [(0.02 + 0.03 * k, -0.02 + 0.035 * math.sin(k * 1.3), 0.078 + 0.004 * math.cos(k * 2.0)) for k in range(5)]
    m.add(tube(weed, 0.006, 4, cap="round", squash=(1.0, 0.4)).rot(rz=24), "#4f8a4a")
    m.icon_rot = (0, 0, 10)
    return m


def voucher():
    """Laminated Voucher: a card, 0.15 x 0.10, sealed in plastic"""
    m = Model("voucher", "Laminated Voucher")
    m.add(plate(rrect_pts(0.162, 0.112, 0.012, 2), h=0.003).at(0, 0, 0.0015), "#bfe6f2", "gloss")                  # the laminate
    m.add(plate(rrect_pts(0.15, 0.1, 0.008, 2), h=0.004).at(0, 0, 0.005), PAPERC, "satin")
    m.add(plate([(-0.07, 0.016), (0.07, 0.016), (0.07, 0.044), (-0.07, 0.044)], h=0.003).at(0, 0, 0.0085), "#3f9a94", "satin")
    m.add(plate(circle_pts(0.017, 10, -0.045, -0.014), h=0.003).at(0, 0, 0.0085), "#f2c23a", "satin")
    for k in range(3):
        m.add(plate([(-0.018, -0.004 - k * 0.014), (0.062 - 0.02 * (k == 2), -0.004 - k * 0.014), (0.062 - 0.02 * (k == 2), 0.002 - k * 0.014), (-0.018, 0.002 - k * 0.014)], h=0.003).at(0, 0, 0.0085), "#8f8676")
    m.icon_rot = (58, 0, 18)
    return m


ALL = [warden_crate, empty_bottle, bottle_note, voucher]
