"""Gorilla clip module: the rig's solver setup, the stance helpers and the boss's fight clips (Foreman Knucklebark,
research/look/boss/ASSETS_NEEDED.md). build_gorilla.py holds the nine older clips and bakes these after them.

Coordinates are (x left, forward, up) in the rig's own metres (the boss is drawn at 1.35). The camera looks down at
55 degrees, so every tell is written to read from above: twists, a wide or narrow arm silhouette, the head's
direction. Height changes alone do not read.

Contracts (the lead wires against these; clip_check.py --chain / --from hold them):
  swipe_windup, charge_crouch, toss_windup, roar, radio, stagger, defeat_boss start on the knuckle stance (the
      rest pose, which `windup` and `hurt` also start on).
  swipe starts on swipe_windup's last frame; toss starts on toss_windup's last frame.
  charge_crouch loops its last LOOP_FRAMES frames (frame CROUCH_LOOP0 = the last frame).
  stun_thunk ends on `stunned`'s first frame, moving as the loop moves there.
  radio and stagger end on the stance again. skid, swipe, toss, roar and defeat_boss end held.
"""
import math
from bv_anim import spline

S_, C_ = math.sin, math.cos
TAU = math.tau

CFG = dict(hips="hips", axial=["spine", "chest", "neck", "head"], pairs=["shoulder"],
           arms=[("L", "shoulder_L", "upperarm_L", "forearm_L", "hand_L"), ("R", "shoulder_R", "upperarm_R", "forearm_R", "hand_R")],
           legs=[("L", "thigh_L", "shin_L", "foot_L"), ("R", "thigh_R", "shin_R", "foot_R")], tail=[])
WR = (0.96, 0.98, 0.42)          # wrist rest
AN = (0.52, -0.42, 0.16)         # ankle rest
HIP_TILT = math.atan2(0.22, 0.37)   # the hips bone leans this far forward, and the pose's hip offset is in its frame


def tune(B):
    """the gorilla's default poles: elbows out and a little back, knees out"""
    for s, sx in (("L", 1), ("R", -1)):
        B["elbow_" + s] = (sx * 1.0, -0.4, 0.3)
        B["knee_" + s] = (sx * 0.5, 1, 0.3)
    return B


def hands(lx=0.0, lf=0.0, lz=0.0, rx=0.0, rf=0.0, rz=0.0):
    return {"hand_L": (WR[0] + lx, WR[1] + lf, WR[2] + lz), "hand_R": (-WR[0] + rx, WR[1] + rf, WR[2] + rz)}


def feet(lf=0.0, lz=0.0, rf=0.0, rz=0.0):
    return {"foot_L": (AN[0], AN[1] + lf, AN[2] + lz), "foot_R": (-AN[0], AN[1] + rf, AN[2] + rz)}


def stunned(t):
    p = t * TAU
    return {"hips": (0.06 * S_(p), -0.25, -0.5), "hips_rot": (-30 + 4 * C_(p), 0, 5 * S_(p)), "spine": (4 + 6 * C_(p), 0, 7 * S_(p)), "chest": (6 + 6 * C_(p - 0.4), 0, 7 * S_(p - 0.4)),
            "neck": (8 + 8 * C_(p - 0.9), 8 * S_(p), 10 * S_(p - 0.9)), "head": (10 + 10 * C_(p - 1.3), 10 * S_(p - 0.6), 14 * S_(p - 1.3)),
            "hand_L": (1.2 + 0.05 * S_(p), 0.25, 0.3), "hand_R": (-1.2 + 0.05 * S_(p), 0.25, 0.3), "hand_L_dir": (0.5, 0.5, -0.7), "hand_R_dir": (-0.5, 0.5, -0.7),
            "elbow_L": (1, -0.6, 0.2), "elbow_R": (-1, -0.6, 0.2), "foot_L": (0.62, 0.42, 0.18), "foot_R": (-0.62, 0.42, 0.18), "foot_L_rot": (-50, 20), "foot_R_rot": (-50, -20),
            "knee_L": (0.9, 1, 0.8), "knee_R": (-0.9, 1, 0.8), "shoulder_L": (-8, 0), "shoulder_R": (-8, 0)}


# ---------------------------------------------------------------- helpers
def ss(a, b, t):
    """smoothstep 0..1 as t goes a..b"""
    u = min(1.0, max(0.0, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)


def _lerp(a, b, k):
    if isinstance(a, (int, float)):
        return a + (b - a) * k
    return tuple(_lerp(x, y, k) for x, y in zip(a, b))


def mix(B, a, b, k):
    """blend two poses (channels they leave out are the stance); k may overshoot"""
    return {n: _lerp(a.get(n, B[n]), b.get(n, B[n]), k) for n in B}


def hp(x=0.0, F=0.0, U=0.0):
    """the hips joint moved (left, forward, up) in armature axes -> the pose's hip offset"""
    c, s = C_(HIP_TILT), S_(HIP_TILT)
    return (x, F * c - U * s, F * s + U * c)


def bump(t, at, w):
    """a smooth 0-1-0 bump centred on `at`, `w` wide each side"""
    u = abs(t - at) / w
    return 0.0 if u >= 1 else (1 - u * u) ** 2


def ease_start(fn, d=0.06):
    """slow a clip's first moments (its first `d` runs at half speed on average). The stance holds the arms almost
    straight, where a small move of the fist is a large turn of the elbow, so an ordinary ease still starts with a jolt"""
    def warped(t):
        return fn((t * t / (2 * d) if t < d else t - d / 2) / (1 - d / 2))
    return warped


# frames per clip (30 fps). 0.35 s and 0.75 s do not fall on a frame: they round up (11 and 23 frames)
FRAMES = dict(swipe_windup=18, swipe=11, charge_crouch=23, skid=15, toss_windup=23, toss=9, roar=66, radio=36, stun_thunk=12, stagger=60, defeat_boss=36,
              swipe2=23, pound_windup=30, pound=51, leap_windup=23, leap_air=27, leap_land=39)
SWIPE2_HIT = 0.587                                     # swipe2: the forehand crosses his centre line (0.45 s in: its whole wind-up)
POUND_HIT = 0.118                                      # pound: the fists meet the ground (0.2 s in)
LOOP_FRAMES = 9                                        # charge_crouch: the pawing loop, 0.3 s
CROUCH_LOOP0 = FRAMES["charge_crouch"] - LOOP_FRAMES   # its first frame (14)
ON_CHEST = ("chest", 1.0)


def boss_clips(B):
    """-> {name: (frames, loop, fn, space)} in the order they are baked"""
    stance = {**hands(), **feet()}

    # ------------------------------------------------------------ swipe: a right-arm backhand, his left to his right
    # the cocked pose: torso wound 42 degrees to his left, the right fist parked in front of the left pec (it rides
    # the chest), the elbow out toward the target, the head still on the target, the left foot back with the weight
    def cocked(k):
        """k = 1 the hold; above 1 it keeps creeping back (a moving hold)"""
        return {"hips": hp(0.2 * k, -0.18 * k, -0.07), "hips_rot": (-9, 14 * k, -3), "spine": (-4, 13 * k, 0), "chest": (-3, 15 * k, 0),
                "neck": (0, -15 * k, 0), "head": (3, -22 * k, 0), "shoulder_R": (4, 24), "shoulder_L": (2, -14),
                "hand_R": (0.84, 1.1, 2.02), "hand_R_dir": (1, -0.25, 0.25), "hand_R_up": (0, 0.2, 1), "elbow_R": (-0.3, 1, 0.5),
                "hand_L": (1.1, 0.2, 0.42), "foot_L": (0.6, -0.7, 0.16), "foot_L_rot": (0, 18), "foot_R": (-0.5, -0.38, 0.16)}

    step_back = {**mix(B, stance, cocked(1), 0.5), "foot_L": (0.57, -0.54, 0.36), "foot_L_rot": (14, 10), "hand_L": (1.03, 0.6, 0.56)}
    wind_keys = spline([(0.0, stance), (0.4, step_back), (0.7, cocked(1.07)), (0.84, cocked(1.0)), (1.0, cocked(1.03))], B)

    def swipe_windup(t):
        sp = wind_keys(t)
        sp["hand_R_carry"] = ("chest", ss(0.0, 0.45, t))
        return sp

    def through(k):
        """after the hit: wound the other way, the right arm thrown out to his right, weight on the right foot"""
        return {"hips": hp(-0.2, 0.14, -0.14), "hips_rot": (6, -11 * k, 4), "spine": (5, -11 * k, 0), "chest": (4, -13 * k, 0),
                "neck": (-3, 11 * k, 0), "head": (-4, 16 * k, 0), "shoulder_R": (4, -14), "shoulder_L": (0, 22),
                "hand_R": (-1.9, 0.95, 1.2), "hand_R_dir": (-1, 0, -0.1), "hand_R_up": (0, 0.3, 1), "elbow_R": (-0.4, -0.6, 1),
                "hand_L": (0.96, 0.7, 0.42), "foot_L": (0.6, -0.7, 0.29), "foot_L_rot": (20, 4), "foot_R": (-0.62, -0.12, 0.16), "foot_R_rot": (0, -12)}

    c1 = cocked(1.03)
    hit = {**mix(B, c1, through(1), 0.5), "hips": hp(0.0, 0.1, -0.2), "hand_R": (-0.5, 1.88, 1.22), "hand_R_dir": (-0.6, 0.8, -0.1), "elbow_R": (-0.2, 0.3, 1),
           "foot_R": (-0.56, -0.2, 0.3), "hand_L": (1.03, 0.47, 0.5)}
    swipe_keys = spline([(0.0, c1), (0.1, mix(B, c1, hit, 0.08)), (0.27, hit),
                         (0.42, {**through(0.85), "hand_R": (-1.6, 1.4, 1.1), "hand_R_dir": (-0.9, 0.4, -0.1)}),
                         (0.62, through(1.1)), (1.0, through(0.96))], B)

    def swipe(t):
        sp = swipe_keys(t)
        sp["hand_R_carry"] = ON_CHEST
        return sp

    # ------------------------------------------------------------ charge_crouch: down on all fours, head lowered, pawing
    def crouch(u):
        """the pawing loop, u = phase. The right foot reaches forward, stamps and scrapes back and out; the rump kicks up with it"""
        p = u * TAU
        scrape = 0.5 - 0.5 * C_(p)                       # 0 foot forward .. 1 foot back
        air = max(0.0, S_(p + 2.6)) ** 1.5               # the reach: off the ground on the way forward
        return {"hips": hp(0.03 * S_(p), -0.3 + 0.04 * C_(p), -0.3 + 0.07 * scrape), "hips_rot": (20 + 3 * scrape, 6 * S_(p), -6 * S_(p)),
                "spine": (8, -3 * S_(p), 0), "chest": (9, -4 * S_(p), 0), "neck": (10, 0, 0), "head": (26 + 5 * C_(p), 7 * S_(p - 0.6), 0),
                "shoulder_L": (10, 6), "shoulder_R": (10, 6),
                "hand_L": (1.2, 0.98, 0.42), "hand_R": (-1.2, 0.98, 0.42), "elbow_L": (1, -0.5, 0.5), "elbow_R": (-1, -0.5, 0.5),
                "foot_L": (0.62, -0.5, 0.16), "foot_L_rot": (0, 14),
                "foot_R": (-0.6 - 0.36 * scrape, -0.26 - 1.08 * scrape, 0.17 + 0.3 * air + 0.27 * scrape), "foot_R_rot": (40 * scrape - 10 * air, -16 - 14 * scrape), "knee_R": (-0.8, 1, 0.3)}

    t0 = CROUCH_LOOP0 / FRAMES["charge_crouch"]
    rear = {"hips": hp(0, -0.1, 0.06), "hips_rot": (-10, 0, 0), "spine": (-5, 0, 0), "chest": (-5, 0, 0), "head": (-8, 0, 0), "shoulder_L": (8, 0), "shoulder_R": (8, 0),
            **hands(0.06, -0.1, 0.1, -0.06, -0.1, 0.1), **feet()}
    crouch_in = spline([(0.0, stance), (0.3, rear), (1.0, rear)], B)

    def charge_crouch(t):
        lo = crouch((t - t0) / (1 - t0))
        if t >= t0:
            return {**B, **lo}
        x = t / t0                                       # the way in, with a slow first moment (see ease_start)
        x = (x * x / 0.2 if x < 0.1 else x - 0.05) / 0.95
        return mix(B, crouch_in(x), lo, ss(0.22, 1.0, x) + 0.2 * bump(x, 0.72, 0.28))     # drops a little past the crouch, then settles into it

    # ------------------------------------------------------------ skid: heels dug in, leaning back, arms windmilling
    def skid(t):
        dig = ss(0.0, 0.3, t)
        lean = ss(0.02, 0.4, t) + 0.16 * bump(t, 0.5, 0.3)
        spin = TAU * 1.6 * (1 - (1 - t) ** 1.9)                               # the windmill: fast, then running down
        out = ss(0.6, 1.0, t)                                                 # the arms end thrown wide for balance
        sp = {"hips": hp(0.03 * S_(spin), 0.12 - 0.5 * lean, -0.08 - 0.2 * dig), "hips_rot": (12 - 44 * lean, 0, 4 * S_(spin)),
              "spine": (4 - 13 * lean, 0, 0), "chest": (4 - 13 * lean, 0, 0), "neck": (-6 + 16 * lean, 0, 0), "head": (-10 + 24 * lean, 0, 6 * S_(spin * 0.5)),
              "shoulder_L": (18 * lean, 0), "shoulder_R": (18 * lean, 0),
              "foot_L": (0.56, -0.42 + 0.56 * dig, 0.16), "foot_R": (-0.56, -0.42 + 0.44 * dig, 0.16),
              "foot_L_rot": (-34 * dig, 12 * dig), "foot_R_rot": (-34 * dig, -12 * dig), "knee_L": (0.5, 1, 0.5), "knee_R": (-0.5, 1, 0.5)}
        for s, sx, ph in (("L", 1, 0.0), ("R", -1, math.pi)):
            a = spin + ph + 0.6
            r = 1.45
            # a circle about the shoulder, tipped outward so it shows as an ellipse from above
            wind = (sx * (1.15 + 0.5 * max(0.0, S_(a))), 0.26 + r * C_(a), 2.06 + r * S_(a))
            wide = (sx * 2.25, 0.5, 2.5)
            start = (sx * 0.9, 1.25, 0.78)
            k = ss(0.0, 0.22, t)
            sp["hand_" + s] = _lerp(_lerp(start, wind, k), wide, out)
            sp["hand_%s_fore" % s] = 1.0
            sp["hand_%s_up" % s] = (-sx, 0.2, 0)             # across the circle's plane, so it never lines up with the arm
            sp["elbow_" + s] = (sx, -0.3, 0.2)
            sp["hand_%s_carry" % s] = ("chest", k)
        return sp

    # ------------------------------------------------------------ toss: squat, grab the crate, lift it overhead, throw
    GRIP = 0.62                                          # half the distance between the wrists: the fists close on a 0.7 u crate (0.52 here)
    squat = {"hips": hp(0, 0.05, -0.34), "hips_rot": (16, 0, 0), "spine": (8, 0, 0), "chest": (8, 0, 0), "neck": (-4, 0, 0), "head": (10, 0, 0),
             "shoulder_L": (-4, 16), "shoulder_R": (-4, 16), "hand_L": (GRIP, 1.42, 0.52), "hand_R": (-GRIP, 1.42, 0.52),
             "hand_L_dir": (-0.5, 0.5, -0.7), "hand_R_dir": (0.5, 0.5, -0.7), "elbow_L": (1, -0.2, 0.5), "elbow_R": (-1, -0.2, 0.5), **feet()}
    heave = {"hips": hp(0, -0.02, -0.1), "hips_rot": (-14, 0, 0), "spine": (-6, 0, 0), "chest": (-6, 0, 0), "neck": (4, 0, 0), "head": (4, 0, 0),
             "shoulder_L": (10, 10), "shoulder_R": (10, 10), "hand_L": (GRIP, 1.5, 1.7), "hand_R": (-GRIP, 1.5, 1.7),
             "hand_L_dir": (-0.6, 0.3, 0.7), "hand_R_dir": (0.6, 0.3, 0.7), "elbow_L": (1, -0.3, -0.3), "elbow_R": (-1, -0.3, -0.3), **feet()}

    def overhead(k):
        """the crate held over and behind the head, body arched back; k above 1 arches further"""
        return {"hips": hp(0, 0.06, 0.08), "hips_rot": (-36 - 5 * k, 0, 0), "spine": (-9 - 2 * k, 0, 0), "chest": (-9 - 2 * k, 0, 0), "neck": (12, 0, 0), "head": (20, 0, 0),
                "shoulder_L": (36, -8), "shoulder_R": (36, -8), "hand_L": (GRIP + 0.04, -0.5 - 0.1 * k, 3.5), "hand_R": (-GRIP - 0.04, -0.5 - 0.1 * k, 3.5),
                "hand_L_dir": (-0.3, -0.2, 1), "hand_R_dir": (0.3, -0.2, 1), "hand_L_up": (0, 1, 0), "hand_R_up": (0, 1, 0),
                "elbow_L": (1, -0.2, 0.2), "elbow_R": (-1, -0.2, 0.2), **feet()}

    o1 = overhead(1.0)
    toss_windup = spline([(0.0, stance), (0.14, mix(B, stance, squat, 0.55)), (0.3, squat), (0.4, {**squat, "hips": hp(0, 0.05, -0.38)}), (0.6, heave), (0.8, overhead(1.15)),
                          (0.9, overhead(0.9)), (1.0, o1)], B)
    release = {"hips": hp(0, 0.2, -0.06), "hips_rot": (-4, 0, 0), "spine": (4, 0, 0), "chest": (6, 0, 0), "neck": (-4, 0, 0), "head": (-6, 0, 0),
               "shoulder_L": (16, 18), "shoulder_R": (16, 18), "hand_L": (GRIP, 1.75, 2.5), "hand_R": (-GRIP, 1.75, 2.5),
               "hand_L_dir": (-0.2, 1, 0.2), "hand_R_dir": (0.2, 1, 0.2), "hand_L_up": (0, 0, 1), "hand_R_up": (0, 0, 1),
               "elbow_L": (1, -0.2, 0.3), "elbow_R": (-1, -0.2, 0.3), **feet()}

    def thrown(k):
        return {"hips": hp(0, 0.26, -0.2), "hips_rot": (14 * k, 0, 0), "spine": (9 * k, 0, 0), "chest": (9 * k, 0, 0), "neck": (-8, 0, 0), "head": (-10, 0, 0),
                "shoulder_L": (-4, 22), "shoulder_R": (-4, 22), "hand_L": (0.8, 1.75, 0.5 + 0.5 * (1.2 - k)), "hand_R": (-0.8, 1.75, 0.5 + 0.5 * (1.2 - k)),
                "hand_L_dir": (0, 0.7, -0.7), "hand_R_dir": (0, 0.7, -0.7), "elbow_L": (1, -0.2, 0.4), "elbow_R": (-1, -0.2, 0.4), **feet()}

    toss = spline([(0.0, o1), (0.12, overhead(1.12)), (0.36, release), (0.62, thrown(1.15)), (1.0, thrown(1.0))], B)

    # ------------------------------------------------------------ roar: up, three chest beats, arms flung wide, head back
    def upright(k):
        """reared up on the hind legs, chest to the sky; k = how far"""
        return {"hips": hp(0, 0.12 * k, 0.07 * k), "hips_rot": (-40 * k, 0, 0), "spine": (-9 * k, 0, 0), "chest": (-9 * k, 0, 0), "neck": (6 * k, 0, 0), "head": (8 * k, 0, 0), **feet()}

    BEAT = (0.47, 1.27, 1.56)                            # wrist with the fist on the breastplate (rest coordinates, rides the chest)
    AWAY = (1.35, 1.5, 1.8)                              # wrist with the arm cocked out to the side between beats
    WIDE = (2.3, 0.45, 2.75)
    BEATS = ((0.2, "R"), (0.31, "L"), (0.42, "R"))

    def roar(t):
        up = ss(0.0, 0.14, t)
        fling = ss(0.56, 0.68, t)                        # arms out and head back for the roar
        gather = bump(t, 0.54, 0.09)                     # the breath before it: hunch, fists in
        shake = S_(t * 150) * ss(0.66, 0.72, t) * (1 - ss(0.94, 1.0, t))
        sp = {**B, **upright(up * (1 + 0.12 * fling - 0.25 * gather))}
        thump = sum(bump(t, at, 0.035) for at, _s in BEATS)
        sp["chest"] = (sp["chest"][0] + 5 * thump - 6 * fling, 0, 1.5 * shake)
        sp["neck"] = (6 * up + 10 * gather - 18 * fling, 0, 0)
        sp["head"] = (8 * up + 14 * gather - 26 * fling, 4 * shake, 0)
        for s, sx in (("L", 1), ("R", -1)):
            hit = sum(bump(t, at, 0.075) for at, side in BEATS if side == s)
            beat = _lerp(AWAY, BEAT, hit)
            wide = _lerp(beat, (WIDE[0] + 0.03 * shake, WIDE[1], WIDE[2] + 0.04 * shake), fling)
            wide = _lerp(wide, (0.7, 1.25, 1.7), 0.7 * gather)
            rest = (WR[0], WR[1], WR[2])
            k = ss(0.02, 0.17, t)
            w = _lerp(rest, wide, k)
            sp["hand_" + s] = (sx * w[0], w[1], w[2])
            sp["hand_%s_dir" % s] = _lerp(_lerp(B["hand_%s_dir" % s], (-sx * 0.7, -0.7, 0.1), k), (sx * 0.9, 0.2, 0.4), fling)
            sp["hand_%s_up" % s] = _lerp(B["hand_%s_up" % s], (0, 0.3, 1), k)
            sp["elbow_" + s] = _lerp((sx, -0.4, 0.3), (sx, -0.5, -0.4), k * (1 - fling))
            sp["hand_%s_carry" % s] = ("chest", k)
            sp["shoulder_" + s] = (10 * up + 14 * fling, -10 * fling)
        return sp

    # ------------------------------------------------------------ radio: walkie-talkie out of the plates, a shout, back in
    def radio(t):
        up = ss(0.02, 0.22, t) * (1 - ss(0.82, 1.0, t))
        talk = ss(0.3, 0.4, t) * (1 - ss(0.7, 0.8, t))
        bark = S_((t - 0.38) / 0.32 * TAU * 3) * talk                         # three shouts
        sp = {**B, "hips": hp(0.1 * up, -0.06 * up, 0.0), "hips_rot": (-16 * up, 5 * up, -3 * up), "spine": (-6 * up, 4 * up, 0), "chest": (-6 * up + 3 * bark, 5 * up, 0),
              "neck": (4 * up - 4 * bark, -10 * talk, 0), "head": (6 * up - 9 * bark, -16 * talk, -8 * talk),
              "shoulder_R": (12 * up + 8 * talk, 14 * up), "hand_L": (WR[0] + 0.1 * up, WR[1] - 0.3 * up, WR[2]), **feet()}
        ground = (-WR[0], WR[1], WR[2])
        pouch = (0.3, 1.2, 1.5)                                               # at the left of the breastplate
        mouth = (-0.4, 1.25, 1.66)                                            # the fist under the chin: the set stands up out of it to the mouth
        tuck = ss(0.72, 0.84, t)
        home = ss(0.86, 1.0, t)
        w = _lerp(_lerp(_lerp(ground, pouch, ss(0.03, 0.2, t)), mouth, ss(0.22, 0.36, t)), pouch, tuck)
        w = _lerp(w, ground, home)
        k = ss(0.03, 0.2, t) * (1 - home)
        sp["hand_R"] = (w[0], w[1] + 0.03 * bark, w[2])
        sp["hand_R_dir"] = _lerp(B["hand_R_dir"], _lerp((0.9, -0.35, 0.2), (0.9, 0.1, 0.35), talk), k)
        sp["hand_R_up"] = _lerp(B["hand_R_up"], (0, 0.1, 1), k)
        sp["elbow_R"] = _lerp((-1, -0.4, 0.3), (-1, 0.1, -0.5), k)
        sp["hand_R_carry"] = ("chest", k)
        return sp

    # ------------------------------------------------------------ stun_thunk: bounced off a prop, sits down hard into `stunned`
    crash = {"hips": hp(0, 0.3, -0.1), "hips_rot": (14, 0, 0), "spine": (8, 0, 0), "chest": (8, 0, 0), "neck": (10, 0, 0), "head": (14, 0, 0),
             "shoulder_L": (10, 16), "shoulder_R": (10, 16), **hands(0, 0.3, 0.1, 0, 0.3, 0.1), **feet()}
    snap = {"hips": hp(0, -0.25, 0.02), "hips_rot": (-40, 0, 0), "spine": (-12, 0, 0), "chest": (-14, 0, 0), "neck": (-18, 0, 0), "head": (-30, 0, 0),
            "shoulder_L": (20, -8), "shoulder_R": (20, -8), "hand_L": (1.95, 0.75, 1.5), "hand_R": (-1.95, 0.75, 1.5),
            "hand_L_dir": (0.8, 0.4, -0.4), "hand_R_dir": (-0.8, 0.4, -0.4), "elbow_L": (1, -0.6, 0.2), "elbow_R": (-1, -0.6, 0.2),
            "foot_L": (0.56, -0.2, 0.3), "foot_R": (-0.56, -0.3, 0.2), "foot_L_rot": (-20, 8), "foot_R_rot": (-20, -8)}
    recoil = spline([(0.0, crash), (0.1, mix(B, crash, snap, 0.06)), (0.42, snap), (1.0, snap)], B)

    def stun_thunk(t):
        sit = {**B, **stunned(((t - 1) * FRAMES["stun_thunk"] / 48) % 1.0)}  # the loop, timed to reach its frame 0 at the end
        w = ss(0.3, 0.86, t)
        sp = mix(B, recoil(t), sit, w)
        thud = bump(t, 0.72, 0.2)                                             # the sit lands: sinks past the loop's height, head whips forward
        h = sp["hips"]
        sp["hips"] = (h[0], h[1], h[2] - 0.13 * thud)
        sp["head"] = (sp["head"][0] + 22 * thud, sp["head"][1], sp["head"][2])
        sp["neck"] = (sp["neck"][0] + 10 * thud, sp["neck"][1], sp["neck"][2])
        return sp

    # ------------------------------------------------------------ stagger: knocked back two steps, clutches his plates, shakes it off
    CLUTCH = (0.34, 1.2, 1.5)

    def stagger(t):
        back = ss(0.03, 0.36, t) * (1 - ss(0.76, 0.97, t))                    # how far back he has stumbled
        up = ss(0.0, 0.1, t) * (1 - ss(0.78, 0.98, t))                        # off his knuckles
        jolt = bump(t, 0.07, 0.07)
        daze = ss(0.3, 0.42, t) * (1 - ss(0.74, 0.84, t))
        sway = S_(t * TAU * 2.5) * up
        shake = S_((t - 0.46) / 0.28 * TAU * 3) * ss(0.44, 0.5, t) * (1 - ss(0.66, 0.76, t))
        sp = {**B, "hips": hp(0.07 * sway, -0.56 * back - 0.1 * jolt, 0.04 * up - 0.1 * daze), "hips_rot": (-30 * up - 14 * jolt + 8 * daze, 0, 5 * sway),
              "spine": (-7 * up - 5 * jolt + 6 * daze, 0, 4 * sway), "chest": (-7 * up - 6 * jolt + 7 * daze, 0, 3 * sway),
              "neck": (4 * up - 14 * jolt + 8 * daze, 9 * shake, -4 * sway), "head": (6 * up - 22 * jolt + 12 * daze, 22 * shake, -6 * sway)}
        # feet: two steps back (right, then left), two steps home (right, then left)
        for s, sx, a0, b0 in (("R", -1, 0.08, 0.76), ("L", 1, 0.2, 0.85)):
            go, home = ss(a0, a0 + 0.13, t), ss(b0, b0 + 0.11, t)
            air = bump(t, a0 + 0.065, 0.065) + bump(t, b0 + 0.055, 0.055)
            sp["foot_" + s] = (sx * (0.52 + 0.06 * (go - home)), -0.42 - 0.56 * (go - home), 0.16 + 0.3 * air)
            sp["foot_%s_rot" % s] = (-18 * air, sx * 8 * (go - home))
        for s, sx in (("L", 1), ("R", -1)):
            k = ss(0.0, 0.1, t) * (1 - ss(0.8, 0.98, t))
            hold = ss(0.24, 0.4, t) * (1 - ss(0.72, 0.82, t))
            flail = (1.9, 0.9, 2.5 + 0.3 * sx * sway)
            w = _lerp(_lerp((WR[0], WR[1], WR[2]), flail, k), CLUTCH, hold)
            sp["hand_" + s] = (sx * w[0], w[1], w[2])
            sp["hand_%s_dir" % s] = _lerp(_lerp(B["hand_%s_dir" % s], (sx * 0.7, 0.3, 0.6), k), (-sx * 0.8, -0.5, 0.2), hold)
            sp["hand_%s_up" % s] = _lerp(B["hand_%s_up" % s], (0, 0.3, 1), k)
            sp["elbow_" + s] = _lerp((sx, -0.4, 0.3), (sx, -0.3, -0.5), hold)
            sp["hand_%s_carry" % s] = ("chest", k)
            sp["shoulder_" + s] = (14 * k * (1 - hold) + 6 * hold, 10 * hold)
        return sp

    # ------------------------------------------------------------ defeat_boss: half a spin, sits, topples onto his back
    def defeat_boss(t):
        spin = 180 * ss(0.0, 0.42, t)
        up = ss(0.0, 0.14, t)
        sit = ss(0.36, 0.56, t)
        lie = ss(0.6, 0.8, t) ** 1.3
        hop = 0.16 * bump(t, 0.2, 0.2)
        thud = 0.1 * bump(t, 0.56, 0.08)
        bounce = 0.0 if t < 0.8 else 0.13 * abs(S_((t - 0.8) / 0.2 * TAU)) * (1 - (t - 0.8) / 0.2)
        wob = S_(t * 20) * (1 - sit)
        sp = {**B, "turn": spin,
              "hips": hp(0.05 * wob, -0.1 * up + 0.15 * sit + 0.3 * lie, hop + 0.06 * up * (1 - sit) - 0.55 * sit * (1 - lie) - thud - 0.2 * lie + bounce),
              "hips_rot": (-36 * up * (1 - sit) - 34 * sit - 78 * lie, 0, 7 * wob), "spine": (-8 * up + 14 * sit * (1 - lie), 0, 5 * wob),
              "chest": (-8 * up + 14 * sit * (1 - lie), 0, 4 * wob), "neck": (6 * up + 10 * sit * (1 - lie) - 8 * lie, 0, -6 * wob),
              "head": (8 * up + 16 * sit * (1 - lie) - 10 * lie, 10 * S_(t * 9) * (1 - lie), -8 * wob)}
        k = ss(0.0, 0.14, t)
        flop = ss(0.8, 1.0, t)                                                 # the last settle, so the end is not a freeze
        sp["head"] = (sp["head"][0] + 6 * flop, sp["head"][1] + 14 * flop, sp["head"][2])
        for s, sx in (("L", 1), ("R", -1)):
            out = (2.25, 0.5, 2.3 + 0.25 * sx * wob)                           # flung out by the spin
            slump = (1.25, 0.7, 0.9)                                           # sat: arms dropped beside him
            flat = (1.9, 0.15, 1.75)                                           # on his back: arms thrown out on the ground
            w = _lerp(_lerp(_lerp((WR[0], WR[1], WR[2]), out, k), slump, sit), flat, lie)
            sp["hand_" + s] = (sx * w[0], w[1], w[2])
            sp["hand_%s_dir" % s] = _lerp(_lerp(B["hand_%s_dir" % s], (sx, 0.2, 0.2), k), (sx, 0, 0), lie)
            sp["hand_%s_up" % s] = _lerp(B["hand_%s_up" % s], (0, 1, 0.3), k)
            sp["elbow_" + s] = _lerp(B["elbow_" + s], (sx, -0.5, -0.2), k)
            sp["hand_%s_carry" % s] = ("hips", k)
            sp["shoulder_" + s] = (20 * k * (1 - sit), 0)
            kick = bump(t, 0.76, 0.14)
            # sat: legs out in front. On his back they kick up once, then drop flat (the left knee stays a little bent)
            sp["foot_" + s] = (sx * (0.52 + 0.14 * sit), -0.42 + 0.84 * sit * (1 - lie) + 0.3 * lie + 0.5 * kick - (0.42 if s == "R" else 0.2) * flop,
                               0.16 + 0.04 * sit + 0.3 * lie + 0.3 * kick * (1 if s == "L" else 0.6) - (0.22 if s == "R" else 0.1) * flop)
            sp["foot_%s_rot" % s] = (-50 * sit * (1 - lie) - 20 * lie, sx * 20 * sit)
            sp["knee_" + s] = (sx * (0.5 + 0.4 * sit), 1, 0.3 + 0.5 * sit)
            sp["foot_%s_carry" % s] = ("hips", k)
        return sp

    # ============================================================ the v2 moves (research/look/boss/FOREMAN_V2.md)
    # ------------------------------------------------------------ swipe2: the same arm comes back as a forehand, his right to his left, with a step in
    # starts on swipe's last frame (wound to his right, the right arm thrown out). It loads further out, then the whole
    # body unwinds the other way behind a low hook that crosses his centre at SWIPE2_HIT and ends wound to his left
    t1 = through(0.96)
    load = {**through(1.3), "hips": hp(-0.28, -0.04, -0.22), "hand_R": (-2.0, 0.25, 1.55), "hand_R_dir": (-1, -0.4, 0.1), "elbow_R": (-0.5, -0.9, 0.6),
            "foot_R": (-0.6, -0.28, 0.44), "foot_R_rot": (18, -10), "hand_L": (0.92, 0.86, 0.5)}
    hit2 = {"hips": hp(0.04, 0.44, -0.26), "hips_rot": (12, 3, 0), "spine": (8, 4, 0), "chest": (8, 6, 0), "neck": (-6, -6, 0), "head": (-8, -8, 0),
            "shoulder_R": (6, 26), "shoulder_L": (0, -10),
            "hand_R": (0.1, 2.3, 1.1), "hand_R_dir": (0.7, 0.7, -0.1), "hand_R_up": (0, 0.2, 1), "elbow_R": (-0.8, 0.2, 0.6),
            "hand_L": (1.25, 0.2, 0.62), "foot_R": (-0.5, 0.32, 0.16), "foot_R_rot": (0, -6), "foot_L": (0.6, -0.95, 0.26), "foot_L_rot": (22, 10)}
    wrap = {**cocked(0.95), "hips": hp(0.24, 0.3, -0.14), "foot_R": (-0.5, 0.32, 0.16), "foot_L": (0.6, -0.82, 0.16), "hand_R": (1.0, 1.2, 1.9)}
    settle2 = {**cocked(0.7), "hips": hp(0.16, 0.24, -0.08), "foot_R": (-0.5, 0.26, 0.16), "foot_L": (0.6, -0.72, 0.16), "hand_R": (0.84, 1.15, 1.95)}
    swipe2_keys = spline([(0.0, t1), (0.3, load), (SWIPE2_HIT, hit2), (0.76, wrap), (1.0, settle2)], B)

    def swipe2(t):
        sp = swipe2_keys(t)
        sp["hand_R_carry"] = ON_CHEST
        return sp

    # ------------------------------------------------------------ pound: reared tall with both fists over the head, then both into the ground, stuck
    # from above the swipe is a diagonal bar (a twist, one arm across); this is one tall narrow line, symmetrical
    def tall(k, back=0.0):
        """reared up with the fists together overhead; back = how far behind the head they are drawn"""
        up = upright(1.05 * k)
        return {**up, "hips": hp(0, 0.1 * k, 0.1 * k), "neck": (4 - 14 * back, 0, 0), "head": (6 - 20 * back, 0, 0),
                "shoulder_L": (34 * k, -6), "shoulder_R": (34 * k, -6),
                "hand_L": (0.3, 0.35 - 0.55 * back, 3.75), "hand_R": (-0.3, 0.35 - 0.55 * back, 3.75),
                "hand_L_dir": (-0.2, -0.1 - 0.3 * back, 1), "hand_R_dir": (0.2, -0.1 - 0.3 * back, 1), "hand_L_up": (0, 1, 0), "hand_R_up": (0, 1, 0),
                "elbow_L": (1, -0.2, 0.3), "elbow_R": (-1, -0.2, 0.3)}

    dip = {"hips": hp(0, 0.05, -0.3), "hips_rot": (14, 0, 0), "spine": (8, 0, 0), "chest": (8, 0, 0), "head": (6, 0, 0),
           "hand_L": (0.36, 1.25, 0.8), "hand_R": (-0.36, 1.25, 0.8), "hand_L_dir": (-0.4, 0.6, -0.4), "hand_R_dir": (0.4, 0.6, -0.4), **feet()}
    p0 = tall(1.03, 0.85)
    pound_windup = spline([(0.0, stance), (0.22, dip), (0.6, tall(1.0, 0.3)), (0.8, tall(1.08, 1.0)), (1.0, p0)], B)
    smash = {"hips": hp(0, 0.4, -0.5), "hips_rot": (34, 0, 0), "spine": (12, 0, 0), "chest": (12, 0, 0), "neck": (10, 0, 0), "head": (16, 0, 0),
             "shoulder_L": (10, 20), "shoulder_R": (10, 20),
             "hand_L": (0.62, 1.85, 0.22), "hand_R": (-0.62, 1.85, 0.22), "hand_L_dir": (-0.1, 0.4, -1), "hand_R_dir": (0.1, 0.4, -1),
             "elbow_L": (1, -0.3, 0.4), "elbow_R": (-1, -0.3, 0.4), **feet(0.1, 0, 0.1, 0)}

    def stuck(pull, shake=0.0):
        """fists planted in the ground, the body hauling back and up against them; shake = the head and hips thrown to a side"""
        return {**smash, "hips": hp(0.05 * shake, 0.4 - 0.42 * pull, -0.5 + 0.34 * pull), "hips_rot": (34 - 22 * pull, 0, 3 * shake),
                "spine": (12 - 9 * pull, 0, 0), "chest": (12 - 9 * pull, 0, 0), "neck": (10 - 6 * pull, 8 * shake, 0), "head": (16 - 12 * pull, 14 * shake, 0),
                "shoulder_L": (10 + 16 * pull, 20), "shoulder_R": (10 + 16 * pull, 20)}

    free = {**upright(0.55), "hips": hp(0, -0.2, 0.05), "hand_L": (1.2, 0.9, 2.0), "hand_R": (-1.2, 0.9, 2.0), "hand_L_dir": (0.5, 0.5, 0.7), "hand_R_dir": (-0.5, 0.5, 0.7)}
    pound = spline([(0.0, p0), (0.04, mix(B, p0, smash, 0.05)), (0.08, mix(B, p0, smash, 0.5)), (POUND_HIT, smash), (0.17, stuck(-0.12)), (0.25, stuck(0.1)), (0.36, stuck(0.75, 1)), (0.46, stuck(0.15, -0.4)),
                    (0.57, stuck(0.85, -1)), (0.66, stuck(0.2, 0.3)), (0.76, stuck(1.0)), (0.84, free), (1.0, stance)], B)

    # ------------------------------------------------------------ leap: sits back on his haunches with the arms swung behind and the face UP, flies as a ball, lands on his fists
    # the charge drops him on all fours with the head DOWN; the leap coils him back with the head tipped up at where he is going
    def coil(k):
        return {"hips": hp(0, -0.38 * k, -0.42 * k), "hips_rot": (-24 * k, 0, 0), "spine": (-6 * k, 0, 0), "chest": (-8 * k, 0, 0), "neck": (-10 * k, 0, 0), "head": (-18 * k, 0, 0),
                "shoulder_L": (-10 * k, -16 * k), "shoulder_R": (-10 * k, -16 * k),
                "hand_L": _lerp((WR[0], WR[1], WR[2]), (1.3, -0.85, 1.0), k), "hand_R": _lerp((-WR[0], WR[1], WR[2]), (-1.3, -0.85, 1.0), k),
                "hand_L_dir": _lerp(B["hand_L_dir"], (0.2, -1, -0.2), k), "hand_R_dir": _lerp(B["hand_R_dir"], (-0.2, -1, -0.2), k),
                "elbow_L": (1, -0.6, 0.6), "elbow_R": (-1, -0.6, 0.6),
                "foot_L": (0.62, -0.3, 0.16), "foot_R": (-0.62, -0.3, 0.16), "knee_L": (0.8, 1, 0.5), "knee_R": (-0.8, 1, 0.5)}

    lean_in = {"hips": hp(0, 0.12, -0.05), "hips_rot": (8, 0, 0), "head": (6, 0, 0), **hands(), **feet()}
    c1 = coil(1.04)
    leap_windup = spline([(0.0, stance), (0.18, lean_in), (0.66, coil(1.0)), (0.85, coil(1.1)), (1.0, c1)], B)
    launch = {"hips": hp(0, 0.3, 0.25), "hips_rot": (-6, 0, 0), "spine": (-6, 0, 0), "chest": (-8, 0, 0), "neck": (-6, 0, 0), "head": (-10, 0, 0),
              "shoulder_L": (20, 0), "shoulder_R": (20, 0), "hand_L": (0.9, 1.3, 2.6), "hand_R": (-0.9, 1.3, 2.6),
              "hand_L_dir": (0, 0.6, 0.8), "hand_R_dir": (0, 0.6, 0.8), "elbow_L": (1, -0.3, 0.2), "elbow_R": (-1, -0.3, 0.2),
              "foot_L": (0.52, -0.72, 0.3), "foot_R": (-0.52, -0.72, 0.3), "foot_L_rot": (40, 6), "foot_R_rot": (40, -6),
              "knee_L": (0.8, 1, 0.5), "knee_R": (-0.8, 1, 0.5)}

    def tuck(k):
        """the ball at the top of the arc: knees up, fists together over the head; k above 1 arches the back further"""
        return {"hips": hp(0, 0.1, 0.2), "hips_rot": (24 - 14 * (k - 1) * 4, 0, 0), "spine": (10, 0, 0), "chest": (10 - 8 * (k - 1) * 4, 0, 0), "neck": (-10, 0, 0), "head": (-14, 0, 0),
                "shoulder_L": (34, -6), "shoulder_R": (34, -6), "hand_L": (0.42, 0.75 - 0.6 * (k - 1), 3.7), "hand_R": (-0.42, 0.75 - 0.6 * (k - 1), 3.7),
                "hand_L_dir": (-0.2, -0.1, 1), "hand_R_dir": (0.2, -0.1, 1), "hand_L_up": (0, 1, 0), "hand_R_up": (0, 1, 0),
                "elbow_L": (1, -0.2, 0.3), "elbow_R": (-1, -0.2, 0.3),
                "foot_L": (0.62, 0.35, 0.75), "foot_R": (-0.62, 0.35, 0.75), "knee_L": (0.9, 1, 0.6), "knee_R": (-0.9, 1, 0.6)}

    dive = {**smash, "hips": hp(0, 0.3, -0.1), "hips_rot": (40, 0, 0), "hand_L": (0.62, 1.8, 0.9), "hand_R": (-0.62, 1.8, 0.9),
            "foot_L": (0.56, -0.5, 0.2), "foot_R": (-0.56, -0.5, 0.2)}
    leap_air = spline([(0.0, c1), (0.05, mix(B, c1, launch, 0.08)), (0.16, launch), (0.48, tuck(1.0)), (0.7, tuck(1.2)), (0.86, mix(B, tuck(1.2), dive, 0.5)), (1.0, dive)], B)

    def bowed(k, sway=0.0):
        """down on his fists after the landing, head hanging; k = how far he has pushed himself back up"""
        return {**smash, "hips": hp(0.04 * sway, 0.4 - 0.3 * k, -0.5 + 0.3 * k), "hips_rot": (34 - 18 * k, 0, 3 * sway), "spine": (12 - 6 * k, 0, 0), "chest": (12 - 6 * k, 0, 0),
                "neck": (14 - 8 * k, 8 * sway, 0), "head": (24 - 14 * k, 14 * sway, 0)}

    leap_land = spline([(0.0, dive), (0.03, mix(B, dive, smash, 0.15)), (0.07, smash), (0.12, bowed(-0.15)), (0.2, bowed(0.12)), (0.36, bowed(0.0)), (0.46, bowed(0.1, 1)), (0.54, bowed(0.1, -1)),
                        (0.62, bowed(0.14, 0.3)), (0.8, {**free, "hand_L": (1.1, 0.95, 1.2), "hand_R": (-1.1, 0.95, 1.2)}), (1.0, stance)], B)

    fns = dict(swipe_windup=ease_start(swipe_windup), swipe=swipe, charge_crouch=charge_crouch, skid=skid, toss_windup=ease_start(toss_windup), toss=toss,
               roar=ease_start(roar, 0.03), radio=radio, stun_thunk=stun_thunk, stagger=stagger, defeat_boss=ease_start(defeat_boss),
               swipe2=swipe2, pound_windup=ease_start(pound_windup), pound=pound, leap_windup=ease_start(leap_windup), leap_air=leap_air, leap_land=leap_land)
    return {n: (FRAMES[n], False, fn, "arm") for n, fn in fns.items()}
