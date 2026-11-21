"""The one icon pose and the one sizing rule for every gun (icons v2, research/look/icons_v2/NOTES.md), shared by
icon_guns.py and icon_kingpin.py.

Pose, after Duckov's gun icons (research/duckov-re/POLISH_FINDINGS.md section 6, footage NloRvSN2O0I 18:12): the gun
lies along the cell's diagonal with its muzzle to the upper left, turned a little towards the viewer and seen through
a perspective lens from above, so the top and one side show and a rifle five times longer than it is tall fills a
square cell instead of crossing it as a sliver. Every gun takes the same angles.

Size (Moo 2026-11-21: "the sizing has to make sense too, and their ratios between pistols, rifles, SMGs"): one rule
from the model's real length, no per-gun numbers. A gun L units long is drawn with its bore SPAN * f(L) frames long,
f(L) = max(F_MIN, sqrt(L / LONGEST)). The square root compresses the real ratios (a pistol a quarter of a sniper's
length would be a speck at 58 px) but keeps their order: pistol < SMG < rifle ~ shotgun < LMG ~ sniper. F_MIN only
catches the smallest pistol, so it stays readable. SPAN is set so the longest gun just fits the frame.
"""
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = json.load(open(os.path.join(HERE, "..", "blender", "guns", "manifest.json")))

ROLL = -49.0                        # degrees in the picture plane: the muzzle climbs to the upper left
TOWARDS = 25.0                      # degrees the muzzle swings towards the viewer
LENS = 55.0                         # mm on a 36 mm sensor (render.py icon_lens)
RIG = "gun"                         # render.py RIGS
FINISH = "rim"                      # compose.py RIM
LONGEST = max(g["length"] for g in MANIFEST.values())      # the Long Ledger
SPAN = 1.31                         # frames the longest gun's bore is drawn at (the frame's diagonal is 1.41)
F_MIN = 0.55


def size(length):
    """The share of the longest gun's drawn length a gun of this length gets."""
    return max(F_MIN, math.sqrt(length / LONGEST))


def pose(gun, muzzle_angle, length):
    """Tag a joined gun mesh for render.py. muzzle_angle: radians of the bore's direction in the XY plane."""
    # render.py's camera right vector sits 35 degrees round z from +x (CAM_AZ); +180 puts the muzzle on the left
    gun["icon_rot"] = (0, 0, round(35 + 180 + TOWARDS - math.degrees(muzzle_angle), 1))
    gun["icon_roll"] = ROLL
    gun["icon_lens"] = LENS
    gun["icon_rig"] = RIG
    gun["icon_scale"] = round(SPAN * size(length) / length, 4)
    return round(size(length), 3)
