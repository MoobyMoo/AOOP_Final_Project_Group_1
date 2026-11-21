"""Composite the raw icon passes into public/icons and build the review contact sheets.

  python3 tools/items/compose.py [--only id,id] [--no-icons]

Reads spikes/items/raw/<id>_obj.png (from render.py; <id>_shadow.png too when it was rendered with --shadow) and
spikes/items/stats.json. Writes public/icons/<id>.png, one 256 x 256 transparent PNG per icon (G1.5 row 08: the icon
spec in POLISH_FINDINGS 6), spikes/items/sheet.png (dark UI), spikes/items/sheet_light.png and
spikes/items/icon_report.json (frame fill per icon). The sheets show each icon large and in a 90 px inventory cell.
Every run fails if src/game/ui/icons.ts and public/icons disagree. With --only the sheets are sheet_preview.png and
sheet_light_preview.png. tools/items/cellsheet.py draws before/after sheets on the rarity fills.
"""
import json
import os
import re
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
RAW = os.path.join(ROOT, "spikes", "items", "raw")
ICONS = os.path.join(ROOT, "public", "icons")
OUT = os.path.join(ROOT, "spikes", "items")
SHADOW_RGB = (0.07, 0.05, 0.11)   # cool plum, matches the baked AO tint
SHADOW_STRENGTH = 0.5
SHADOW_GAMMA = 1.5              # tightens the catcher falloff to a contact core, so paper UIs stay clean
EDGE_STRENGTH = 0.34            # soft plum edge under the model: keeps white items readable on paper
MIN_FILL = 0.60
# The "rim" finish (icons v2: the guns and the ammo, research/look/icons_v2/NOTES.md), for models whose stats entry
# says finish=rim. After Duckov's icons, which have a pale edge and no outline (POLISH_FINDINGS 6): a pale band just
# inside the silhouette, stronger along the edges that face up, so a black gun keeps its shape on a dark cell and on
# every rarity fill; plus a little more colour and contrast. Widths are in pixels of the 256 px icon.
RIM = {"rgb": (1.0, 0.96, 0.88), "edge": 0.55, "width": 2.5, "top": 0.35, "top_width": 3.0,
       "saturation": 1.25, "lift": 0.9, "contrast": 1.12}
MAX_FILL = 0.985                # a model drawn at a set scale (gunpose.py) must still fit the frame

argv = sys.argv[1:]
only = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
stats = json.load(open(os.path.join(OUT, "stats.json")))
ids = [i for i in stats if os.path.exists(os.path.join(RAW, i + "_obj.png")) and (not only or i in only)]


def rimmed(obj, px):
    """The rim finish on a straight-alpha float image; px is the source's pixels per icon pixel."""
    rgb, alpha = obj[..., :3], obj[..., 3]
    lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
    rgb = np.clip(lum + (rgb - lum) * RIM["saturation"], 0, 1) ** RIM["lift"]
    rgb = np.clip((rgb - 0.5) * RIM["contrast"] + 0.5, 0, 1)
    grow = round(px * RIM["width"])
    inner = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(2 * grow + 1))
    inner = np.asarray(inner.filter(ImageFilter.GaussianBlur(px * 0.8)), dtype=np.float32) / 255
    shift = round(px * RIM["top_width"])                        # the edges that face up: inside, where above is outside
    moved = np.zeros_like(alpha)
    moved[shift:, :] = alpha[:-shift, :]
    band = np.clip(alpha - inner, 0, 1) * RIM["edge"] + np.clip(alpha - moved, 0, 1) * RIM["top"]
    band = np.clip(band, 0, 1) * alpha
    rgb = rgb + (np.array(RIM["rgb"], dtype=np.float32) - rgb) * band[..., None]
    return np.concatenate([rgb, alpha[..., None]], axis=-1)


def composite(ident):
    obj_img = Image.open(os.path.join(RAW, ident + "_obj.png")).convert("RGBA")
    obj = np.asarray(obj_img, dtype=np.float32) / 255
    px = obj_img.width / 256
    if stats[ident].get("finish") == "rim":
        obj = rimmed(obj, px)
    sh_path = os.path.join(RAW, ident + "_shadow.png")
    if os.path.exists(sh_path):       # optional contact shadow (render.py --shadow)
        sh_img = Image.open(sh_path).convert("RGBA")
        sh_a = np.asarray(sh_img.getchannel("A").filter(ImageFilter.GaussianBlur(px)), dtype=np.float32) / 255
        sh_a = np.clip(sh_a, 0, 1) ** SHADOW_GAMMA * SHADOW_STRENGTH
    else:
        sh_a = np.zeros(obj.shape[:2], dtype=np.float32)
    edge = Image.fromarray((obj[..., 3] * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * round(px) + 1))
    edge = np.asarray(edge.filter(ImageFilter.GaussianBlur(px * 0.9)), dtype=np.float32) / 255
    sh_a = np.maximum(sh_a, edge * EDGE_STRENGTH)
    oa = obj[..., 3:4]
    a = oa + sh_a[..., None] * (1 - oa)                       # object over shadow, straight alpha out
    rgb = obj[..., :3] * oa + np.array(SHADOW_RGB, dtype=np.float32) * sh_a[..., None] * (1 - oa)
    rgb = np.where(a > 1e-6, rgb / np.maximum(a, 1e-6), 0)
    out = np.concatenate([rgb, a], axis=-1)
    ys, xs = np.where(obj[..., 3] > 0.03)
    n = obj.shape[0]
    fill = max(xs.max() - xs.min() + 1, ys.max() - ys.min() + 1) / n
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA"), float(fill)


def down(img, size):
    return img.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA")


def font(size, bold=False):
    try:
        path = subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default(size)


def sheet(icons, path, bg, slot, edge, ink, sub, title):
    cols, big, small, pad = 6, 168, 90, 18
    cw, ch = big + small + pad * 3 + 6, big + 62
    rows = (len(icons) + cols - 1) // cols
    W, H = cols * cw + pad, rows * ch + pad + 54
    im = Image.new("RGBA", (W, H), bg)
    d = ImageDraw.Draw(im)
    d.text((pad, 14), title, font=font(22, True), fill=ink)
    f1, f2 = font(15, True), font(12)
    for n, (ident, hi) in enumerate(icons):
        x0, y0 = pad + (n % cols) * cw, 54 + (n // cols) * ch
        d.rounded_rectangle((x0, y0, x0 + big, y0 + big), 16, fill=slot, outline=edge, width=2)
        im.alpha_composite(down(hi, big - 12), (x0 + 6, y0 + 6))
        sx, sy = x0 + big + 10, y0 + big - small - 8
        d.rounded_rectangle((sx - 4, sy - 4, sx + small + 4, sy + small + 4), 8, fill=slot, outline=edge, width=1)
        im.alpha_composite(down(hi, small), (sx, sy))        # the inventory cell at 1080p: does the silhouette still read?
        d.text((sx - 4, sy - 22), "90 px cell", font=f2, fill=sub)
        d.text((x0 + 2, y0 + big + 6), ident, font=f1, fill=ink)
        d.text((x0 + 2, y0 + big + 26), f"{stats[ident]['name']}  ·  {stats[ident]['tris']} tris", font=f2, fill=sub)
    im.convert("RGB").save(path, optimize=True)


os.makedirs(ICONS, exist_ok=True)
report, icons = {}, []
for ident in ids:
    hi, fill = composite(ident)
    icons.append((ident, hi))
    floor = 0.0 if "icon_size" in stats[ident] else MIN_FILL     # a gun's size is its rule's, not a share of the frame
    report[ident] = {"fill": round(fill, 3), "ok": floor <= fill <= MAX_FILL}
    if "--no-icons" not in argv:
        down(hi, 256).save(os.path.join(ICONS, ident + ".png"), optimize=True)
tag = "_preview" if only or "--no-icons" in argv else ""
sheet(icons, os.path.join(OUT, f"sheet{tag}.png"), "#14161b", "#262a33", "#3b414d", "#f2ede0", "#8e96a3",
      "Bananaville item icons on the dark UI (hotbar and inventory)")
sheet(icons, os.path.join(OUT, f"sheet_light{tag}.png"), "#efe6d2", "#fffaf0", "#d6c9ab", "#2a1a12", "#7d6e5a",
      "Bananaville item icons on the light UI (ledger paper)")
rp = os.path.join(OUT, "icon_report.json")
if "--no-icons" not in argv:                                  # a partial run (--only) updates its own entries
    merged = json.load(open(rp)) if only and os.path.exists(rp) else {}
    merged.update(report)
    json.dump(merged, open(rp, "w"), indent=1)
bad = [i for i, r in report.items() if not r["ok"]]
# src/game/ui/icons.ts must list exactly the icons on disk, and a full run must have rendered exactly that list
ts = open(os.path.join(ROOT, "src", "game", "ui", "icons.ts")).read()
listed = sorted(re.findall(r'"([a-z0-9_]+)"', ts[ts.index("ICON_IDS"):ts.index("];")]))
on_disk = sorted(f[:-4] for f in os.listdir(ICONS) if f.endswith(".png"))
if listed != on_disk:
    sys.exit(f"ICON_IDS mismatch: only in icons.ts {sorted(set(listed) - set(on_disk))}, only in public/icons {sorted(set(on_disk) - set(listed))}")
if not tag and listed != sorted(ids):
    sys.exit(f"ICON_IDS mismatch: only in icons.ts {sorted(set(listed) - set(ids))}, only rendered {sorted(set(ids) - set(listed))}")
print(f"composited {len(ids)} icons; min fill {min(r['fill'] for r in report.values()):.2f}; outside the limits: {bad or 'none'}")
if bad:
    sys.exit(1)
