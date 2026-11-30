"""Compose the factions review sheet from render_factions.py's shots.

  python3 tools/blender/factions/sheet_factions.py <shots_dir> research/look/factions

Writes review_sheet.png (every asset, the way the brief lists them) and one strip per section (pirates.png, longboat.png,
chest.png, r1.png, crash_site.png, zapper.png). The icons come from public/icons.
"""
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, DST = sys.argv[1], sys.argv[2]
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
os.makedirs(DST, exist_ok=True)
BG, INK, SUB, H, PAD = (24, 26, 32), (242, 237, 224), (150, 158, 170), 330, 10
ROWS = [
    ("pirates", "The Rum Runners: tricorn, eyepatch, coat and cutlass on a bandit; the bandana on the businessman; the gorilla wears the hat and the blade by scale, the bandana and the patch as its own meshes",
     [("pirate_front", "full gear"), ("pirate_back", "back: the vent and the tail"), ("pirate_raid", "raid camera"), ("pirate_pose3", "melee, mid swing"), ("pirate_pose0", "run"),
      ("bandana_front", "pirate_bandana"), ("bandana_back", "the knot"), ("gorilla_front", "gorilla: tricorn x1.3, cutlass x2.2"), ("gorilla_bandana", "pirate_bandana_g, eyepatch_g")]),
    ("longboat", "prop_longboat: beached, bow on the sand, stern afloat; a crew of four for scale, cont_treasure on its `chest` point",
     [("boat_raid", "raid camera"), ("boat_q34", "from the beach"), ("boat_side", "side: the pitch and the draft"), ("boat_empty", "empty: thwarts, shipped oars, pennant")]),
    ("chest", "cont_treasure: closed and open (lid at the standard rotation)",
     [("chest_closed", "closed"), ("chest_closed_raid", "closed, raid camera"), ("chest_open", "open"), ("chest_open_raid", "open, raid camera")]),
    ("r1", "npc_robot_r1: Prototype R-1, slumped; `panel` at the standard lid rotation, the `eye` lenses dark",
     [("r1_closed", "panel shut"), ("r1_open", "panel open"), ("r1_open_raid", "panel open, raid camera"), ("r1_side", "side: the recline"), ("r1_front", "front")]),
    ("crash_site", "prop_saucer and cont_alien_pod (on the saucer's `pod` point)",
     [("saucer_raid", "raid camera"), ("saucer_q34", "low 3/4"), ("saucer_side", "side: 24 degrees, half buried"), ("pod_closed", "pod sealed"), ("pod_open_raid", "pod open")]),
    ("zapper", "The Zapper: in the firing hand at raid size (the game's gun scale 0.65), and close",
     [("zapper_hand", "in hand, raid size"), ("zapper_close", "close"), ("zapper_q34", "alone"), ("zapper_left", "profile")]),
]
ICONS = ["tricorn", "pirate_bandana", "pirate_coat", "cutlass", "zapper", "cont_treasure", "cont_alien_pod", "npc_robot_r1"]


def font(size, bold=False):
    try:
        return ImageFont.truetype(subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout, size)
    except Exception:
        return ImageFont.load_default(size)


F1, F2, F3 = font(22, True), font(15), font(30, True)


def strip(title, items):
    tiles = []
    for name, cap in items:
        p = os.path.join(SRC, name + ".png")
        if not os.path.exists(p):
            sys.exit("missing shot " + p)
        im = Image.open(p).convert("RGB")
        tiles.append((im.resize((round(im.width * H / im.height), H), Image.LANCZOS), cap))
    W = sum(t.width for t, _ in tiles) + PAD * (len(tiles) + 1)
    out = Image.new("RGB", (W, H + 78), BG)
    d = ImageDraw.Draw(out)
    d.text((PAD, 8), title, font=F1, fill=INK)
    x = PAD
    for t, cap in tiles:
        out.paste(t, (x, 42))
        d.text((x + 2, 42 + H + 6), cap, font=F2, fill=SUB)
        x += t.width + PAD
    return out


strips = []
for key, title, items in ROWS:
    s = strip(title, items)
    s.save(os.path.join(DST, key + ".png"), optimize=True)
    strips.append(s)
ic = Image.new("RGB", (PAD + len(ICONS) * (168 + PAD), 168 + 78), BG)
d = ImageDraw.Draw(ic)
d.text((PAD, 8), "Icons (public/icons, 256 px; shown at 168)", font=F1, fill=INK)
for i, ident in enumerate(ICONS):
    im = Image.open(os.path.join(ROOT, "public", "icons", ident + ".png")).convert("RGBA").resize((168, 168), Image.LANCZOS)
    x = PAD + i * (168 + PAD)
    d.rounded_rectangle((x, 42, x + 168, 42 + 168), 14, fill=(38, 42, 51))
    ic.paste(im, (x, 42), im)
    d.text((x + 2, 42 + 172), ident, font=F2, fill=SUB)
ic.save(os.path.join(DST, "icons.png"), optimize=True)
strips.append(ic)
W = max(s.width for s in strips)
sheet = Image.new("RGB", (W, sum(s.height for s in strips) + 64), BG)
ImageDraw.Draw(sheet).text((PAD, 14), "Bananaville · Factions v0.2 assets · review sheet", font=F3, fill=INK)
y = 64
for s in strips:
    sheet.paste(s, (0, y))
    y += s.height
sheet.save(os.path.join(DST, "review_sheet.png"), optimize=True)
print("wrote", os.path.join(DST, "review_sheet.png"), sheet.size)
