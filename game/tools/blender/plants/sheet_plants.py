"""Compose the story plants' review sheet from render_plants.py's shots and tools/plantcheck.mjs's captures.

  python3 tools/blender/plants/sheet_plants.py <shots_dir> <captures_dir> research/look/plants

<shots_dir> is render_plants.py's output (Blender, label quads blank); <captures_dir> is `node tools/plantcheck.mjs
--shots <captures_dir>` (the built game, with the story code's text on the labels). Writes review_sheet.png and one
strip a section (panel.png, corner.png, island.png, landmark.png, raid.png, items.png, icons.png); the captures each
strip uses are saved beside them at half size (ingame_<name>.jpg).
"""
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, CAP, DST = sys.argv[1], sys.argv[2], sys.argv[3]
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
os.makedirs(DST, exist_ok=True)
BG, INK, SUB, H, PAD = (24, 26, 32), (242, 237, 224), (150, 158, 170), 330, 10
# (file, caption): a plain name is a Blender shot; "@name" is a capture from the game; "@name:x0,y0,x1,y1" crops it (fractions)
ROWS = [
    ("panel", "The off-colour wall panel behind Barney's armchair: wall_panel_newer (panel_recess, panel_leaf on its left hinge) and twelve filing_crate with their week on filing_label",
     [("panel_shut", "shut: one shade greener and cleaner"), ("panel_open", "panel_leaf at -1.9 rad"), ("@p01-panel-shut", "in the vault, before Follow the Crate"), ("@p04-panel-open", "after: the leaf open"),
      ("@p05-filing", "twenty years of Thursdays")]),
    ("corner", "Barney's bottle rack (fac_bottle_rack), the coat hooks with the exile tags (wall_coat_hooks) and Sal's mainland paper (prop_newspaper)",
     [("rack", "bottle_0..4, string_ball"), ("@p06-rack", "east of the panel"), ("hooks", "hook_0..4, tag_0..4"), ("@p02-hooks", "0001, 0388, 0412, yours still wet, Sal's luggage label"),
      ("@p03-hooks-room", "from the room"), ("newspaper", "newspaper_label blank"), ("@p07-newspaper", "on Sal's desk")]),
    ("island", "On the island: the registered-office plate on the hatch's collar (story_brass_plate) and the Thrift & Trust paperweight on the plantation office table (story_paperweight)",
     [("plate", "0.30 x 0.18, eaten by salt"), ("@c01-plate", "on the collar, facing the beach"), ("@p09-hatch-raid", "raid camera"), ("paperweight", "0.17 high, brass"), ("paperweight_raid", "from above"),
      ("@c02-paperweight", "on the table, by the bottle"), ("@p10-office-raid", "raid camera")]),
    ("landmark", "On the horizon: Bananaville's Ferris wheel on its rock in the sea (landmark_ferris, 18 m) and the hoarding in the shallows (landmark_billboard; the paint is baked)",
     [("landmark_front", "as the game stands them"), ("billboard", "billboard_label hidden"), ("@p15-intro-open", "the arrival's first frame"), ("@p16-intro-ferry", "and where it travels to"), ("@c06-hoarding", "from the beach"),
      ("@p11-hoarding-raid", "raid camera: the wheel stays below the frame")]),
    ("raid", "R-1's ASSET LOCATED tape (prop_tape_strip on the point tape_slot) and the saucer pod's laminated voucher (prop_voucher on voucher_slot)",
     [("tape", "panel open, tape_label blank"), ("@c03-r1-tape", "printed, in the game"), ("@p13-r1-tape", "raid camera"), ("voucher", "in the open pod"), ("@c04-pod-voucher", "in the game"), ("@p13c-pod-voucher", "raid camera")]),
    ("items", "Ground models: the Warden's crate (36 kg), the empty bottle, Barney's bottle with a note, the laminated voucher",
     [("items", "at one scale"), ("@c05-items", "on the sand"), ("@p14-items-ground", "raid camera")]),
]
ICONS = ["warden_crate", "empty_bottle", "bottle_note", "voucher"]


def font(size, bold=False):
    try:
        return ImageFont.truetype(subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout, size)
    except Exception:
        return ImageFont.load_default(size)


F1, F2, F3 = font(21, True), font(15), font(30, True)


def tile(name):
    if not name.startswith("@"):
        p = os.path.join(SRC, name + ".png")
        if not os.path.exists(p):
            sys.exit("missing shot " + p)
        return Image.open(p).convert("RGB")
    name, _, crop = name[1:].partition(":")
    p = os.path.join(CAP, name + ".png")
    if not os.path.exists(p):
        sys.exit("missing capture " + p)
    im = Image.open(p).convert("RGB")
    im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(os.path.join(DST, "ingame_" + name + ".jpg"), quality=88)
    if crop:
        x0, y0, x1, y1 = (float(v) for v in crop.split(","))
        im = im.crop((round(x0 * im.width), round(y0 * im.height), round(x1 * im.width), round(y1 * im.height)))
    return im


def strip(title, items):
    tiles = []
    for name, cap in items:
        im = tile(name)
        tiles.append((im.resize((round(im.width * H / im.height), H), Image.LANCZOS), cap))
    width = max(sum(t.width for t, _ in tiles) + PAD * (len(tiles) + 1), int(F1.getlength(title)) + 2 * PAD)
    out = Image.new("RGB", (width, H + 78), BG)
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
ic = Image.new("RGB", (PAD + len(ICONS) * (168 + PAD) + 420, 168 + 78), BG)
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
sheet = Image.new("RGB", (max(s.width for s in strips), sum(s.height for s in strips) + 64), BG)
ImageDraw.Draw(sheet).text((PAD, 14), "Bananaville · the story bible's plants · review sheet", font=F3, fill=INK)
y = 64
for s in strips:
    sheet.paste(s, (0, y))
    y += s.height
sheet.save(os.path.join(DST, "review_sheet.png"), optimize=True)
print("wrote", os.path.join(DST, "review_sheet.png"), sheet.size)
