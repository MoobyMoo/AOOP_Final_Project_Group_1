"""The ammo calibers after the .45 box (models_loot.ammo): rifle, shell, sniper and plasma.

Ids are the caliber ids in src/game/combat/calibers.ts, so no alias is needed: public/icons/<id>.png is the icon and
public/models/items/<id>.glb the ground model. Each caliber has its own silhouette and its own colour, so a stack is
told apart at 58 px without reading the label: .45 is a green box of stubby rounds, rifle a tall fence of brass on a
steel clip, shells are fat red tubes with brass heads, sniper rounds are three long blue-tipped rounds on a cardboard
sleeve, plasma is the Zapper's red, cream and glowing cyan.
"""
from kit import Model, lathe, lin, rbox
from models_loot import BRASS, CREAM, GOLD, RED, STEEL_LO

COPPER, BRASS_LO = "#c97b4a", "#b07a2a"
BLUE_TIP = "#3f9fe8"
ICON_FILL = 0.84                                        # small props, but a stack has to fill its cell
CYAN, CYAN_HI = "#19c8e6", "#5ff2f2"


def _round(r, length, tip, seg=8):
    """A bottlenecked rifle round standing on z=0: brass case with a rim groove, a shoulder, a pointed bullet."""
    c = length * 0.58                                   # the case ends here, the neck runs to n
    n = length * 0.68
    prof = [(0, 0), (r, 0), (r, c * 0.07), (r * 0.84, c * 0.11), (r, c * 0.18), (r, c * 0.86), (r * 0.66, c),
            (r * 0.66, n), (r * 0.6, n + 0.0005), (r * 0.46, n + (length - n) * 0.55), (0, length)]
    p = lathe(prof, seg, sharp=45)
    p.paint(lambda v: lin(BRASS_LO) if v.z < c * 0.12 else lin(BRASS) if v.z <= n + 1e-6 else lin(tip))
    return p


def _shell(m, r, length, place, seg=10):
    """Add a shotgun shell (standing on z=0 before `place` moves it): a tall brass head with a rim, a red hull, a
    folded crimp on top. The head is its own metal part."""
    h = length * 0.36
    head = lathe([(0, 0), (r * 1.12, 0), (r * 1.12, h * 0.16), (r * 1.02, h * 0.22), (r * 1.02, h), (0, h)], seg, sharp=45)
    head.grad(BRASS_LO, BRASS, axis=2)
    hull = lathe([(0, h - 0.002), (r * 0.97, h - 0.002), (r * 0.97, length - 0.003), (r * 0.8, length), (r * 0.3, length - 0.0035),
                  (0, length - 0.0035)], seg, sharp=45)
    hull.paint(lambda v: lin("#f0473d") if v.z < length - 0.004 else lin("#a8241f"))
    m.add(place(head), mat="metal")
    m.add(place(hull), mat="satin")


def _cell(r, h, seg=10):
    """A plasma cell standing on z=0: red caps with a cream collar each, a gold contact. The lit core is its own part."""
    cap, col = h * 0.2, h * 0.27
    prof = [(0, 0), (r * 0.8, 0), (r, 0.004), (r, cap), (r * 1.06, cap + 0.0005), (r * 1.06, col), (r * 0.8, col + 0.0005),
            (r * 0.8, h - col - 0.0005), (r * 1.06, h - col), (r * 1.06, h - cap - 0.0005), (r, h - cap),
            (r, h - 0.004), (r * 0.8, h), (r * 0.28, h), (r * 0.28, h + 0.005), (0, h + 0.005)]
    p = lathe(prof, seg, sharp=45)
    p.paint(lambda v: lin(GOLD) if v.z > h + 1e-4 else lin(CREAM) if cap < v.z < h - cap else lin(RED))
    return p


def _core(r, h, seg=10):
    """The lit core between a plasma cell's two collars."""
    z0, z1 = h * 0.25, h * 0.75
    core = lathe([(0, z0), (r * 0.9, z0), (r * 0.94, z0 + 0.003), (r * 0.94, z1 - 0.003), (r * 0.9, z1), (0, z1)], seg, sharp=45)
    core.grad(CYAN, CYAN_HI, axis=2)
    return core


def ammo_rifle():
    m = Model("ammo_rifle", "Rifle Rounds")
    r, ln, step, n = 0.0112, 0.08, 0.0238, 5
    for i in range(n):
        m.add(_round(r, ln, COPPER).at((i - (n - 1) / 2) * step, 0, 0.004), mat="metal")
    clip = rbox(n * step + 0.01, r * 2 + 0.008, 0.016, 0.003, 1)                 # the stripper clip holds the rims
    clip.grad("#4d5661", "#7d8792", axis=2)
    m.add(clip.at(0, 0, 0.008), mat="metal")
    for sx in (-1, 1):
        m.add(rbox(0.006, r * 2 + 0.012, 0.024, 0.002, 1).at(sx * (n * step + 0.008) / 2, 0, 0.012), STEEL_LO, "metal")
    m.add(_round(r, ln, COPPER).rot(rx=90).rot(rz=-80).at(0.022, -0.024, r), mat="metal")       # one loose, leaning on the clip
    m.icon_rot = (0, 0, 8)
    m.size_class = ICON_FILL
    m.finish = "rim"
    return m


def ammo_shell():
    m = Model("ammo_shell", "Shotgun Shells")
    r, ln = 0.0152, 0.066
    for x, y in ((-0.03, 0.02), (0.006, 0.026)):
        _shell(m, r, ln, lambda p, x=x, y=y: p.at(x, y, 0))
    _shell(m, r, ln, lambda p: p.rot(rx=90).rot(rz=-70).at(0.05, -0.03, r * 1.12))          # one lying down, head to us
    m.icon_rot = (0, 0, 6)
    m.size_class = ICON_FILL
    m.finish = "rim"
    return m


def ammo_sniper():
    m = Model("ammo_sniper", "Sniper Rounds")
    w, d, t = 0.15, 0.1, 0.012
    sleeve = rbox(w, d, t, 0.003, 1)
    sleeve.grad("#a8804f", "#c9a06a", axis=1)
    m.add(sleeve.at(0, 0, t / 2))
    m.add(rbox(0.034, d + 0.004, t + 0.004, 0.002, 1).at(-0.03, 0, t / 2), "#2f6fc4")          # the sleeve's blue band
    r, ln = 0.0122, 0.132
    for i in range(3):
        rd = _round(r, ln, BLUE_TIP, seg=10).rot(ry=90).at(-ln / 2 + 0.004, (i - 1) * 0.031, t + r - 0.001)
        m.add(rd, mat="metal")
    m.icon_rot = (38, 0, -16)                           # tipped up to the camera, points to the upper right
    m.size_class = ICON_FILL
    m.finish = "rim"
    return m


def ammo_plasma():
    m = Model("ammo_plasma", "Plasma Cells")
    r, h = 0.0185, 0.07
    for x, y in ((-0.022, 0.012), (0.022, 0.012)):
        m.add(_cell(r, h).at(x, y, 0), mat="gloss")
        m.add(_core(r, h).at(x, y, 0), mat="glow")
    m.add(_cell(r, h).rot(rx=90).rot(rz=-72).at(0.04, -0.03, r), mat="gloss")                  # one lying in front
    m.add(_core(r, h).rot(rx=90).rot(rz=-72).at(0.04, -0.03, r), mat="glow")
    m.icon_rot = (0, 0, 6)
    m.size_class = ICON_FILL
    m.finish = "rim"
    return m


ALL = [ammo_rifle, ammo_shell, ammo_sniper, ammo_plasma]
