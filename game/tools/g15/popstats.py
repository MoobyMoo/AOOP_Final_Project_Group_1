"""Ground luma and actor-vs-ground pop for the open-ground frames that tools/g15/trackc.mjs `ground` writes: <name>.png
and <name>_mask.png (the hero in red, loot containers in green, enemies in blue, as drawn), at four standing spots per
area (<name>, <name>~1..3).
  frame   the lumastats numbers (p50 luma and median HSV saturation of the whole frame at 320x180, clipping), on the
          council's spot
  ground  the open-ground window (the frame inside the HUD margins: x 300-1620, y 120-860) with every actor and loot
          pixel and an 8 px margin round them left out
  actors  mean luma / saturation of the hero and the enemies against that ground, and dE: the CIE76 distance between
          the mean Lab colour of their pixels and the ground's (how far apart they read, value and hue together),
          dC: the same distance in a/b alone (hue and chroma, without the value gap), and Px: the mean distance of
          each of their pixels from the ground's mean colour (a bright rim and a dark suit both count, where dE's
          average of the two can land on the ground's own value)
  loot    the same for the loot containers
Every number but `frame` is averaged over the area's four spots.
  python3 tools/g15/popstats.py <dir> [<dir> ...]
"""
import sys, os, glob
import numpy as np
from PIL import Image, ImageFilter

def lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

def grow(mask, px):
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(px * 2 + 1))) > 0

def lumastats(im):
    small = np.asarray(im.convert("L").resize((320, 180))).ravel(); sat = np.asarray(im.convert("HSV").resize((320, 180)))[..., 1].ravel() / 255
    clip = (np.asarray(im.resize((320, 180))).max(-1) >= 254).mean()
    return dict(p50=int(np.sort(small)[len(small) // 2]), sat=float(np.median(sat)), clip=float(clip))

def spot(path):
    im = Image.open(path).convert("RGB"); rgb = np.asarray(im).astype(float)
    L = np.asarray(im.convert("L")).astype(float); S = np.asarray(im.convert("HSV"))[..., 1].astype(float) / 255; LAB = lab(rgb)
    mk = np.asarray(Image.open(path[:-4] + "_mask.png").convert("RGB")) > 128
    actor, loot = mk[..., 0] | mk[..., 2], mk[..., 1]
    win = np.zeros(L.shape, bool); win[120:860, 300:1620] = True
    ground = win & ~grow(actor | loot, 8)
    g = dict(L=L[ground].mean(), S=float(np.median(S[ground])), lab=LAB[ground].mean(0))
    def pop(m):
        inner = ~grow(~m, 1) & m & win
        if inner.sum() < 80: return None
        d = LAB[inner].mean(0) - g["lab"]
        px = float(np.linalg.norm(LAB[inner] - g["lab"], axis=-1).mean())
        return dict(L=L[inner].mean(), S=S[inner].mean(), dE=float(np.linalg.norm(d)), dC=float(np.linalg.norm(d[1:])), px=px)
    return g, pop(actor), pop(loot)

def avg(xs, k):
    xs = [x[k] for x in xs if x]; return sum(xs) / len(xs) if xs else float("nan")

for d in sys.argv[1:]:
    print(f"== {d}")
    print(f"{'area':22s} {'p50':>4s} {'sat':>5s} {'clip':>5s} | {'grL':>4s} {'grS':>5s} | {'actL':>4s} {'actS':>5s} {'actdE':>6s} {'actdC':>6s} {'actPx':>6s} | {'lootL':>5s} {'lootS':>5s} {'lootdE':>6s} {'lootdC':>6s} {'lootPx':>6s}")
    for f in sorted(glob.glob(f"{d}/*.png")):
        b = os.path.basename(f)
        if b.endswith("_mask.png") or "~" in b or not os.path.exists(f[:-4] + "_mask.png"): continue
        fr = lumastats(Image.open(f).convert("RGB"))
        spots = [spot(p) for p in [f] + sorted(glob.glob(f[:-4] + "~*.png")) if not p.endswith("_mask.png")]
        gs, acts, loots = [s[0] for s in spots], [s[1] for s in spots], [s[2] for s in spots]
        print(f"{b[:-4]:22s} {fr['p50']:4d} {fr['sat']:5.2f} {fr['clip']:5.1%} | {avg(gs, 'L'):4.0f} {avg(gs, 'S'):5.2f} | {avg(acts, 'L'):4.0f} {avg(acts, 'S'):5.2f} {avg(acts, 'dE'):6.1f} {avg(acts, 'dC'):6.1f} {avg(acts, 'px'):6.1f} | {avg(loots, 'L'):5.0f} {avg(loots, 'S'):5.2f} {avg(loots, 'dE'):6.1f} {avg(loots, 'dC'):6.1f} {avg(loots, 'px'):6.1f}  ({len(spots)} spots)")
