"""One review sheet per piece from piece_review.py's shots.

  python3 tools/blender/build/piece_sheet.py <shots_dir> <out_dir> [--only a,b]

Writes <out_dir>/<asset>.png: the gameplay frame, the same angle through a long lens, the low 3/4 and the extra views,
with the piece's triangles, size and node names in the header.
"""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, DST = sys.argv[1], sys.argv[2]
ONLY = set(sys.argv[sys.argv.index("--only") + 1].split(",")) if "--only" in sys.argv else None
os.makedirs(DST, exist_ok=True)
BG, INK, SUB, H, PAD, MAXW = (24, 26, 32), (242, 237, 224), (150, 158, 170), 460, 10, 2800


def font(size, bold=False):
    try:
        return ImageFont.truetype(subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout, size)
    except Exception:
        return ImageFont.load_default(size)


F1, F2 = font(24, True), font(15)
rep = json.load(open(os.path.join(SRC, "shots.json")))
for name, r in rep.items():
    if ONLY and name not in ONLY:
        continue
    tiles = []
    for view, cap in r["shots"]:
        im = Image.open(os.path.join(SRC, f"{name}__{view}.png")).convert("RGB")
        tiles.append((im.resize((round(im.width * H / im.height), H), Image.LANCZOS), cap))
    rows, row, w = [], [], PAD                            # wrap: a row is at most MAXW wide
    for t in tiles:
        if row and w + t[0].width + PAD > MAXW:
            rows.append(row); row, w = [], PAD
        row.append(t); w += t[0].width + PAD
    rows.append(row)
    W = max(sum(t.width for t, _ in rw) + PAD * (len(rw) + 1) for rw in rows)
    out = Image.new("RGB", (W, 68 + (H + 32) * len(rows)), BG)
    d = ImageDraw.Draw(out)
    sx, sy, sz = r["size"]
    d.text((PAD, 8), name, font=F1, fill=INK)
    line = f"{r['tris']:,} triangles · {sx} x {sy} footprint, {sz} high (top at {r['hi'][2]}) · parts: {', '.join(r['parts']) or 'none'} · points: {', '.join(r['points']) or 'none'}"
    d.text((PAD, 42), line, font=F2, fill=SUB)
    y = 68
    for rw in rows:
        x = PAD
        for t, cap in rw:
            out.paste(t, (x, y))
            d.text((x + 2, y + H + 6), cap, font=F2, fill=SUB)
            x += t.width + PAD
        y += H + 32
    out.save(os.path.join(DST, name + ".png"), optimize=True)
    print("wrote", os.path.join(DST, name + ".png"), out.size)
