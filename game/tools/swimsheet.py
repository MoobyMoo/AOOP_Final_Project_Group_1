"""Frame sheets and a transition report for tools/swimshots.mjs captures: frames cropped round the hero, tiled in
order with the label under each, and for every change of water state the hero's height and speed either side of it.
  python3 tools/swimsheet.py <frames-dir> <out.jpg> [--from T --to T] [--match REGEX] [--every N] [--crop 300]
  python3 tools/swimsheet.py <frames-dir> --report
T is the raid clock printed in the label. --report prints the state changes: a height step in one frame is a depth
snap, a speed step is a lurch.
"""
import json
import re
import sys

from PIL import Image, ImageDraw

CELL = 220
COLS = 8


def arg(name, default=None, cast=float):
    return cast(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def load(src):
    data = json.load(open(f"{src}/labels.json"))
    labels = data["labels"]
    rows = []
    j = 0
    for f in data["frames"]:
        while j + 1 < len(labels) and labels[j + 1]["t"] <= f["t"]:
            j += 1
        if labels:
            rows.append((f["file"], labels[j]))
    return rows, labels


def report(labels):
    """each change of water state: the height and speed 0.2 game seconds before and after, and the biggest step"""
    step_y = max((abs(b["y"] - a["y"]), b["raidT"]) for a, b in zip(labels, labels[1:]))
    print(f"biggest height step between two frames: {step_y[0]:.3f} u at t {step_y[1]:.2f}")
    for i in range(1, len(labels)):
        a, b = labels[i - 1], labels[i]
        if a["state"] == b["state"]:
            continue
        near = [q for q in labels if abs(q["raidT"] - b["raidT"]) <= 0.2]
        dy = max(abs(q["y"] - p["y"]) for p, q in zip(near, near[1:]))
        dv = max(abs(q["speed"] - p["speed"]) for p, q in zip(near, near[1:]))
        print(f"t {b['raidT']:.2f}  {a['state']} -> {b['state']}  depth {b['depth']:.2f}  y {near[0]['y']:.2f} -> "
              f"{near[-1]['y']:.2f} (biggest step {dy:.3f})  speed {near[0]['speed']:.1f} -> {near[-1]['speed']:.1f} "
              f"(biggest step {dv:.2f})")


def sheet(rows, out):
    t0, t1 = arg("--from", -1e9), arg("--to", 1e9)
    pattern = re.compile(arg("--match", ".", str))
    crop = arg("--crop", 300, int)
    picks = [(f, lab) for f, lab in rows if t0 <= lab["raidT"] <= t1 and pattern.search(lab["text"])]
    picks = picks[::arg("--every", 1, int)][:COLS * 12]
    if not picks:
        print("no frames match")
        return
    n_rows = (len(picks) + COLS - 1) // COLS
    img = Image.new("RGB", (COLS * CELL, n_rows * (CELL + 14)), "#111")
    draw = ImageDraw.Draw(img)
    for i, (file, lab) in enumerate(picks):
        x, y = lab["hero"]
        frame = Image.open(file)
        box = (x - crop // 2, y - crop // 2, x + crop // 2, y + crop // 2)
        cx, cy = (i % COLS) * CELL, (i // COLS) * (CELL + 14)
        img.paste(frame.crop(box).resize((CELL, CELL), Image.LANCZOS), (cx, cy))
        draw.text((cx + 2, cy + CELL + 1), lab["text"][:44], fill="#ddd")
    img.save(out, quality=88)
    print(f"wrote {out}: {len(picks)} frames")


def main():
    rows, labels = load(sys.argv[1])
    if "--report" in sys.argv:
        report(labels)
    else:
        sheet(rows, sys.argv[2])


main()
