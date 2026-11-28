#!/usr/bin/env python3
"""Lay two tools/gunhold.mjs runs side by side: per gun, a sheet of states (rows) with the hold before, the hold
after and a reference frame (columns). Each run's column shows the aim at the camera, across it and away from it.

  python3 tools/gunhold_sheet.py BEFORE_DIR AFTER_DIR OUT_DIR [--refs REF_DIR] [--states a,b,c]

REF_DIR holds reference frames named <state>.jpg (one per state, any gun) or <state>_<long|pistol>.jpg; a state with
no frame gets an empty cell that says so. The numbers under each picture come from facts.json: how far the off hand
is from the gun's fore-end, and the barrel against the aim."""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

CELL = 230
LABEL = 150
PAD = 6
AIMS = ["toward", "right", "away"]
STATES = [
    "idle", "walk", "run", "backpedal", "fire_kick", "fire_running", "reload_start", "reload_mid", "reload_late",
    "hurt", "sprint_start", "sprint", "dash_mid", "search", "heal", "draw",
]  # fmt: skip
INK = (24, 22, 20)
PAPER = (244, 240, 232)
MUTED = (120, 112, 100)


def font(size):
    for path in ("/usr/share/fonts/TTF/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def arg(flag):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else None


def note(facts, gun, state):
    f = facts.get(gun, {}).get("states", {}).get(state, {}).get("toward")
    if not f:
        return ""
    hand = "one-hand gun" if f["offHand"] < 0 else f"off hand {f['offHand']:.2f} u off the gun"
    return f"{hand}; barrel {abs(f['yawOff']):.0f} deg off aim, pitch {f['pitch']:.0f}"


def reference(refs, state, cls):
    if not refs:
        return None
    for name in (f"{state}_{'pistol' if cls == 'pistol' else 'long'}.jpg", f"{state}.jpg"):
        path = os.path.join(refs, name)
        if os.path.exists(path):
            return Image.open(path).convert("RGB")
    return None


def sheet(gun, before, after, facts_b, facts_a, refs, states, out):
    cls = facts_a[gun]["cls"]
    rows = [s for s in states if os.path.exists(f"{after}/{gun}_{s}_toward.png")]
    width = LABEL + CELL * 7 + PAD * 4
    row_h = CELL + 22
    im = Image.new("RGB", (width, 64 + row_h * len(rows)), PAPER)
    d = ImageDraw.Draw(im)
    d.text((PAD, 8), f"{gun}  ({cls})", fill=INK, font=font(22))
    xs = [LABEL, LABEL + CELL * 3 + PAD, LABEL + CELL * 6 + PAD * 2]
    for x, title in zip(xs, ["before: at the camera, across it, away", "after", "Duckov"]):
        d.text((x, 38), title, fill=MUTED, font=font(14))
    for r, state in enumerate(rows):
        y = 64 + r * row_h
        d.text((PAD, y + 8), state, fill=INK, font=font(16))
        for x, folder, facts in ((xs[0], before, facts_b), (xs[1], after, facts_a)):
            for c, aim in enumerate(AIMS):
                path = f"{folder}/{gun}_{state}_{aim}.png"
                if os.path.exists(path):
                    im.paste(Image.open(path).convert("RGB").resize((CELL, CELL), Image.LANCZOS), (x + c * CELL, y))
            d.text((x + 2, y + CELL + 3), note(facts, gun, state), fill=MUTED, font=font(12))
        ref = reference(refs, state, cls)
        if ref:
            ref.thumbnail((CELL, CELL), Image.LANCZOS)
            im.paste(ref, (xs[2], y))
        else:
            d.text((xs[2] + 8, y + CELL // 2), "no frame found", fill=MUTED, font=font(13))
    im.save(f"{out}/hold_{gun}.jpg", quality=86)
    print(f"{out}/hold_{gun}.jpg")


def main():
    before, after, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
    facts_b = json.load(open(f"{before}/facts.json"))
    facts_a = json.load(open(f"{after}/facts.json"))
    states = arg("--states").split(",") if arg("--states") else STATES
    for gun in facts_a:
        sheet(gun, before, after, facts_b, facts_a, arg("--refs"), states, out)


main()
