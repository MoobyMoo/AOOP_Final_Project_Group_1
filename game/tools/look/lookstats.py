"""Look v2 numbers with the HUD cropped out: luma p10 / p50 / p90, median and mean HSV saturation, and the share of
strongly saturated pixels (S > 0.6), for our 16:9 frames and for the four quadrants of the Duckov reference sheet.
  python3 tools/look/lookstats.py <frame.png> ...            our frames (window x 300-1620, y 120-860 of 1920x1080)
  python3 tools/look/lookstats.py --duckov <sheet.jpg>       the reference sheet's quadrants (HUD rows cut)
"""
import sys
import numpy as np
from PIL import Image


def stats(im):
    lum = np.asarray(im.convert("L")).ravel()
    sat = np.asarray(im.convert("HSV"))[..., 1].ravel() / 255
    p10, p50, p90 = np.percentile(lum, [10, 50, 90])
    return f"p10={p10:3.0f} p50={p50:3.0f} p90={p90:3.0f} satMed={np.median(sat):.2f} satMean={sat.mean():.2f} vivid={np.mean(sat > 0.6):4.0%}"


def window(im):
    w, h = im.size
    return im.crop((int(w * 0.156), int(h * 0.111), int(w * 0.844), int(h * 0.796)))


args = sys.argv[1:]
if args and args[0] == "--duckov":
    sheet = Image.open(args[1]).convert("RGB")
    w, h = sheet.size
    for name, (qx, qy) in {"dirt+grass": (0, 0), "grass": (1, 0), "asphalt": (0, 1), "dock": (1, 1)}.items():
        quad = sheet.crop((qx * w // 2, qy * h // 2, (qx + 1) * w // 2, (qy + 1) * h // 2))
        print(f"duckov {name:22s} {stats(window(quad))}")
else:
    for path in args:
        print(f"{'/'.join(path.split('/')[-2:]):32s} {stats(window(Image.open(path).convert('RGB')))}")
