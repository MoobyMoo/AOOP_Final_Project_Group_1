"""Check that every gun icon shows its front: the muzzle is inside the picture, at the same spot for every gun.

  python3 tools/items/muzzle_check.py        (after render.py and compose.py; exits 1 on a failure)

Moo 2026-11-21: "the way the game crops them always shows the front". Reads spikes/items/icon_anchors.json (where
render.py measured each gun's crown in the frame, through its final camera) and public/icons/<gun>.png. Per gun:
  pinned   the crown is within TOLERANCE of gunpose.MUZZLE_AT
  whole    nothing of the gun touches the picture's top edge or left edge in the muzzle's quarter, so the barrel and
           the muzzle are not cut
Writes research/look/icons_v3/muzzle_check.jpg: each icon as its cell shows it, with a ring on the measured crown.
"""
import json
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import gunpose  # noqa: E402

TOLERANCE = 0.005               # of the frame: 0.4 px in an 82 px cell
SIDE, ZOOM, COLS = 82, 3, 8     # the cell's rounded square (ui/loot6.css), drawn larger
anchors = json.load(open(os.path.join(ROOT, "spikes", "items", "icon_anchors.json")))
ids = list(gunpose.MANIFEST) + ["kingpin"]
bad = []
tile = SIDE * ZOOM
sheet = Image.new("RGBA", (COLS * (tile + 8) + 8, ((len(ids) + COLS - 1) // COLS) * (tile + 8) + 8), (16, 20, 22, 255))
for n, gid in enumerate(ids):
    icon = Image.open(os.path.join(ROOT, "public", "icons", gid + ".png")).convert("RGBA")
    u, v = anchors[gid]
    pinned = abs(u - gunpose.MUZZLE_AT[0]) <= TOLERANCE and abs(v - gunpose.MUZZLE_AT[1]) <= TOLERANCE
    alpha, half = icon.getchannel("A"), icon.width // 2
    top = alpha.crop((0, 0, half, 2)).getextrema()[1]
    left = alpha.crop((0, 0, 2, half)).getextrema()[1]
    whole = top < 8 and left < 8
    if not (pinned and whole):
        bad.append(gid)
    print(f"{'ok  ' if pinned and whole else 'FAIL'} {gid:20s} crown at {u:.3f}, {v:.3f}  top edge {top:3d}  left edge {left:3d}")
    cell = Image.new("RGBA", (tile, tile), (0x35, 0x42, 0x44, 255))
    cell.alpha_composite(icon.convert("RGBa").resize((tile, tile), Image.LANCZOS).convert("RGBA"))
    draw = ImageDraw.Draw(cell)
    x, y, r = u * tile, v * tile, 9
    draw.ellipse((x - r, y - r, x + r, y + r), outline=(90, 255, 120, 255) if pinned and whole else (255, 70, 70, 255), width=2)
    sheet.alpha_composite(cell, (8 + (n % COLS) * (tile + 8), 8 + (n // COLS) * (tile + 8)))
out = os.path.join(ROOT, "research", "look", "icons_v3", "muzzle_check.jpg")
sheet.convert("RGB").save(out, quality=88, optimize=True)
print(f"muzzle check: {len(ids) - len(bad)}/{len(ids)} ok" + (f"; FAILED {bad}" if bad else "") + f"; wrote {out}")
sys.exit(1 if bad else 0)
