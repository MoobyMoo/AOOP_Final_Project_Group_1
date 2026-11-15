"""Item models for the economy wave (Progression v0.2): the four sealed lockboxes and the factory's goods.

Ids are the loot-table ids (loot/tables.ts, loot/lockbox-items.ts), so no alias is needed: public/models/items/<id>.glb
is the ground model and public/icons/<id>.png the icon. A lockbox is tinted with its tier's colour (loot/tiers.ts) and
gains fittings with its tier, so the four differ in silhouette as well as colour: Standard is plain, Premium has two
brass bands, Executive adds a combination dial, Boardroom adds gold corner studs and a crest. Each carries a brass seal
over the lid's seam and the printed odds tag on its handle.
"""
import math

from kit import Model, ball, circle_pts, lathe, mix, plate, rbox, rcyl, rrect_pts, torus, tube
from models_loot import BRASS, RED, bunch

INKC, PAPERC, GOLDC, STEELC = "#2a2420", "#f4efe2", "#f2c23a", "#aab3ba"
TIER = {"fine": "#86d23c", "uncommon": "#3db4ea", "rare": "#a862f2", "epic": "#ff8a3a"}      # loot/tiers.ts TIERS[*].color


def _lockbox(ident, name, tier, level):
    m = Model(ident, name)
    c = TIER[tier]
    w, d, h = 0.25, 0.17, 0.115
    m.add(rbox(w, d, h, 0.008, 1, rv=0.022, segv=2).grad(mix(c, "#101010", 0.42), mix(c, "#101010", 0.12), axis=2).at(0, 0, h / 2), mat="satin")
    m.add(rbox(w + 0.006, d + 0.006, 0.01, 0.003, 1, rv=0.024, segv=2).at(0, 0, h + 0.003), INKC)                 # the seam
    m.add(rbox(w + 0.014, d + 0.014, 0.042, 0.01, 1, rv=0.028, segv=2).grad(mix(c, "#101010", 0.1), mix(c, "#ffffff", 0.22), axis=2).at(0, 0, h + 0.027), mat="satin")
    top = h + 0.048
    arc = [(0.055 * math.cos(math.radians(a)), 0.0, top - 0.004 + 0.034 * math.sin(math.radians(a))) for a in range(0, 181, 30)]
    m.add(tube(arc, 0.0075, 5, cap="round"), BRASS, "metal")                                                        # the handle
    for sx in (-1, 1):
        m.add(rcyl(0.012, 0.012, 0.003, 8).at(sx * 0.055, 0, top - 0.004), BRASS, "metal")
    for x in ((), (-0.085, 0.085), (-0.085, 0.085), (-0.092, 0.092))[level]:                                         # brass bands, from Premium up
        m.add(rbox(0.024, d + 0.024, h + 0.056, 0.004, 1).at(x, 0, (h + 0.05) / 2), BRASS, "metal")
    # the seal over the seam, front and centre: a brass disc on a red ribbon
    m.add(rbox(0.036, 0.01, 0.085, 0.001, 1).at(0, -d / 2 - 0.007, h - 0.012), RED, "satin")                       # 5 mm proud of the lid's front
    m.add(lathe([(0, 0), (0.034, 0), (0.038, 0.004), (0.032, 0.013), (0.02, 0.013), (0.018, 0.009), (0, 0.009)], 10).rot(rx=90).at(0, -d / 2 - 0.011, h + 0.004), BRASS, "metal")
    if level >= 2:                                                                                                  # Executive: a combination dial
        m.add(lathe([(0, 0), (0.026, 0), (0.028, 0.004), (0.024, 0.014), (0, 0.014)], 10).rot(rx=90).at(-0.045, -d / 2 - 0.002, h * 0.42), INKC, "gloss")
        m.add(rcyl(0.009, 0.012, 0.002, 8).rot(rx=90).at(-0.045, -d / 2 - 0.014, h * 0.42), BRASS, "metal")
    if level >= 3:                                                                                                  # Boardroom: gold studs and a crest on the lid
        for sx in (-1, 1):
            for sy in (-1, 1):
                m.add(ball(0.014, 6, 4).sc(1, 1, 0.7).at(sx * (w / 2 - 0.02), sy * (d / 2 - 0.02), top), GOLDC, "metal")
        m.add(lathe([(0, 0), (0.03, 0), (0.033, 0.004), (0.026, 0.01), (0, 0.012)], 10).at(0, 0.05, top - 0.004), GOLDC, "metal")
    # the odds tag, tied to the handle and lying against the front: six bars, one per prize quality
    tx = 0.082 if level < 2 else 0.068
    m.add(tube([(0.045, 0.0, top + 0.012), (0.07, -0.05, top), (tx, -d / 2 - 0.012, h + 0.02)], 0.0035, 4), "#c9a15a")
    m.add(plate(rrect_pts(0.062, 0.092, 0.008, 2), h=0.005).rot(rx=90).rot(ry=8).at(tx, -d / 2 - 0.012, h - 0.038), PAPERC)
    for k in range(6):
        bh = (0.03, 0.04, 0.034, 0.024, 0.014, 0.008)[k] if level < 2 else (0.008, 0.02, 0.034, 0.04, 0.03, 0.016)[k]
        m.add(rbox(0.0052, 0.003, bh, 0.0005, 1).rot(ry=8).at(tx - 0.02 + k * 0.008 + 0.0005 * k, -d / 2 - 0.016, h - 0.066 + bh / 2 - 0.004 * k * 0.0), mix(c, "#101010", 0.35))
    m.icon_rot = (0, 0, 22)
    m.size_class = 0.86
    return m


def lockbox_fine():
    """Standard Lockbox: plain green steel"""
    return _lockbox("lockbox_fine", "Standard Lockbox", "fine", 0)


def lockbox_uncommon():
    """Premium Lockbox: blue, two brass bands"""
    return _lockbox("lockbox_uncommon", "Premium Lockbox", "uncommon", 1)


def lockbox_rare():
    """Executive Lockbox: purple, banded, a combination dial"""
    return _lockbox("lockbox_rare", "Executive Lockbox", "rare", 2)


def lockbox_epic():
    """Boardroom Lockbox: orange, banded, a dial, gold studs and a crest"""
    return _lockbox("lockbox_epic", "Boardroom Lockbox", "epic", 3)


def paper():
    """Office Paper: a ream in a banker-green wrapper, a few loose sheets on top, the first one ruled"""
    m = Model("paper", "Office Paper")
    w, d = 0.21, 0.29
    m.add(rbox(w, d, 0.05, 0.003, 1).grad("#d8d2c2", PAPERC, axis=2).at(0, 0, 0.025))
    m.add(rbox(w + 0.006, 0.13, 0.056, 0.003, 1).at(0, -0.06, 0.025), "#2f5a47", "satin")                       # the wrapper, round the front half
    m.add(plate(circle_pts(0.034, 10), h=0.004).at(0, -0.06, 0.0545), BRASS, "metal")
    for k, (rz, dx, dy) in enumerate(((6, 0.01, 0.075), (-5, -0.006, 0.09), (12, 0.016, 0.105))):                # loose sheets on the back half
        m.add(rbox(w - 0.02, 0.17, 0.003, 0.0006, 1).rot(rz=rz).at(dx, dy, 0.0535 + k * 0.0045), mix(PAPERC, "#ffffff", 0.3 * k))
    for j in range(4):                                                                              # ruled lines on the top sheet
        m.add(rbox(0.13 - 0.04 * (j == 3), 0.008, 0.002, 0.0004, 1).rot(rz=12).at(0.016 + 0.006 * (j - 1.5), 0.155 - j * 0.032, 0.065), "#8f8676")
    m.icon_rot = (0, 0, -24)
    return m


def ink():
    """Ink Cartridge: a black cartridge with a green drop on its label, a brass contact strip and its nozzle"""
    m = Model("ink", "Ink Cartridge")
    w, d, h = 0.1, 0.05, 0.085
    m.add(rbox(w, d, h, 0.006, 1, rv=0.012, segv=2).grad("#17151a", "#3a3640", axis=2).at(0, 0, h / 2 + 0.014), mat="gloss")
    m.add(rbox(w * 0.5, d * 0.8, 0.02, 0.004, 1).at(-0.014, 0, 0.012), "#4a4650", "satin")          # the nozzle block
    m.add(rcyl(0.011, 0.014, 0.003, 8).at(-0.014, 0, 0.0), BRASS, "metal")
    m.add(rbox(w * 0.74, 0.004, h * 0.62, 0.001, 1).at(0.004, -d / 2 - 0.001, h * 0.52 + 0.014), PAPERC)                    # the label
    drop = [(0.0, 0.03)] + [(0.019 * math.cos(math.radians(a)), -0.008 + 0.019 * math.sin(math.radians(a))) for a in range(20, -201, -20)]
    m.add(plate(drop, h=0.005).rot(rx=90).at(0.004, -d / 2 - 0.004, h * 0.52 + 0.012), "#2f9a52", "gloss")
    m.add(rbox(0.012, d * 0.7, 0.05, 0.002, 1).at(w / 2 + 0.002, 0, h * 0.5 + 0.014), BRASS, "metal")                         # contacts
    m.add(rbox(w * 0.6, d * 0.6, 0.012, 0.003, 1).at(0, 0, h + 0.018), "#2f9a52", "satin")                                   # the green cap
    m.icon_rot = (0, 0, 28)
    return m


def premium_bunch():
    """Premium Bunch: the banana bunch, ripened in the vault: a gold band round the crown and a gold prize seal
    standing on the stalk"""
    b = bunch()
    m = Model("premium_bunch", "Premium Bunch")
    m.parts = list(b.parts)
    m.add(torus(0.032, 0.011, 12, 5).rot(rx=-18).at(0, 0.004, 0.012), GOLDC, "metal")
    # the seal stands on the stalk, above the fruit and turned to the icon camera: a gold rosette, a red centre, two tails
    seal = lambda part: part.rot(rx=90).rot(rz=35).at(0.0, 0.0, 0.075)
    m.add(seal(lathe([(0, -0.008), (0.05, -0.008), (0.054, -0.002), (0.046, 0.008), (0, 0.01)], 12)), GOLDC, "metal")
    m.add(seal(lathe([(0, 0.008), (0.026, 0.008), (0.021, 0.017), (0, 0.019)], 8)), RED, "gloss")
    for sx in (-1, 1):
        m.add(seal(plate([(0, 0), (0.02, -0.062), (0.009, -0.055), (0.0, -0.072), (-0.011, -0.057)], h=0.004).rot(rz=sx * 20).at(sx * 0.016, -0.03, 0.0 + 0.0045 * (sx > 0))), RED, "satin")
    m.icon_rot = b.icon_rot
    return m


def machine_parts():
    """Machined Parts: a bright steel gear, a brass pinion on it, a bolt and its nut"""
    m = Model("machine_parts", "Machined Parts")

    def cogwheel(teeth, ro, rr, hole, h):
        out = []
        for i in range(teeth):
            a, wd = math.tau * i / teeth, math.tau / teeth
            for da, r in ((-0.30, rr), (-0.17, ro), (0.17, ro), (0.30, rr)):
                out.append((r * math.cos(a + da * wd), r * math.sin(a + da * wd)))
        return plate(out, [circle_pts(hole, 10)], h=h, bevel=0.004)
    m.add(cogwheel(10, 0.105, 0.084, 0.028, 0.03).grad("#8e989f", "#d5dce0", axis=2).at(0, 0, 0.015), mat="metal")
    m.add(cogwheel(7, 0.05, 0.038, 0.012, 0.03).rot(rz=12).at(0.012, 0.008, 0.045), BRASS, "metal")
    m.add(rcyl(0.012, 0.085, 0.002, 8).rot(ry=78).rot(rz=24).at(0.07, -0.1, 0.014), STEELC, "metal")                # the bolt
    m.add(plate(circle_pts(0.022, 6), h=0.016).rot(ry=78).rot(rz=24).at(0.07, -0.1, 0.022), STEELC, "metal")
    m.add(plate(circle_pts(0.024, 6), [circle_pts(0.011, 8)], h=0.018, bevel=0.002).at(-0.09, -0.085, 0.009), BRASS, "metal")
    m.icon_rot = (0, 0, 12)
    return m


ALL = [lockbox_fine, lockbox_uncommon, lockbox_rare, lockbox_epic, paper, ink, premium_bunch, machine_parts]
