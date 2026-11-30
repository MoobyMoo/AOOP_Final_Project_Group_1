#!/usr/bin/env bash
# Every asset gate for the story bible's plant models, in order. Run the builds first (tools/blender/README.md, "The
# story plants"). The in-game checks need a server and are run apart:
#   npm run build && npx vite preview --host 127.0.0.1 --port <a free one> --strictPort &
#   BASE=http://127.0.0.1:<port> node tools/plantcheck.mjs && node tools/storyshots.mjs && node tools/basetest.mjs
set -uo pipefail
cd "$(dirname "$0")/../../.."
B=${BLENDER:-/home/moo/.local/bin/blender}
FAIL=0
step() { echo "== $1"; shift; if ! "$@"; then echo "!! FAILED: $*"; FAIL=1; fi; }
for g in vault story factions; do
  step "$g kit: asset QA, every piece"              bash -c "'$B' -b tools/blender/build/blend/$g.blend --python tools/blender/build/qa.py 2>&1 | grep '^\[qa\]' | tee /tmp/bv_plants_qa.log | tail -1; ! grep -q 'FAIL' /tmp/bv_plants_qa.log"
  step "$g kit: the 2 mm coplanar rule (strict)"    bash -c "'$B' -b tools/blender/build/blend/$g.blend --python-exit-code 1 --python tools/blender/build/coplanar_check.py -- --strict 2>&1 | grep '^\[coplanar\]' | tail -1; exit \${PIPESTATUS[0]}"
  step "$g kit: the game's own z-fight code on the GLB" bash -c "node tools/blender/build/coplanar_glb.mjs public/models/build/$g.glb | tail -1; exit \${PIPESTATUS[0]}"
done
step "items: asset QA"                                 bash -c "'$B' -b spikes/items/items_preview.blend --python-exit-code 1 --python tools/items/qa.py -- --skill-dir \$HOME/.agents/skills/blender-asset-qa/scripts 2>&1 | grep '@@ QA\|ERROR' ; exit \${PIPESTATUS[0]}"
step "fresh import: every GLB against its manifest"    bash -c "'$B' -b --factory-startup --python-exit-code 1 --python tools/blender/build/verify_glb.py 2>&1 | grep -i 'verify\|mismatch\|FAIL' | tail -3; exit \${PIPESTATUS[0]}"
step "three.js: the vault kit's pieces and nodes"      bash -c "node tools/blender/build/check_vault.mjs | tail -1"
step "three.js: the faction kit's nodes"               bash -c "node tools/blender/factions/check_glb.mjs | tail -1; exit \${PIPESTATUS[0]}"
step "three.js: the plants' nodes, labels, hinge"      bash -c "node tools/blender/plants/check_glb.mjs | tail -1; exit \${PIPESTATUS[0]}"
echo "== plants gate: $([ $FAIL -eq 0 ] && echo PASS || echo FAILED)"
exit $FAIL
