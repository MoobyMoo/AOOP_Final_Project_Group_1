"""Compose the factory review sheet from render_factory.py's shots.

  python3 tools/blender/factory/sheet_factory.py <shots_dir> research/look/factory

Writes review_sheet.png and one strip a section (lines.png, floor.png, fence.png, items.png). The icons come from
public/icons; ingame_floor.png and ingame_fence.png in the destination are tools/factorycheck.mjs --shots captures.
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
    ("lines_a", "fac_ripen (3 x 2) and fac_bottler (4 x 2): every tray slot shown; the rear view shows two",
     [("fac_ripen_q34", "ripening room"), ("fac_ripen_raid", "bunker camera"), ("fac_ripen_rear", "rear, 2 batches"),
      ("fac_bottler_q34", "bottling line"), ("fac_bottler_raid", "bunker camera"), ("fac_bottler_rear", "rear, 2 batches")]),
    ("lines_b", "fac_scrappress (3 x 2) and fac_coupon (3 x 2)",
     [("fac_scrappress_q34", "scrap press"), ("fac_scrappress_raid", "bunker camera"), ("fac_scrappress_rear", "rear, 2 batches"),
      ("fac_coupon_q34", "coupon press"), ("fac_coupon_raid", "bunker camera"), ("fac_coupon_rear", "rear, 2 batches")]),
    ("floor", "The four lines beside the kit's ammo press and generator; trays at 6, 3, 4 and 1 batches",
     [("floor_raid", "bunker camera"), ("floor_q34", "low 3/4"), ("@ingame_floor", "in the game (tools/factorycheck.mjs)")]),
    ("fence", "fence_roulette and fence_coin on the Fence's counter, and close: the rotor turned 133 degrees, the coin heads, tails and on its edge",
     [("fence_counter", "on the counter"), ("wheel_top", "37 pockets"), ("wheel_q34", "at rest"), ("wheel_spun", "roulette_top turned"), ("coin_heads", "heads"), ("coin_tails", "tails"),
      ("coin_edge", "on its edge"), ("@ingame_fence", "in the game")]),
    ("items", "Ground models: the four lockboxes by tier, Office Paper, Ink Cartridge, Premium Bunch, Machined Parts", [("items_q34", "at one scale")]),
]
ICONS = ["lockbox_fine", "lockbox_uncommon", "lockbox_rare", "lockbox_epic", "paper", "ink", "premium_bunch", "machine_parts"]


def font(size, bold=False):
    try:
        return ImageFont.truetype(subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout, size)
    except Exception:
        return ImageFont.load_default(size)


F1, F2, F3 = font(22, True), font(15), font(30, True)


def strip(title, items):
    tiles = []
    for name, cap in items:
        p = os.path.join(DST, name[1:] + ".png") if name.startswith("@") else os.path.join(SRC, name + ".png")
        if not os.path.exists(p):
            sys.exit("missing shot " + p)
        im = Image.open(p).convert("RGB")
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
sheet = Image.new("RGB", (max(s.width for s in strips), sum(s.height for s in strips) + 64), BG)
ImageDraw.Draw(sheet).text((PAD, 14), "Bananaville · the factory floor and the Fence's gambling props · review sheet", font=F3, fill=INK)
y = 64
for s in strips:
    sheet.paste(s, (0, y))
    y += s.height
sheet.save(os.path.join(DST, "review_sheet.png"), optimize=True)
print("wrote", os.path.join(DST, "review_sheet.png"), sheet.size)
