#!/usr/bin/env bash
# Clip gates for the two characters. Run the build scripts first (they write tools/blender/build/*.blend).
#   tools/blender/clip_gate.sh              # clip_check.py on both rigs, clear_check.py on the boss
#   BASE=HEAD tools/blender/clip_gate.sh    # ... and no clip that BASE's GLBs hold may change or go (glb_clips.py)
set -uo pipefail
cd "$(dirname "$0")/../.."
BL=${BLENDER:-/home/moo/.local/bin/blender}
FAIL=0
run() { # blend, script, args...
  "$BL" -b "tools/blender/build/$1.blend" --python-exit-code 1 --python "tools/blender/$2" -- "${@:3}" 2>&1 | grep -E "^@@|^clip_check|Error"
  [ "${PIPESTATUS[0]}" = 0 ] || FAIL=1
}
echo "== monkey clips"
run monkey clip_check.py --clean dash --ground dash --spikes swim,swimIdle,swimDrown,swimSprint
echo "== gorilla clips"
# the boss's fight clips (gorilla_anim.py): which pose each starts and ends on is the contract the game cuts on
run gorilla clip_check.py \
  --oneshot swipe_windup,swipe,skid,toss_windup,toss,roar,stun_thunk,defeat_boss,swipe2,pound_windup,pound,leap_windup,leap_air,leap_land \
  --clean radio,stagger --subloop charge_crouch:14 \
  --chain "windup=swipe_windup,swipe_windup>swipe,windup=charge_crouch,windup=toss_windup,toss_windup>toss,windup=roar,windup=radio,radio>windup,stun_thunk>stunned,windup=stagger,stagger>windup,windup=defeat_boss,swipe>swipe2,windup=pound_windup,pound_windup>pound,pound>windup,windup=leap_windup,leap_windup>leap_air,leap_air>leap_land,leap_land>windup"
echo "== boss helmet clearance"
# pound, leap_air and leap_land bow his head between his arms by design (fists in the ground); the helmet is not worn
# in the fight (rig-gorilla.ts dressBoss leaves it off), so they are printed, not gated, like the Sleeper's sleep
run gorilla clear_check.py --skip sleep,pound,leap_air,leap_land
if [ -n "${BASE:-}" ]; then
  for m in monkey gorilla; do
    echo "== $m.glb against $BASE"
    python3 tools/blender/glb_clips.py "$BASE:public/models/$m.glb" "public/models/$m.glb" || FAIL=1
  done
fi
[ $FAIL = 0 ] && echo "clip gates: ok" || echo "clip gates: FAIL"
exit $FAIL
