"""Frame-by-frame review sheets for tools/wiredshots.mjs captures: every recorded frame whose label matches a pattern,
cropped round the foreman (or the hero), tiled in order with its label under it. For spotting pops, sliding feet,
clipping and early or late tells.
  python3 tools/wiredreview.py /tmp/bv-wired-p1-tells 'windup swipe|recover swipe' /tmp/sheet.jpg [--hero] [--every N]
"""
import json
import re
import sys

from PIL import Image, ImageDraw

CROP = 380
CELL = 220
COLS = 8


def main():
    src, pattern, out = sys.argv[1], re.compile(sys.argv[2]), sys.argv[3]
    who = "hero" if "--hero" in sys.argv else "boss"
    every = int(sys.argv[sys.argv.index("--every") + 1]) if "--every" in sys.argv else 1
    data = json.load(open(f"{src}/labels.json"))
    labels = data["labels"]
    picks = []
    j = 0
    for f in data["frames"]:
        while j + 1 < len(labels) and labels[j + 1]["t"] <= f["t"]:
            j += 1
        lab = labels[j] if labels else None
        if lab and pattern.search(lab["text"]) and lab.get(who):
            picks.append((f["file"], lab))
    picks = picks[::every][:COLS * 12]
    if not picks:
        print("no frames match")
        return
    rows = (len(picks) + COLS - 1) // COLS
    sheet = Image.new("RGB", (COLS * CELL, rows * (CELL + 14)), "#111")
    draw = ImageDraw.Draw(sheet)
    for i, (file, lab) in enumerate(picks):
        x, y = lab[who]
        img = Image.open(file)
        box = (x - CROP // 2, y - CROP // 2 - 20, x + CROP // 2, y + CROP // 2 - 20)
        cell = img.crop(box).resize((CELL, CELL))
        cx, cy = (i % COLS) * CELL, (i // COLS) * (CELL + 14)
        sheet.paste(cell, (cx, cy))
        text = lab["text"].split("|", 1)[-1].strip()[:40]
        draw.text((cx + 2, cy + CELL), f"{i} {text}", fill="#ddd")
    sheet.save(out, quality=88)
    print(f"{out}: {len(picks)} frames")


main()
