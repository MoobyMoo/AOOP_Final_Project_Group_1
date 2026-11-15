#!/usr/bin/env bash
# Every asset gate for the factory floor, the Fence's props and the economy items, in order. Run the builds first
# (tools/blender/README.md, "The factory floor"). The in-game checks need a server and are run apart:
#   npm run build && npx vite preview --host --port 5358 &
#   BASE=http://127.0.0.1:5358 node tools/factorycheck.mjs && node tools/economytest.mjs && node tools/basetest.mjs
set -uo pipefail
cd "$(dirname "$0")/../../.."
B=${BLENDER:-/home/moo/.local/bin/blender}
FAIL=0
step() { echo "== $1"; shift; if ! "$@"; then echo "!! FAILED: $*"; FAIL=1; fi; }
step "vault kit: asset QA, every piece"                bash -c "'$B' -b tools/blender/build/blend/vault.blend --python tools/blender/build/qa.py 2>&1 | grep '^\[qa\]' | tee /tmp/bv_factory_qa.log; ! grep -q 'FAIL' /tmp/bv_factory_qa.log"
step "vault kit: the 2 mm coplanar rule (strict)"      bash -c "'$B' -b tools/blender/build/blend/vault.blend --python-exit-code 1 --python tools/blender/build/coplanar_check.py -- --strict 2>&1 | grep '^\[coplanar\]' ; exit \${PIPESTATUS[0]}"
step "vault kit: the game's own z-fight code on the GLB" node tools/blender/build/coplanar_glb.mjs public/models/build/vault.glb
step "items: asset QA"                                 bash -c "'$B' -b spikes/items/items_preview.blend --python-exit-code 1 --python tools/items/qa.py -- --skill-dir \$HOME/.agents/skills/blender-asset-qa/scripts 2>&1 | grep '@@ QA\|ERROR' ; exit \${PIPESTATUS[0]}"
step "three.js: the vault kit's pieces and nodes"      bash -c "node tools/blender/build/check_vault.mjs | tail -1"
step "three.js: factory nodes, axles, travel, pockets" bash -c "node tools/blender/factory/check_glb.mjs | tail -1; exit \${PIPESTATUS[0]}"
echo "== factory gate: $([ $FAIL -eq 0 ] && echo PASS || echo FAILED)"
exit $FAIL
