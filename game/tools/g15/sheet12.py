"""Contact sheet for the council videos: python3 sheet12.py out.jpg f1 t1 f2 t2 ... (12 frames, 4x3, each labelled
with its time in the clip). Frames are the screencast JPEGs the video was assembled from."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, rest = sys.argv[1], sys.argv[2:]
pairs = list(zip(rest[0::2], rest[1::2]))
TW, TH, COLS = 640, 360, 4
rows = (len(pairs) + COLS - 1) // COLS
S = Image.new("RGB", (COLS * TW, rows * TH), (16, 16, 16))
d = ImageDraw.Draw(S)
try:
    font = ImageFont.truetype("/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", 22)
except OSError:
    font = ImageFont.load_default()
for i, (f, t) in enumerate(pairs):
    im = Image.open(f).convert("RGB").resize((TW, TH), Image.LANCZOS)
    x, y = (i % COLS) * TW, (i // COLS) * TH
    S.paste(im, (x, y))
    d.rectangle([x, y, x + 92, y + 30], fill=(0, 0, 0))
    d.text((x + 8, y + 3), f"{t} s", fill=(255, 220, 60), font=font)
S.save(out, quality=88)
