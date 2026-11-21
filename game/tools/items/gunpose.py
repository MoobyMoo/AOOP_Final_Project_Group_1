"""The one icon pose and the framing rule for every gun (icons v3, research/look/icons_v3/NOTES.md), shared by
icon_guns.py and icon_kingpin.py.

Pose, after Duckov's gun icons (research/duckov-re/POLISH_FINDINGS.md section 6, footage NloRvSN2O0I 18:12): the gun
lies along the cell's diagonal with its muzzle to the upper left, turned a little towards the viewer and seen through
a perspective lens from above, so the top and one side show. Every gun takes the same angles.

Framing (Moo 2026-11-21: "the guns should fill the box more", "the whole gun doesnt need to be in there", "they dont
have to keep their ratios in the icons", and "the way the game crops them always shows the front"): the picture is
anchored at the muzzle and whatever does not fit comes off the back.
  the muzzle   the crown (socket_muzzle) is pinned at MUZZLE_AT, the same spot of the frame for every gun, so the
               whole barrel and the muzzle are always inside the cell
  the size     the kept stretch, from the muzzle back to KEEP_REAR behind socket_stock (where the stock starts),
               fills FILL of the frame; a gun without a stock socket (the pistols) is kept whole
  the back     the stock behind that runs out of the lower right corner, under the cell's name band
OVERRIDES holds the documented exceptions, as a KEEP_REAR for one gun.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = json.load(open(os.path.join(HERE, "..", "blender", "guns", "manifest.json")))

ROLL = -49.0                        # degrees in the picture plane: the muzzle climbs to the upper left
TOWARDS = 25.0                      # degrees the muzzle swings towards the viewer
LENS = 55.0                         # mm on a 36 mm sensor (render.py icon_lens)
RIG = "gun"                         # render.py RIGS
FINISH = "rim"                      # compose.py RIM
FILL = 1.0                          # the kept stretch runs from the muzzle to the frame's far edges
MUZZLE_AT = (0.11, 0.13)            # where the crown lands, as a share of the frame from its top left corner
KEEP_REAR = 0.15                    # gun units kept behind the stock socket: the stock's first few centimetres
OVERRIDES = {}                      # gun id -> KEEP_REAR


def stretch(gid):
    """The kept stretch of a kit gun along its bore, in gun units: (from, to). It always ends at the muzzle."""
    gun = MANIFEST[gid]
    lo, hi = gun["bounds"][0][2], gun["bounds"][1][2]
    sockets = gun["sockets"]
    if "socket_stock" not in sockets:
        return lo, hi
    return max(lo, sockets["socket_stock"]["at"][2] - OVERRIDES.get(gid, KEEP_REAR)), hi


def pose(gun, muzzle_angle, crown, focus=None):
    """Tag a joined gun mesh for render.py. muzzle_angle: degrees of the bore's direction in the XY plane.
    crown: the muzzle's crown in the mesh's own coordinates. focus: the kept stretch as a box in those coordinates,
    or None for the whole gun."""
    # render.py's camera right vector sits 35 degrees round z from +x (CAM_AZ); +180 puts the muzzle on the left
    gun["icon_rot"] = (0, 0, round(35 + 180 + TOWARDS - muzzle_angle, 1))
    gun["icon_roll"] = ROLL
    gun["icon_lens"] = LENS
    gun["icon_rig"] = RIG
    gun["icon_fill"] = FILL
    gun["icon_anchor"] = (*crown, *MUZZLE_AT)
    if focus:
        gun["icon_focus"] = focus
