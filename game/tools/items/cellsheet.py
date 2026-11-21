"""Before/after review sheets for a set of icons, at 256 px and in the 90 px inventory cell on every rarity fill.

  python3 tools/items/cellsheet.py --ids id,id --out research/look/icons_v2 --name guns [--before REV] [--cols 8]
  python3 tools/items/cellsheet.py --ids id,id --name classes --grid      # a backpack grid: the new icons only
  --fill   the "after" icons are guns: draw them as ui/loot6.css .c6 .ico.gun does, filling the cell's rounded square
           under the name band (--fill-before does the same to the "before" icons)

"After" is public/icons/<id>.png in the working tree, "before" the same file at a git revision (default HEAD; an icon
that did not exist there is drawn as an empty cell, which is where the emoji fallback used to be). Writes
<name>_256.jpg (before over after on the plain cell colour) and <name>_cells.jpg (one band per rarity fill, before
over after, in the 90 px cell at the game's real pixel size and again at 3x so a reviewer can see it). --grid writes only <name>_grid.png:
the working-tree icons side by side as they sit in a backpack, one row per rarity fill, to compare their sizes. The cell is drawn as ui/loot6.css
draws it: a rounded square inset 4 px, the fill darker at the top, the 58 px icon 9 px down with its drop shadow.
"""
import io
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
argv = sys.argv[1:]


def arg(name, default):
    return argv[argv.index(name) + 1] if name in argv else default


IDS = arg("--ids", "").split(",")
OUT = os.path.join(ROOT, arg("--out", "research/look/icons_v2"))
NAME = arg("--name", "icons")
BEFORE = arg("--before", "HEAD")
COLS = int(arg("--cols", 8))
CELL_RGB = (0x35, 0x42, 0x44)                 # ui/v6.css --v6-cell
PAGE_RGB = (16, 20, 22)
# ui/rarity.css; None is a Scrap or Petty cell, which has no fill (ui/loot6.css)
RARITY = {"plain": None, "fine": "#86d23c", "uncommon": "#3db4ea", "rare": "#a862f2", "epic": "#ff8a3a", "legendary": "#ff4b4b"}
FILL_TOP, FILL_BOTTOM = 0.24, 0.52            # ui/loot6.css: the share of the rarity colour, top and bottom
CELL, INSET, RADIUS, ICON, ICON_TOP, BAND_TOP = 90, 4, 10, 58, 9, 66


def before(ident):
    res = subprocess.run(["git", "-C", ROOT, "show", f"{BEFORE}:public/icons/{ident}.png"], capture_output=True)
    return Image.open(io.BytesIO(res.stdout)).convert("RGBA") if res.returncode == 0 else None


def after(ident):
    return Image.open(os.path.join(ROOT, "public", "icons", ident + ".png")).convert("RGBA")


def sized(icon, size):
    return icon.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA")


FILL_AFTER, FILL_BEFORE = "--fill" in argv, "--fill-before" in argv


def cell(rarity, icon, fill=False):
    im = Image.new("RGBA", (CELL, CELL), PAGE_RGB + (255,))
    fill = Image.new("RGBA", (CELL, CELL))
    draw = ImageDraw.Draw(fill)
    tint = None if rarity is None else tuple(int(rarity[i:i + 2], 16) for i in (1, 3, 5))
    for y in range(CELL):
        t = min(1.0, max(0.0, (y - INSET) / (CELL - 2 * INSET)))
        share = FILL_TOP + (FILL_BOTTOM - FILL_TOP) * t
        rgb = CELL_RGB if tint is None else tuple(round(tint[i] * share + CELL_RGB[i] * (1 - share)) for i in range(3))
        draw.line((0, y, CELL, y), fill=rgb + (255,))
    mask = Image.new("L", (CELL, CELL), 0)
    ImageDraw.Draw(mask).rounded_rectangle((INSET, INSET, CELL - INSET - 1, CELL - INSET - 1), RADIUS, fill=255)
    im.paste(fill, (0, 0), mask)
    if icon is not None and fill:
        side = CELL - 2 * INSET
        full = sized(icon, side)
        full.putalpha(Image.composite(full.getchannel("A"), Image.new("L", (side, side), 0), mask.crop((INSET, INSET, CELL - INSET, CELL - INSET))))
        im.alpha_composite(full, (INSET, INSET))
    elif icon is not None:
        small = sized(icon, ICON)
        x = (CELL - ICON) // 2
        shade = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))                # drop-shadow(0 3px 2px rgba(0,0,0,0.4))
        black = Image.new("RGBA", small.size, (0, 0, 0, 255))
        black.putalpha(small.getchannel("A").point(lambda v: int(v * 0.4)))
        shade.alpha_composite(black, (x, ICON_TOP + 3))
        im.alpha_composite(shade.filter(ImageFilter.GaussianBlur(1.0)))
        im.alpha_composite(small, (x, ICON_TOP))
    band = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))                     # the name band
    ImageDraw.Draw(band).rectangle((INSET, BAND_TOP, CELL - INSET - 1, CELL - INSET - 1), fill=(8, 12, 14, 150))
    band.putalpha(Image.composite(band.getchannel("A"), Image.new("L", (CELL, CELL), 0), mask))
    im.alpha_composite(band)
    return im


def sheet_256(pairs):
    cols = min(COLS, len(pairs))
    rows = (len(pairs) + cols - 1) // cols
    im = Image.new("RGBA", (cols * 256, rows * 2 * 256), CELL_RGB + (255,))
    draw = ImageDraw.Draw(im)
    for n, (old, new) in enumerate(pairs):
        x, y = (n % cols) * 256, (n // cols) * 512
        if old is not None:
            im.alpha_composite(sized(old, 240), (x + 8, y + 8))
        im.alpha_composite(sized(new, 240), (x + 8, y + 256 + 8))
        draw.line((x, y + 256, x + 256, y + 256), fill=(70, 84, 86, 255))
    for r in range(1, rows):
        draw.line((0, r * 512, im.width, r * 512), fill=(16, 20, 22, 255), width=4)
    im.convert("RGB").save(os.path.join(OUT, NAME + "_256.jpg"), quality=86, optimize=True)


def sheet_58(pairs, name, both=True):
    strip_w = len(pairs) * CELL
    step = 2 * CELL if both else CELL
    real = Image.new("RGBA", (strip_w, len(RARITY) * step), PAGE_RGB + (255,))
    for r, rarity in enumerate(RARITY.values()):
        for n, (old, new) in enumerate(pairs):
            if both:
                real.alpha_composite(cell(rarity, old, FILL_BEFORE), (n * CELL, r * step))
            real.alpha_composite(cell(rarity, new, FILL_AFTER), (n * CELL, r * step + step - CELL))
    zoom = 3 if strip_w * 3 <= 2400 else 2
    big = real.resize((real.width * zoom, real.height * zoom), Image.NEAREST)
    im = Image.new("RGBA", (max(big.width, real.width), big.height + real.height + 12), PAGE_RGB + (255,))
    im.alpha_composite(real, (0, 0))                                          # real size on top, the zoom below
    im.alpha_composite(big, (0, real.height + 12))
    kind = {"quality": 86, "optimize": True} if name.endswith(".jpg") else {"optimize": True}
    im.convert("RGB").save(os.path.join(OUT, name), **kind)


os.makedirs(OUT, exist_ok=True)
if "--grid" in argv:
    sheet_58([(None, after(i)) for i in IDS], NAME + "_grid.png", both=False)
    print(f"wrote {NAME}_grid.png for {len(IDS)} icons")
    sys.exit(0)
PAIRS = [(before(i), after(i)) for i in IDS]
sheet_256(PAIRS)
sheet_58(PAIRS, NAME + "_cells.jpg")
print(f"wrote {NAME}_256.jpg and {NAME}_cells.jpg for {len(PAIRS)} icons; new: {[i for i, p in zip(IDS, PAIRS) if p[0] is None] or 'none'}")
