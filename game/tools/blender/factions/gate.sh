#!/usr/bin/env bash
# Every gate for the Factions v0.2 assets, in order. Run the builds first:
#   blender -b --factory-startup --python tools/blender/build_monkey.py / build_gorilla.py / build_wearables.py
#   blender -b --factory-startup --python tools/blender/build/build.py -- --group factions
#   blender -b --factory-startup -P tools/blender/guns/build_guns.py -- --only zapper
set -uo pipefail
cd "$(dirname "$0")/../../.."
B=${BLENDER:-/home/moo/.local/bin/blender}
FAIL=0
step() { echo "== $1"; shift; if ! "$@"; then echo "!! FAILED: $*"; FAIL=1; fi; }
only() { grep -E "$1" || true; }
step "wearables: asset QA + the 2 mm coplanar rule"   bash -c "'$B' -b tools/blender/build/wearables.blend --python-exit-code 1 -P tools/blender/factions/qa_wear.py 2>&1 | grep '@@' ; exit \${PIPESTATUS[0]}"
step "wearables: fit on the monkey and the gorilla"    bash -c "'$B' -b --factory-startup --python-exit-code 1 -P tools/blender/factions/fit_check.py 2>&1 | grep '@@' ; exit \${PIPESTATUS[0]}"
step "kit: asset QA"                                   bash -c "'$B' -b tools/blender/build/blend/factions.blend --python tools/blender/build/qa.py 2>&1 | grep '^\[qa\]' | tee /tmp/bv_fac_qa.log; ! grep -q 'FAIL' /tmp/bv_fac_qa.log"
step "kit: the 2 mm coplanar rule (strict)"            bash -c "'$B' -b tools/blender/build/blend/factions.blend --python-exit-code 1 --python tools/blender/build/coplanar_check.py -- --strict 2>&1 | grep '^\[coplanar\]' ; exit \${PIPESTATUS[0]}"
step "kit: the game's own z-fight code on the GLB"     node tools/blender/build/coplanar_glb.mjs public/models/build/factions.glb
step "zapper: asset QA, coplanar, attachments"         bash -c "'$B' -b --factory-startup --python-exit-code 1 -P tools/blender/guns/qa_guns.py -- --only zapper 2>&1 | grep '@@' ; exit \${PIPESTATUS[0]}"
step "three.js: guns"                                  bash -c "node tools/blender/guns/check_guns.mjs zapper | tail -2"
step "three.js: every faction node and material"       bash -c "node tools/blender/factions/check_glb.mjs | tail -1; exit \${PIPESTATUS[0]}"
echo "== factions gate: $([ $FAIL -eq 0 ] && echo PASS || echo FAILED)"
exit $FAIL
