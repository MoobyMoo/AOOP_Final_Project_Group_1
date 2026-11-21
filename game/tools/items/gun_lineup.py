"""The gun lineup: all 15 kit guns and the Kingpin in profile at ONE scale, to judge the size ratios between classes.

  blender -b spikes/items/gun_icons.blend --python-exit-code 1 --python tools/items/gun_lineup.py     # stage
  blender -b spikes/items/gun_lineup.blend --python-exit-code 1 --python tools/items/render.py -- --raw spikes/items/raw_lineup --res 1024
  python3 tools/items/gun_lineup.py                                                                    # draw

Needs icon_guns.py and icon_kingpin.py to have run. Under Blender it restages the icon models flat in profile, muzzle
right, all at the same frames-per-unit, and saves spikes/items/gun_lineup.blend. Under plain Python it crops the
renders and stacks them shortest to longest, butts on one line, with each gun's class, model length, length in the
hand (core/raid-render.ts GUN_SCALE) and its share of the longest, beside a bar the height of the monkey. Writes
research/look/icons_v3/lineup.jpg. Nothing here changes a model or a scale.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ITEMS = os.path.join(ROOT, "spikes", "items")
RAW = os.path.join(ITEMS, "raw_lineup")
FRAME_UNITS = 3.5               # model units across one render frame: the longest gun is 3.24
GUN_SCALE = 0.65                # core/raid-render.ts: every gun is held and dropped at this scale
MONKEY_HEIGHT = 2.0             # world units (spikes/items/NOTES.md)
sys.path.insert(0, HERE)
import gunpose  # noqa: E402


def stage():
    import bpy
    with bpy.data.libraries.load(os.path.join(ITEMS, "kingpin_icon.blend"), link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n == "kingpin"]
    bpy.context.scene.collection.objects.link(dst.objects[0])
    for ob in bpy.data.objects:
        if "kind" not in ob.keys():
            continue
        for key in ("icon_roll", "icon_lens", "icon_fill", "icon_focus", "icon_anchor"):
            if key in ob.keys():
                del ob[key]
        ob["icon_rot"] = (0, 0, 125)        # profile, muzzle to screen-right (the old icon pose)
        ob["icon_scale"] = 1 / FRAME_UNITS
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ITEMS, "gun_lineup.blend"))


def draw():
    import subprocess

    from PIL import Image, ImageDraw, ImageFont

    def font(size, bold=False):
        path = subprocess.run(["fc-match", "-f", "%{file}", "sans:bold" if bold else "sans"], capture_output=True, text=True).stdout
        return ImageFont.truetype(path, size)

    stats = json.load(open(os.path.join(ITEMS, "stats.json")))
    guns = {gid: (g["name"], g["class"], g["length"]) for gid, g in gunpose.MANIFEST.items()}
    guns["kingpin"] = ("Kingpin .45", "pistol", max(stats["kingpin"]["dims_m"]))
    order = sorted(guns, key=lambda g: guns[g][2])
    longest = guns[order[-1]][2]
    crops = {}
    for gid in order:
        im = Image.open(os.path.join(RAW, gid + "_obj.png")).convert("RGBA")
        crops[gid] = im.crop(im.getbbox())
    res = Image.open(os.path.join(RAW, order[0] + "_obj.png")).width
    px_per_unit = res / FRAME_UNITS
    pad, text_w, gap = 28, 430, 14
    width = pad * 2 + text_w + int(longest * px_per_unit) + 40
    height = pad * 2 + 46 + sum(c.height + gap for c in crops.values())
    sheet = Image.new("RGBA", (width, height), "#354244")
    d = ImageDraw.Draw(sheet)
    d.text((pad, pad - 8), "Bananaville guns at one scale, shortest to longest", font=font(26, True), fill="#f2ede0")
    x0, y = pad + text_w, pad + 46
    bar = int(MONKEY_HEIGHT / GUN_SCALE * px_per_unit)      # the monkey's height, in model units at the hand scale
    d.rectangle((x0, y - 12, x0 + bar, y - 8), fill="#ffd23a")
    d.text((x0 + bar + 8, y - 22), "monkey height", font=font(14), fill="#ffd23a")
    for gid in order:
        name, cls, length = guns[gid]
        crop = crops[gid]
        sheet.alpha_composite(crop, (x0, y))
        mid = y + crop.height // 2
        d.text((pad, mid - 22), name, font=font(20, True), fill="#f2ede0")
        d.text((pad, mid + 2), f"{cls}  ·  {length:.2f} units  ·  {length * GUN_SCALE:.2f} in hand  ·  "
               f"{length / longest:.2f} of longest", font=font(14), fill="#a9b4b6")
        d.line((x0 + bar, y, x0 + bar, y + crop.height), fill=(255, 210, 58, 90))
        y += crop.height + gap
    out = os.path.join(ROOT, "research", "look", "icons_v3", "lineup.jpg")
    sheet.convert("RGB").resize((width // 2, height // 2), Image.LANCZOS).save(out, quality=86, optimize=True)
    print("wrote", out)


try:
    import bpy  # noqa: F401
    stage()
except ImportError:
    draw()
