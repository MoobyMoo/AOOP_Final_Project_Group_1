#!/usr/bin/env bash
# Look v2 captures: one candidate grade (a query string) at the gameplay camera on the High preset, post on, in the
# beach, the grass edge, the plantation yard and the forest, with hero / loot / enemy masks for tools/g15/popstats.py.
#   DIST=/tmp/bv-look/dist tools/look/lookrun.sh <outdir> <name> "<query>"
set -euo pipefail
OUT="${1:?outdir}"
NAME="${2:?candidate name}"
QUERY="${3:-}"
export BASE=http://bv.localhost
export SPOTS='[["a_beach",-22,104.5],["b_palm_edge",1,73],["c_plantation",4,19],["d_forest",13,-17]]'
node --import ./tools/routed.mjs tools/g15/trackc.mjs "${OUT:?}/${NAME:?}" ground --q "gfx=high&fixdpr&${QUERY}"
