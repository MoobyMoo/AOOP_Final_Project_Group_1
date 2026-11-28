#!/usr/bin/env bash
# Look v2 captures: one candidate grade (a query string) at the gameplay camera on the High preset, post on, in the
# beach, the grass edge, the plantation yard, the forest and a beach spot with loot on the sand, at the 45 degree
# pitch (?pitch=45: the raid still sets 55 itself, core/raid-render.ts), with hero / loot / enemy masks for tools/g15/popstats.py.
#   DIST=/tmp/bv-look/dist tools/look/lookrun.sh <outdir> <name> "<query>"
set -euo pipefail
OUT="${1:?outdir}"
NAME="${2:?candidate name}"
QUERY="${3:-}"
export BASE=http://bv.localhost
export MORE='[["d_forest",13,-17],["e_beach_loot",31,104]]'
node --import ./tools/routed.mjs tools/g15/trackc.mjs "${OUT:?}/${NAME:?}" ground --q "gfx=high&fixdpr&pitch=45&${QUERY}"
